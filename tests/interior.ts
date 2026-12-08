// Floors and stairs inside the shops and garages.
import { Doors, OPEN_TIME } from '../src/game/doors';
import { createWalker, stepWalker, walkerFloor } from '../src/game/onfoot';
import { createCar, NO_CONTROLS } from '../src/game/physics';
import { floorY, inRect, PITCH, supportAt, stairBlocked, Stair } from '../src/game/interior';
import { buildWorld } from '../src/game/world';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const ints = world.interiors;
const STEP = 1 / 60;
const far = createCar(5000, 5000, 0);
ok('world: every door has a floor plan with 2 to 8 storeys', ints.length === world.doors.length && ints.every((i) => i.storeys >= 2 && i.storeys <= 8), `${ints.length} buildings, storeys ${Math.min(...ints.map((i) => i.storeys))}-${Math.max(...ints.map((i) => i.storeys))}`);
ok('world: one flight of stairs between each two floors, with a hole above it', ints.every((i) => i.stairs.length === i.storeys - 1 && i.holes.length === i.storeys - 1));

const lane = (s: Stair) => (s.axis === 'z' ? (s.x0 + s.x1) / 2 : (s.z0 + s.z1) / 2);
const at = (s: Stair, along: number) => (s.axis === 'z' ? [lane(s), along] : [along, lane(s)]);

const doors = new Doors(world.doors);
let climbed = 0, descended = 0, blockedSide = 0, fell = 0, total = 0, maxFloor = 0;
for (const d of doors.list) {
  total++;
  const it = ints[d.id];
  doors.reset(); doors.toggle(d); doors.update(OPEN_TIME.garage + 0.1);
  const w = createWalker(d.x + d.nx * 4, d.z + d.nz * 4, 0);
  const go = (x: number, z: number, run = true) => {
    for (let n = 0; n < 60 * 40; n++) {
      const dx = x - w.x, dz = z - w.z;
      if (Math.hypot(dx, dz) < 0.35) return true;
      w.yaw = Math.atan2(dx, dz);
      stepWalker(w, { ...NO_CONTROLS, throttle: 1, nitro: run }, world.colliders, far, STEP);
    }
    return false;
  };
  const s0 = it.stairs[0];
  // In through the door, sideways to the stairs, then forward to the bottom step.
  const depth = s0.axis === 'z' ? d.z - d.nz * 1.8 : d.x - d.nx * 1.8;
  const sg = (s: Stair) => Math.sign(s.a1 - s.a0);
  let good = go(d.x + d.nx * 0, d.z + d.nz * 0) && go(...(at(s0, depth) as [number, number])) ;
  const route: [number, number][] = [];
  for (const s of it.stairs) {
    route.push(at(s, s.a0 - sg(s) * 1.2) as [number, number]);
    route.push(at(s, s.a1 + sg(s) * 1.2) as [number, number]);
  }
  for (const [x, z] of route) good = good && go(x, z, false);
  const top = floorY(it, it.storeys - 1);
  if (good && Math.abs(w.y - top) < 0.3 && inRect(it.room, w.x, w.z)) climbed++;
  maxFloor = Math.max(maxFloor, walkerFloor(w));
  // And back down.
  let back = true;
  for (const [x, z] of [...route].reverse()) back = back && go(x, z, false);
  back = back && go(...(at(s0, depth) as [number, number])) && go(d.x - d.nx * 1.5, d.z - d.nz * 1.5);
  if (back && Math.abs(w.y - 0.18) < 0.3) descended++;
  // The side of the stairs is solid: from the floor, walk at the top end of the first flight.
  const w2 = createWalker(...(at(s0, s0.a1 + sg(s0) * 1.2) as [number, number]), 0);
  w2.yaw = s0.axis === 'z' ? (sg(s0) > 0 ? Math.PI : 0) : (sg(s0) > 0 ? -Math.PI / 2 : Math.PI / 2);
  for (let n = 0; n < 60 * 6; n++) stepWalker(w2, { ...NO_CONTROLS, throttle: 1 }, world.colliders, far, STEP);
  if (w2.y < 0.7) blockedSide++;
  // Falling through a hole lands you on the floor or stairs below.
  const hole = it.holes[0];
  const w3 = createWalker((hole.x0 + hole.x1) / 2, (hole.z0 + hole.z1) / 2, 0); w3.y = floorY(it, 1);
  for (let n = 0; n < 60; n++) stepWalker(w3, NO_CONTROLS, world.colliders, far, STEP);
  if (w3.y < floorY(it, 1) - 1) fell++;
}
ok('stairs: you can walk up to the top floor of every building', climbed === total, `${climbed}/${total}`);
ok('stairs: and back down to the street', descended === total, `${descended}/${total}`);
ok('stairs: the tallest building has 8 floors to visit', maxFloor >= 7, `highest floor ${maxFloor}`);
ok('stairs: the top end of a flight cannot be walked into from below', blockedSide === total, `${blockedSide}/${total}`);
ok('holes: you fall to the floor below', fell === total, `${fell}/${total}`);
ok('support: outside everything you stand on the ground', supportAt(ints, 5000, 5000, 3, 0.18) === 0.18);
ok('support: on a stair the height rises along it', (() => { const s = ints[0].stairs[0]; const lo = supportAt(ints, ...(at(s, s.a0 + 0.2 * Math.sign(s.a1 - s.a0)) as [number, number]), s.yBottom, 0.18), hi = supportAt(ints, ...(at(s, s.a0 + 0.8 * (s.a1 - s.a0)) as [number, number]), s.yBottom + 3.5, 0.18); return hi > lo + 2; })());
ok('stairs: PITCH is 4.5 and flights climb exactly one storey', ints.every((i) => i.stairs.every((s) => Math.abs(s.yTop - s.yBottom - PITCH) < 1e-9)));
void stairBlocked;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
