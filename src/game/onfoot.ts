// Walking around after getting out of the car. Pure logic (no DOM or GL) so it can be tested.
import { clamp, damp } from '../engine/math';
import { Colliders, BOUND, groundHeight } from './world';
import { supportAt, stairBlocked } from './interior';
import { CarState, Controls, CAR_OFFSETS, CAR_RADIUS } from './physics';

export const WALK_SPEED = 2.3;
export const RUN_SPEED = 5.8;
export const TURN_RATE = 2.6;
export const WALKER_R = 0.35;
/** How close you must be to the car to get back in. */
export const REACH = 4.2;
/** The car must be slower than this (m/s) to get out. */
export const EXIT_MAX_SPEED = 4;

/** `y` is the height of your feet: it changes on stairs and upper floors. */
export interface Walker { x: number; z: number; yaw: number; speed: number; phase: number; y: number }

export const createWalker = (x: number, z: number, yaw: number): Walker => ({ x, z, yaw, speed: 0, phase: 0, y: groundHeight(x, z) });

/** Where you stand when you step out: beside the driver's door (the car's left side). */
export function exitSpot(car: CarState) {
  const lx = Math.cos(car.yaw), lz = -Math.sin(car.yaw);
  return { x: car.x + lx * 2.0, z: car.z + lz * 2.0, yaw: car.yaw };
}

export const carSpeed = (car: CarState) => Math.hypot(car.vx, car.vz);
export const canExit = (car: CarState) => carSpeed(car) <= EXIT_MAX_SPEED;
export const distToCar = (w: { x: number; z: number }, car: CarState) => Math.hypot(w.x - car.x, w.z - car.z);
export const nearCar = (w: { x: number; z: number }, car: CarState) => distToCar(w, car) <= REACH;

/** Push the walker out of anything solid: buildings, poles and trees, and the parked car. */
function pushOut(w: Walker, world: Colliders, car: CarState) {
  const near = world.near(w.x, w.z, 2);
  for (let it = 0; it < 2; it++) {
    for (const b of near.boxes) {
      if (b.h < Math.max(0.6, w.y + 0.3) || (b.y0 ?? 0) > w.y + 1.4) continue;
      const cx = clamp(w.x, b.x0, b.x1), cz = clamp(w.z, b.z0, b.z1);
      let dx = w.x - cx, dz = w.z - cz;
      const d = Math.hypot(dx, dz);
      if (d >= WALKER_R) continue;
      if (d > 1e-6) { w.x = cx + (dx / d) * WALKER_R; w.z = cz + (dz / d) * WALKER_R; continue; }
      // Inside the box: leave through the nearest face.
      const gaps = [w.x - b.x0, b.x1 - w.x, w.z - b.z0, b.z1 - w.z];
      const k = gaps.indexOf(Math.min(...gaps));
      if (k === 0) w.x = b.x0 - WALKER_R; else if (k === 1) w.x = b.x1 + WALKER_R; else if (k === 2) w.z = b.z0 - WALKER_R; else w.z = b.z1 + WALKER_R;
    }
    for (const c of near.circles) {
      const dx = w.x - c.x, dz = w.z - c.z, d = Math.hypot(dx, dz), min = c.r + WALKER_R;
      if (d < min && d > 1e-6) { w.x = c.x + (dx / d) * min; w.z = c.z + (dz / d) * min; }
    }
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    for (const o of CAR_OFFSETS) {
      const cx = car.x + fx * o, cz = car.z + fz * o;
      const dx = w.x - cx, dz = w.z - cz, d = Math.hypot(dx, dz), min = CAR_RADIUS + WALKER_R;
      if (d < min) {
        if (d > 1e-6) { w.x = cx + (dx / d) * min; w.z = cz + (dz / d) * min; } else { w.x = cx + min; }
      }
    }
  }
}

/** One step of walking. W / S move, A / D turn, Shift runs. */
export function stepWalker(w: Walker, c: Controls, world: Colliders, car: CarState, dt: number) {
  w.yaw += c.steer * TURN_RATE * dt;
  const want = (c.throttle - c.brake * 0.6) * (c.nitro ? RUN_SPEED : WALK_SPEED);
  w.speed += (want - w.speed) * damp(10, dt);
  if (Math.abs(w.speed) < 0.02 && want === 0) w.speed = 0;
  const px = w.x, pz = w.z;
  w.x += Math.sin(w.yaw) * w.speed * dt;
  w.z += Math.cos(w.yaw) * w.speed * dt;
  w.phase += Math.abs(w.speed) * dt * 2.4;
  w.x = clamp(w.x, -BOUND, BOUND);
  w.z = clamp(w.z, -BOUND, BOUND);
  pushOut(w, world, car);
  // The sides of a flight of stairs are solid: you can only get on at the bottom.
  if (stairBlocked(world.interiors, w.x, w.z, w.y)) { w.x = px; w.z = pz; w.speed = 0; }
  // Follow the floor or stairs under you: up and down at a walking pace, falling a little faster.
  const target = supportAt(world.interiors, w.x, w.z, w.y, groundHeight(w.x, w.z));
  w.y = target > w.y ? Math.min(target, w.y + 9 * dt) : Math.max(target, w.y - 16 * dt);
}

/** Walk-cycle strength for the pedestrian skeleton (0 standing, about 0.55 walking, 1.4 running). */
export const pace = (w: Walker) => clamp(Math.abs(w.speed) / 4.2, 0, 1.4);

/** Ground height under the walker (sidewalks are raised). */
export const walkerGround = (w: Walker) => groundHeight(w.x, w.z);
/** Which floor you are on (0 is the ground floor). */
export const walkerFloor = (w: Walker) => Math.max(0, Math.round((w.y - 0.18) / 4.5));
