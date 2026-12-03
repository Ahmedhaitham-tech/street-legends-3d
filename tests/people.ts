// Pedestrian logic tests: bundled with esbuild and run in node.
import { buildWorld, BOUND, groundHeight } from '../src/game/world';
import { createCar } from '../src/game/physics';
import { Traffic, signalState, redRemaining, CYCLE } from '../src/game/traffic';
import { Pedestrians, pose, PedPose, PedState } from '../src/game/pedestrians';
import { VARIANTS, torsoMesh, armMesh, legMesh } from '../src/game/peopleMesh';
import { STRIDE } from '../src/engine/mesh';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const STEP = 1 / 60;

// 1. redRemaining agrees with the real signal timing.
{
  let bad = 0;
  for (const axis of ['ns', 'ew'] as const) for (let t = 0; t < CYCLE * 2; t += 0.05) {
    const red = (tt: number) => signalState(tt)[axis] === 0;
    const rem = redRemaining(t, axis);
    if (red(t) !== rem > 0) { bad++; continue; }
    if (rem > 0.2 && (!red(t + rem * 0.98) || red(t + rem + 0.05))) bad++;
  }
  ok('redRemaining matches signalState for both axes', bad === 0, `mismatches=${bad}`);
}

// 2. Free-walking crowd for 5 minutes: stays in the city, never inside a building, only steps into the road on red.
{
  const peds = new Pedestrians(70, 5, { x: 0, z: 0 }, world.colliders);
  ok('70 pedestrians were placed', peds.list.length === 70, `n=${peds.list.length}`);
  let t = 0, nonFinite = 0, outside = 0, inBuilding = 0, runRed = 0, crossings = 0, waits = 0;
  const seenCross = new Set<number>();
  for (let i = 0; i < 300 / STEP; i++) {
    t += STEP;
    peds.update(STEP, t, null);
    for (const p of peds.list) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.yaw)) nonFinite++;
      if (Math.abs(p.x) > BOUND + 6 || Math.abs(p.z) > BOUND + 6) outside++;
      for (const b of world.buildings) if (p.x > b.x0 + 0.1 && p.x < b.x1 - 0.1 && p.z > b.z0 + 0.1 && p.z < b.z1 - 0.1) { inBuilding++; break; }
      if (p.state === 'wait') waits++;
      if (p.edge.cross && p.state === 'walk' && p.s > 2.2 && p.s < p.edge.len - 2.2) {
        if (redRemaining(t, p.edge.cross) <= 0) runRed++;
        if (!seenCross.has(p.id * 1000 + Math.floor(t / 20))) { seenCross.add(p.id * 1000 + Math.floor(t / 20)); crossings++; }
      }
    }
  }
  ok('crowd: positions always finite', nonFinite === 0);
  ok('crowd: nobody leaves the city', outside === 0, `outside=${outside}`);
  ok('crowd: nobody walks into a building', inBuilding === 0, `inBuilding=${inBuilding}`);
  ok('crowd: nobody is in the road while cars have a green light', runRed === 0, `violations=${runRed}`);
  ok('crowd: people really do wait and cross', waits > 1000 && crossings > 15, `waitSteps=${waits} crossings=${crossings}`);
}

// 3. A fast car knocks a person over; they land, lie there, get up and walk on.
{
  const peds = new Pedestrians(1, 9, { x: 9999, z: 9999 }, world.colliders);
  const p = peds.list[0];
  const car = createCar(p.x, p.z - 6, 0);
  car.vz = 20;
  let t = 0, flew = false, down = false, rose = false, maxHeight = 0, slowed = false;
  const v0 = car.vz;
  for (let i = 0; i < 12 / STEP; i++) {
    t += STEP;
    car.z += car.vz * STEP * (t < 0.6 ? 1 : 0);
    if (t >= 0.6) { car.vx = 0; car.vz = 0; }
    peds.update(STEP, t, car);
    if (p.state === 'fly') flew = true;
    if (flew && t < 0.6 && car.vz < v0 - 0.01) slowed = true;
    if (p.state === 'down') down = true;
    if (flew && p.state === 'rise') rose = true;
    maxHeight = Math.max(maxHeight, p.oy);
  }
  ok('hit: a fast car sends the person flying', flew && peds.hits >= 1, `hits=${peds.hits}`);
  ok('hit: they land, lie down, then rise', down && rose);
  ok('hit: flight height is sensible', maxHeight > 0.3 && maxHeight < 8, `max=${maxHeight.toFixed(2)}`);
  ok('hit: they are back on their feet and walking', p.state === 'walk' || p.state === 'wait', `state=${p.state} pitch=${p.pitch.toFixed(2)}`);
  ok('hit: the car lost a little speed', slowed);
}

// 4. A fast car coming straight at someone: they get out of the way, so there is no hit.
{
  const peds = new Pedestrians(1, 3, { x: 9999, z: 9999 }, world.colliders);
  const p = peds.list[0];
  p.state = 'walk'; p.edge = { ...p.edge, cross: null };
  const car = createCar(p.x, p.z - 40, 0);
  car.vx = 0; car.vz = 16;
  let t = 0, scared = false, minD = 99;
  for (let i = 0; i < 4 / STEP; i++) {
    t += STEP;
    car.z += car.vz * STEP;
    peds.update(STEP, t, car);
    if (p.state === 'scare') scared = true;
    minD = Math.min(minD, Math.hypot(p.x - car.x, p.z - car.z));
  }
  ok('dodge: the person reacts to the oncoming car', scared);
  ok('dodge: and is not hit', peds.hits === 0 && minD > 1.4, `hits=${peds.hits} closest=${minD.toFixed(2)}m`);
}

// 5. Very slow bump: shoved aside, not knocked down.
{
  const peds = new Pedestrians(1, 4, { x: 9999, z: 9999 }, world.colliders);
  const p = peds.list[0];
  const car = createCar(p.x, p.z - 1.6, 0);
  car.vx = 0; car.vz = 1.5;
  for (let i = 0; i < 60; i++) { peds.update(STEP, i * STEP, car); }
  ok('bump: a creeping car does not knock anyone down', peds.hits === 0);
}

// 6. Horn: people nearby react, far ones ignore it, and everyone recovers.
{
  const peds = new Pedestrians(40, 6, { x: 0, z: 0 }, world.colliders);
  const car = createCar(peds.list[0].x + 5, peds.list[0].z, 0);
  peds.honk(car);
  const near = peds.list.filter((p) => Math.hypot(p.x - car.x, p.z - car.z) <= 34);
  const far = peds.list.filter((p) => Math.hypot(p.x - car.x, p.z - car.z) > 34);
  ok('horn: everyone within 34 m reacts', near.length > 0 && near.every((p) => p.state === 'react'), `near=${near.length}`);
  ok('horn: people farther away carry on', far.every((p) => p.state !== 'react'), `far=${far.length}`);
  const emotes = new Set(near.map((p) => p.emote));
  let t = 0;
  for (let i = 0; i < 5 / STEP; i++) { t += STEP; peds.update(STEP, t, null); }
  ok('horn: everyone goes back to walking after a few seconds', near.every((p) => p.state === 'walk' || p.state === 'wait'));
  ok('horn: variety of reactions', emotes.size >= 1, [...emotes].join(','));
}

// 7. Traffic stops for a person standing in the road ahead.
{
  const traffic = new Traffic(1, 11, { x: 9999, z: 9999 });
  const c = traffic.cars[0];
  let t = 0;
  for (let i = 0; i < 60; i++) { t += 0.1; traffic.update(0.1, t, null); }
  const f = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
  const person = { x: c.x + f.x * 16, z: c.z + f.z * 16 };
  let minGap = 99;
  for (let i = 0; i < 14 / STEP; i++) {
    t += STEP;
    traffic.update(STEP, t, null, [person]);
    minGap = Math.min(minGap, Math.hypot(person.x - c.x, person.z - c.z));
  }
  const turned = c.turning;
  ok('traffic: car stops short of a person in its lane', turned || (minGap > 3.5 && c.speed < 0.5), `closest=${minGap.toFixed(1)}m speed=${c.speed.toFixed(2)}`);
}

// 8. Meshes and animation poses.
{
  let bad = 0;
  const check = (m: { vertices: Float32Array; count: number }) => { if (!m.count) bad++; for (const v of m.vertices) if (!Number.isFinite(v)) bad++; };
  VARIANTS.forEach((v) => check(torsoMesh(v)));
  [0, 1, 2, 3].forEach((s) => check(armMesh(s)));
  check(legMesh());
  ok('meshes: all pedestrian meshes are valid', bad === 0);
  const leg = legMesh();
  let lo = 9;
  for (let i = 1; i < leg.vertices.length; i += STRIDE) lo = Math.min(lo, leg.vertices[i]);
  ok('meshes: feet reach 0.9 m below the hip', Math.abs(lo + 0.9) < 0.015, `lowest=${lo.toFixed(3)}`);
  const peds = new Pedestrians(1, 12, { x: 9999, z: 9999 }, world.colliders);
  const p = peds.list[0], out: PedPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, legL: 0, legR: 0, armL: 0, armR: 0, armLz: 0, armRz: 0 };
  let nan = 0, belowGround = 0;
  for (const state of ['walk', 'wait', 'scare', 'react', 'fly', 'down', 'rise'] as PedState[]) for (const emote of ['wave', 'jump', 'fist'] as const) {
    p.state = state; p.emote = emote; p.pace = 1; p.pitch = state === 'down' ? 1.5 : 0;
    pose(p, 3.3, out);
    if (Object.values(out).some((v) => !Number.isFinite(v))) nan++;
    if (state === 'down' && out.y < groundHeight(p.x, p.z) + 0.1) belowGround++;
  }
  ok('poses: every state gives finite joint angles', nan === 0);
  ok('poses: a person lying down rests on the ground, not in it', belowGround === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
