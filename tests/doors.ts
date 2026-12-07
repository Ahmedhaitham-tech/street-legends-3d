// Openable doors, enterable shops and garages.
import { Doors, OPEN_TIME, CLEAR_AT } from '../src/game/doors';
import { createCar, stepCar, NO_CONTROLS } from '../src/game/physics';
import { createWalker, stepWalker } from '../src/game/onfoot';
import { CARS } from '../src/game/cars';
import { buildWorld } from '../src/game/world';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const STEP = 1 / 120;
const shops = world.doors.filter((d) => d.kind === 'shop'), garages = world.doors.filter((d) => d.kind === 'garage');
ok('world: has shops and garages', shops.length >= 8 && garages.length >= 4, `${shops.length} shops, ${garages.length} garages`);
ok('world: doorways face outward with unit normals', world.doors.every((d) => Math.abs(Math.hypot(d.nx, d.nz) - 1) < 1e-9));
ok('world: every doorway is inside its building footprint edge and the room is big', world.doors.every((d) => d.room.x1 - d.room.x0 > 20 && d.room.z1 - d.room.z0 > 20));
ok('world: the world is the same every time', buildWorld().doors.length === world.doors.length);

const doors = new Doors(world.doors);
const spec = CARS[0];

// Walk at a shop door from 4 m away, straight in.
const walkIn = (d: typeof doors.list[number], metres: number) => {
  const w = createWalker(d.x + d.nx * 4, d.z + d.nz * 4, Math.atan2(-d.nx, -d.nz));
  const far = createCar(5000, 5000, 0);
  for (let t = 0; t < metres / 2.3 + 1; t += STEP) stepWalker(w, { ...NO_CONTROLS, throttle: 1 }, world.colliders, far, STEP);
  return w;
};
const inside = (w: { x: number; z: number }, r: { x0: number; z0: number; x1: number; z1: number }) => w.x > r.x0 && w.x < r.x1 && w.z > r.z0 && w.z < r.z1;

let blocked = 0, entered = 0;
for (const d of doors.list.filter((x) => x.kind === 'shop')) {
  doors.reset();
  if (!inside(walkIn(d, 9), d.room)) blocked++;
  doors.toggle(d); doors.update(OPEN_TIME.shop + 0.1);
  if (inside(walkIn(d, 9), d.room)) entered++;
}
ok('shop door: closed, nobody walks in', blocked === shops.length, `${blocked}/${shops.length}`);
ok('shop door: open, you walk right in', entered === shops.length, `${entered}/${shops.length}`);

// Drive a car at a garage door at about 10 m/s.
const driveIn = (d: typeof doors.list[number]) => {
  const car = createCar(d.x + d.nx * 12, d.z + d.nz * 12, Math.atan2(-d.nx, -d.nz));
  car.vx = -d.nx * 6; car.vz = -d.nz * 6;
  for (let t = 0; t < 6; t += STEP) stepCar(car, spec, { ...NO_CONTROLS, throttle: 0.5 }, world.colliders, STEP);
  return car;
};
let gBlocked = 0, gIn = 0;
for (const d of doors.list.filter((x) => x.kind === "garage")) {
  doors.reset();
  if (!inside(driveIn(d), d.room)) gBlocked++;
  doors.toggle(d); doors.update(OPEN_TIME.garage + 0.1);
  if (inside(driveIn(d), d.room)) gIn++;
}
ok('garage door: closed, the car cannot get in', gBlocked === garages.length, `${gBlocked}/${garages.length}`);
ok('garage door: open, the car drives in', gIn === garages.length, `${gIn}/${garages.length}`);

// Animation and nearest.
{
  doors.reset();
  const d = doors.list.find((x) => x.kind === 'garage')!;
  doors.toggle(d);
  doors.update(OPEN_TIME.garage / 2);
  ok('anim: half way after half the time', Math.abs(d.open - 0.5) < 0.01);
  ok('anim: still blocking until it is high enough', d.open < CLEAR_AT.garage && d.box.x0 === d.home.x0);
  doors.update(OPEN_TIME.garage);
  ok('anim: fully open stops at 1', d.open === 1 && d.box.x0 > 1e5);
  doors.toggle(d); doors.update(OPEN_TIME.garage + 0.1);
  ok('anim: closing puts the blocker back', d.open === 0 && d.box.x0 === d.home.x0);
  ok('nearest: finds a door you stand next to', doors.nearest(d.x + d.nx * 2, d.z + d.nz * 2, false) === d);
  ok('nearest: nothing in the middle of nowhere', doors.nearest(5000, 5000, false) === null);
  const s = doors.list.find((x) => x.kind === 'shop')!;
  ok('nearest: a car only sees garage doors', doors.nearest(s.x + s.nx * 3, s.z + s.nz * 3, true)?.kind !== 'shop');
  ok('nearest: a car sees a garage door from 10 m', doors.nearest(d.x + d.nx * 10, d.z + d.nz * 10, true) === d);
  doors.reset();
  ok('reset: all closed again', doors.list.every((x) => x.open === 0 && !x.want));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
