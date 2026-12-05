// Getting out of the car and walking.
import { createWalker, stepWalker, exitSpot, canExit, nearCar, distToCar, pace, WALK_SPEED, RUN_SPEED, REACH, WALKER_R, EXIT_MAX_SPEED } from '../src/game/onfoot';
import { createCar, NO_CONTROLS, CAR_OFFSETS, CAR_RADIUS, Controls } from '../src/game/physics';
import { buildWorld, BOUND } from '../src/game/world';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const far = createCar(0, -200, 0); // a car out of the way
const walk = (w: ReturnType<typeof createWalker>, c: Partial<Controls>, secs: number, car = far) => { for (let t = 0; t < secs; t += 1 / 120) stepWalker(w, { ...NO_CONTROLS, ...c }, world.colliders, car, 1 / 120); };

{
  const car = createCar(10, 20, 0.5);
  const e = exitSpot(car);
  const lx = Math.cos(car.yaw), lz = -Math.sin(car.yaw);
  ok('exit: you step out about 2 m to the left of the car', Math.abs((e.x - car.x) * lx + (e.z - car.z) * lz - 2) < 1e-6 && Math.abs((e.x - car.x) * -lz + (e.z - car.z) * lx) < 1e-6);
  ok('exit: you face the same way as the car', e.yaw === car.yaw);
  const w = createWalker(e.x, e.z, e.yaw);
  ok('exit: you start beside the car, close enough to get back in', nearCar(w, car) && distToCar(w, car) < REACH);
  car.vz = EXIT_MAX_SPEED - 0.1; ok('exit: allowed when the car is nearly stopped', canExit(car));
  car.vz = EXIT_MAX_SPEED + 0.5; ok('exit: refused while the car is moving', !canExit(car));
  car.vx = 0; car.vz = 0;
  const w2 = createWalker(car.x + REACH + 0.5, car.z, 0);
  ok('enter: too far away to get in', !nearCar(w2, car));
}
{
  const w = createWalker(0, 5, 0);
  walk(w, {}, 1);
  ok('walk: standing still means no movement', w.x === 0 && w.z === 5 && w.speed === 0);
  walk(w, { throttle: 1 }, 2);
  ok('walk: W walks forward at about walking pace', w.z - 5 > 3.5 && w.z - 5 < 5.2 && Math.abs(w.x) < 1e-6, `moved ${(w.z - 5).toFixed(2)} m, speed ${w.speed.toFixed(2)}`);
  ok('walk: speed settles near walking speed', Math.abs(w.speed - WALK_SPEED) < 0.1);
  const r = createWalker(0, 5, 0); walk(r, { throttle: 1, nitro: true }, 2);
  ok('run: Shift is much faster than walking', r.z - 5 > 8 && Math.abs(r.speed - RUN_SPEED) < 0.2, `moved ${(r.z - 5).toFixed(2)} m`);
  const b = createWalker(0, 5, 0); walk(b, { brake: 1 }, 2);
  ok('walk: S steps backwards, slower than forwards', b.z < 5 && 5 - b.z < w.z - 5, `moved ${(b.z - 5).toFixed(2)} m`);
  const t = createWalker(0, 5, 0); walk(t, { steer: 1 }, 1);
  ok('turn: A turns left on the spot', t.yaw > 2 && t.x === 0 && t.z === 5, `yaw ${t.yaw.toFixed(2)}`);
  const t2 = createWalker(0, 5, 0); walk(t2, { steer: -1 }, 1);
  ok('turn: D turns right', t2.yaw < -2);
  const q = createWalker(0, 5, Math.PI / 2); walk(q, { throttle: 1 }, 1);
  ok('walk: moves along the direction you face', q.x > 1.5 && Math.abs(q.z - 5) < 0.01);
  ok('anim: walk cycle strength grows with speed', pace(createWalker(0, 0, 0)) === 0 && pace(w) > 0.4 && pace(r) > pace(w));
  ok('anim: legs only move while you move', (() => { const s = createWalker(0, 5, 0); walk(s, {}, 1); return s.phase === 0; })() && w.phase > 3);
}
{
  // Buildings stop you.
  const b = world.colliders.boxes.find((x) => x.h > 3 && x.x1 - x.x0 > 8 && x.z1 - x.z0 > 8)!;
  const w = createWalker(b.x0 - 3, (b.z0 + b.z1) / 2, Math.PI / 2);
  walk(w, { throttle: 1, nitro: true }, 4);
  ok('buildings: you cannot walk into one', w.x <= b.x0 - WALKER_R + 1e-6, `x=${w.x.toFixed(2)} wall=${b.x0}`);
  const near = createWalker((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 0);
  walk(near, {}, 0.1);
  ok('buildings: if you somehow end up inside, you are pushed out', near.x < b.x0 || near.x > b.x1 || near.z < b.z0 || near.z > b.z1);
  // The parked car is solid.
  const car = createCar(30, 0, 0);
  const side = createWalker(30 + 4, 0, -Math.PI / 2); // east of the car, walking west into it
  walk(side, { throttle: 1 }, 4, car);
  const dmin = Math.min(...CAR_OFFSETS.map((o) => Math.hypot(side.x - car.x, side.z - (car.z + o))));
  ok('car: you cannot walk through your own car', dmin >= CAR_RADIUS + WALKER_R - 0.02, `closest ${dmin.toFixed(2)}`);
  // World edge.
  const e = createWalker(BOUND - 1, 0, Math.PI / 2); walk(e, { throttle: 1, nitro: true }, 3);
  ok('edge: you cannot leave the map', e.x <= BOUND + 1e-6, `x=${e.x.toFixed(1)}`);
}
{
  // Never walks into trees or poles either.
  let bad = 0, tests = 0;
  for (const c of world.colliders.circles.slice(0, 40)) {
    const w = createWalker(c.x - c.r - 2, c.z, Math.PI / 2); walk(w, { throttle: 1 }, 1.5); tests++;
    if (Math.hypot(w.x - c.x, w.z - c.z) < c.r + WALKER_R - 0.03) bad++;
  }
  ok('trees and poles: you walk around them, not through', bad === 0, `${bad}/${tests} bad`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
