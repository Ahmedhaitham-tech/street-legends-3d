import { Vec3, damp, lerpAngle, clamp, wrapAngle, compose, mat4 } from '../engine/math';
import { CarState } from './physics';
import { Box, Colliders, groundHeight } from './world';

export const CAMERA_MODES = ['Chase', 'Far chase', 'First person', 'Bumper', 'Top down'] as const;

/** Fraction (0..1) of the segment a→b that is free before entering any box. */
export function clearFraction(boxes: Box[], a: Vec3, b: Vec3, pad = 0.5): number {
  let best = 1;
  for (const box of boxes) {
    let t0 = 0, t1 = 1;
    const lo = [box.x0 - pad, (box.y0 ?? -1) - pad, box.z0 - pad], hi = [box.x1 + pad, box.h + pad, box.z1 + pad];
    for (let i = 0; i < 3 && t0 <= t1; i++) {
      const d = b[i] - a[i];
      if (Math.abs(d) < 1e-8) {
        if (a[i] < lo[i] || a[i] > hi[i]) t0 = 2;
        continue;
      }
      let n = (lo[i] - a[i]) / d, f = (hi[i] - a[i]) / d;
      if (n > f) [n, f] = [f, n];
      t0 = Math.max(t0, n);
      t1 = Math.min(t1, f);
    }
    if (t0 <= t1 && t0 < best) best = t0;
  }
  return best;
}

export class ChaseCamera {
  mode = 0;
  eye: Vec3 = [0, 6, -10];
  target: Vec3 = [0, 1, 0];
  fov = 1.05;
  near = 0.5;
  private m = mat4();
  private yaw = 0;
  private reach = 1;
  private shake = 0;

  reset(car: CarState) {
    this.yaw = car.yaw;
    this.reach = 1;
    this.shake = 0;
  }

  bump(strength: number) {
    this.shake = Math.min(1, this.shake + strength / 25);
  }

  update(car: CarState, distance: number, world: Colliders, dt: number, time: number, seat: Vec3 = [0.38, 1.2, 0]) {
    this.near = this.mode === 2 ? 0.2 : 0.5;
    const speed = Math.hypot(car.vx, car.vz);
    // Follow a blend of heading and travel direction so drifts stay readable.
    let want = car.yaw;
    if (car.forward > 6) want = car.yaw + clamp(wrapAngle(Math.atan2(car.vx, car.vz) - car.yaw), -0.7, 0.7) * 0.55;
    this.yaw = lerpAngle(this.yaw, want, damp(this.mode === 3 ? 30 : 4.8, dt));
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.shake *= Math.exp(-5 * dt);
    const boost = car.boosting ? 0.035 : 0;
    const wobble = this.shake * 0.35 + boost * 0.7;
    const sx = Math.sin(time * 67) * wobble, sy = Math.cos(time * 83) * wobble;
    const widen = clamp(speed / 80, 0, 1) * 0.2 + (car.boosting ? 0.1 : 0);
    this.fov += ((this.mode === 2 ? 1.2 : this.mode === 3 ? 1.15 : 1.0) + widen - this.fov) * damp(4, dt);

    if (this.mode === 2) {
      // First person: the eye is fixed in the seat and moves with the body (softened lean).
      const m = compose(this.m, car.x, car.y, car.z, car.yaw, car.pitch * 0.4, car.roll * 0.4);
      const at = (x: number, y: number, z: number): Vec3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      this.yaw = car.yaw;
      // Engine vibration, road buzz and a small head turn into corners.
      const buzz = (0.0007 + (car.rpm / 8000) * 0.0012) * Math.sin(time * 118) + speed * 0.000018 * Math.sin(time * (35 + speed * 0.6));
      const look = clamp(car.steerAngle * 0.45, -0.25, 0.25);
      this.eye = at(seat[0] + sx * 0.12, seat[1] + sy * 0.1 + buzz, seat[2]);
      this.target = at(seat[0] + Math.sin(look) * 14, seat[1] - 0.08, seat[2] + Math.cos(look) * 14);
      return;
    }
    if (this.mode === 3) {
      const cx = Math.sin(car.yaw), cz = Math.cos(car.yaw);
      this.eye = [car.x + cx * 0.55 + sx * 0.3, car.y + 1.62 + sy * 0.2, car.z + cz * 0.55];
      this.target = [car.x + cx * 12, car.y + 1.1, car.z + cz * 12];
      return;
    }
    const top = this.mode === 4;
    const dist = top ? 9 : distance * (this.mode === 1 ? 1.6 : 1);
    const height = top ? distance * 4.2 : 0.9 + dist * 0.27;
    const target: Vec3 = [car.x + fx * 2.2, car.y + 1.15, car.z + fz * 2.2];
    const desired: Vec3 = [car.x - fx * dist + sx, car.y + height + sy, car.z - fz * dist];
    // Pull in quickly when a building is in the way, ease back out slowly.
    const near = world.near((target[0] + desired[0]) / 2, (target[2] + desired[2]) / 2, dist);
    const head: Vec3 = [car.x, car.y + 1.5, car.z];
    const free = clearFraction(near.boxes.filter((b) => b.h > 1.7), head, desired);
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * damp(3, dt);
    const k = clamp(this.reach, 0.12, 1);
    this.eye = [
      head[0] + (desired[0] - head[0]) * k,
      Math.max(groundHeight(car.x, car.z) + 0.9, head[1] + (desired[1] - head[1]) * k + (1 - k) * 2.2),
      head[2] + (desired[2] - head[2]) * k,
    ];
    this.target = target;
  }
}
