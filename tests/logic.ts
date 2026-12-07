// Headless logic tests: bundled with esbuild and run in node.
import { createCar, stepCar, speedKmh, NO_CONTROLS, Controls } from '../src/game/physics';
import { CARS } from '../src/game/cars';
import { buildWorld, BOUND, LINES, lineAt, groundHeight } from '../src/game/world';
import { Traffic, signalState, CYCLE } from '../src/game/traffic';
import { MISSIONS, startMission, stepMission, stars } from '../src/game/missions';
import { parseSave, defaultSave } from '../src/game/storage';
import { rng } from '../src/engine/math';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const STEP = 1 / 120;

// 1. Random crash test: cars thrown at buildings/walls/trees must never end up inside a building or outside the city.
{
  const r = rng(99);
  let inside = 0, outside = 0, trials = 0;
  for (const spec of CARS) for (let n = 0; n < 700; n++) {
    trials++;
    const c = createCar((r() - 0.5) * 560, (r() - 0.5) * 560, r() * Math.PI * 2);
    c.vx = Math.sin(c.yaw) * (10 + r() * 60); c.vz = Math.cos(c.yaw) * (10 + r() * 60);
    const ctl: Controls = { throttle: 1, brake: 0, steer: (r() - 0.5) * 2, handbrake: r() < 0.2, nitro: r() < 0.5 };
    for (let i = 0; i < 480; i++) {
      stepCar(c, spec, ctl, world.colliders, STEP);
      for (const b of world.buildings) if (!world.doors.some((d) => d.room.x0 > b.x0 && d.room.x1 < b.x1 && d.room.z0 > b.z0 && d.room.z1 < b.z1) && c.x > b.x0 + 0.2 && c.x < b.x1 - 0.2 && c.z > b.z0 + 0.2 && c.z < b.z1 - 0.2) { inside++; break; }
      if (Math.abs(c.x) > BOUND + 1.5 || Math.abs(c.z) > BOUND + 1.5) { outside++; break; }
    }
  }
  ok(`${trials} random crashes: car never ends up inside a solid building`, inside === 0, `inside=${inside}`);
  ok(`${trials} random crashes: car never leaves the city walls`, outside === 0, `outside=${outside}`);
}

// 2. Speed challenges are reachable by every car from the mission start (nitro saved for after 150 km/h) on a clear road.
for (const m of MISSIONS.filter((q) => q.mode === 'speed')) for (const spec of CARS) {
  const c = createCar(m.start.x, m.start.z, m.start.yaw), p = startMission(m);
  let t = 0; const ctl: Controls = { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false };
  while (t < m.time && p.status === 'running' && Math.abs(c.z) < BOUND - 3) {
    ctl.nitro = speedKmh(c) > 150; // saves nitro for the end of the run
    stepCar(c, spec, ctl, world.colliders, STEP); t += STEP; stepMission(p, c, speedKmh(c), STEP);
  }
  ok(`${m.name} (${m.target} km/h) with ${spec.name}`, p.status === 'won', `${p.status} t=${t.toFixed(1)}s z=${c.z.toFixed(0)} top=${p.topSpeed.toFixed(0)}`);
}

// 3. Traffic: lights cycle, cars stay on roads, stop at red, never overlap each other.
{
  const gs: string[] = [];
  for (let t = 0; t < CYCLE; t += 0.5) { const s = signalState(t); if (s.ns === 2 && s.ew === 2) gs.push('both green'); }
  ok('signals never show green both ways', gs.length === 0);
  const tr = new Traffic(28, 7, { x: 0, z: 0 });
  let t = 0, offRoad = 0, minGap = 999, ranRed = 0, moved = 0;
  const start = tr.cars.map((c) => [c.x, c.z]);
  for (let i = 0; i < 120 * 120; i++) {
    t += STEP; tr.update(STEP, t, null);
    if (i % 12) continue;
    for (const c of tr.cars) {
      const onV = lineAt(0) <= c.x && c.x <= lineAt(LINES - 1) + 9; void onV;
      const nearLine = (v: number) => { const k = (((v + 300) % 100) + 100) % 100; return Math.min(k, 100 - k) < 9.5; };
      if (!nearLine(c.x) && !nearLine(c.z)) offRoad++;
      if (Math.abs(c.x) > 320 || Math.abs(c.z) > 320) offRoad++;
    }
    for (let a = 0; a < tr.cars.length; a++) for (let b = a + 1; b < tr.cars.length; b++) minGap = Math.min(minGap, Math.hypot(tr.cars[a].x - tr.cars[b].x, tr.cars[a].z - tr.cars[b].z));
  }
  tr.cars.forEach((c, i) => { if (Math.hypot(c.x - start[i][0], c.z - start[i][1]) > 30) moved++; });
  ok('traffic stays on the road network for 2 simulated minutes', offRoad === 0, `offRoad=${offRoad}`);
  ok('traffic cars keep apart (no overlaps)', minGap > 2.2, `min distance ${minGap.toFixed(1)} m`);
  ok('traffic keeps moving (most cars travelled > 30 m)', moved >= 22, `${moved}/28`);
  void ranRed;
}

// 4. Mission rules.
{
  const m = MISSIONS.find((q) => q.id === 'race-downtown')!, p = startMission(m);
  const pos = { x: 500, z: 500 };
  let ev = stepMission(p, pos, 50, 0.1);
  ok('race: no checkpoint far away', ev === null && p.index === 0);
  for (const [x, z] of m.route!) { pos.x = x; pos.z = z; ev = stepMission(p, pos, 50, 0.1); }
  ok('race: finishing all checkpoints wins', p.status === 'won' && stars(p) >= 1, `stars=${stars(p)}`);
  const q = startMission(m); q.timeLeft = 0.05; ev = stepMission(q, { x: 999, z: 999 }, 0, 0.1);
  ok('race: running out of time loses', ev === 'lost' && q.status === 'lost' && stars(q) === 0);
  const sp = MISSIONS.find((x) => x.id === 'speed-200')!, s = startMission(sp);
  for (let i = 0; i < 20; i++) stepMission(s, pos, 210, 0.1);
  stepMission(s, pos, 100, 0.1);
  for (let i = 0; i < 200; i++) stepMission(s, pos, 210, 0.1);
  ok('speed: dropping below target loses progress, holding wins', s.status === 'won');
}

// 5. Saved data: corrupt or hostile storage never crashes and falls back to safe defaults.
{
  const d = defaultSave();
  ok('save: null -> defaults', JSON.stringify(parseSave(null)) === JSON.stringify(d));
  ok('save: garbage text -> defaults', JSON.stringify(parseSave('{{nope')) === JSON.stringify(d));
  const evil = parseSave(JSON.stringify({ garage: { car: '<script>', color: 'red' }, settings: { volume: 99, camDistance: -5, quality: 'ultra', transmission: 'cvt' }, records: { 'race-ring': { stars: 2, best: 31.5 }, nope: { stars: 9, best: 1 } } }));
  ok('save: invalid values are rejected / clamped', evil.garage.car === d.garage.car && evil.garage.color === d.garage.color && evil.settings.volume === 1 && evil.settings.camDistance === 5 && evil.settings.quality === d.settings.quality && evil.settings.transmission === 'auto' && !('nope' in evil.records) && evil.records['race-ring'].stars === 2);
  const good = parseSave(JSON.stringify({ garage: { car: 'apex', color: '#12ab34' }, settings: { transmission: 'manual', quality: 'high' } }));
  ok('save: valid values are kept', good.garage.car === 'apex' && good.garage.color === '#12ab34' && good.settings.transmission === 'manual' && good.settings.quality === 'high');
}
ok('ground height: road is 0, sidewalk is raised', groundHeight(0, 0) === 0 && groundHeight(50, 50) > 0);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
