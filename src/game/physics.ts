// Arcade vehicle physics. Runs at a fixed timestep, no DOM access.
import { clamp, damp } from '../engine/math';
import { CarSpec } from './cars';
import { Colliders, groundHeight, breakQueue, breakProp } from './world';

export interface Controls {
  throttle: number;
  brake: number;
  /** +1 = left, -1 = right */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}
export const NO_CONTROLS: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };

export const REVERSE_TOP = 15;
export const CAR_RADIUS = 1.05;
export const CAR_OFFSETS = [1.35, 0, -1.35];

export interface CarState {
  x: number; z: number; yaw: number;
  vx: number; vz: number;
  yawRate: number;
  steerAngle: number;
  nitro: number;
  boosting: boolean;
  braking: boolean;
  /** 0..1 amount of tyre slide, used for sound */
  skid: number;
  /** true = the driver picks the gear (-1 is reverse) */
  manual: boolean;
  gear: number;
  rpm: number;
  forward: number;
  wheelSpin: number;
  // Visual suspension
  y: number; vy: number;
  pitch: number; pitchV: number;
  roll: number; rollV: number;
  /** Strength of the strongest impact since last read */
  impact: number;
  /** Ground height under each wheel on the previous step (front-left, front-right, rear-left, rear-right). */
  gw?: number[];
}

export function createCar(x = 0, z = 0, yaw = 0): CarState {
  return {
    x, z, yaw, vx: 0, vz: 0, yawRate: 0, steerAngle: 0, nitro: 100, boosting: false, braking: false, skid: 0,
    manual: false, gear: 1, rpm: 900, forward: 0, wheelSpin: 0, y: groundHeight(x, z), vy: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, impact: 0,
  };
}

export const speedKmh = (c: CarState) => Math.hypot(c.vx, c.vz) * 3.6;

const GEARS = [0, 0.16, 0.3, 0.45, 0.62, 0.8, 1.02];

export function stepCar(c: CarState, spec: CarSpec, input: Controls, world: Colliders, dt: number) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const lx = fz, lz = -fx; // left axis
  let vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * lx + c.vz * lz;
  const before = vf;

  c.boosting = input.nitro && c.nitro > 0.5 && input.brake === 0 && vf > -1;
  if (c.boosting) c.nitro = Math.max(0, c.nitro - 26 * dt);
  else c.nitro = Math.min(100, c.nitro + (7 + c.skid * 14) * dt);

  const top = spec.top * (c.boosting ? 1.28 : 1);
  c.braking = false;
  const throttle = c.boosting ? 1 : input.throttle;

  if (c.manual && c.gear === -1) {
    // Manual reverse: the accelerator drives backwards.
    if (throttle > 0) {
      if (vf > 0.5) {
        vf = Math.max(0, vf - spec.brake * dt);
        c.braking = true;
      } else vf = Math.max(-REVERSE_TOP, vf - throttle * spec.accel * 0.6 * dt);
    }
  } else if (throttle > 0) {
    if (vf < -0.5) {
      vf = Math.min(0, vf + spec.brake * dt);
      c.braking = true;
    } else {
      const ratio = clamp(vf / top, 0, 1);
      const pull = c.manual ? gearPull(c.gear, vf / spec.top, c.boosting ? 1.28 : 1) : 1;
      vf += throttle * pull * spec.accel * (c.boosting ? 1.75 : 1) * (1 - ratio * ratio * ratio) * (1 - ratio * 0.35) * dt;
    }
  }
  // Engine braking when the car is faster than the selected gear allows.
  if (c.manual && c.gear > 0 && vf > GEARS[c.gear] * top) vf = Math.max(GEARS[c.gear] * top, vf - 9 * dt);
  if (input.brake > 0) {
    if (c.manual) {
      // The brake only stops the car; reverse is a gear.
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), spec.brake * input.brake * dt);
      c.braking = true;
    } else if (vf > 0.5) {
      vf = Math.max(0, vf - spec.brake * input.brake * dt);
      c.braking = true;
    } else if (throttle === 0) {
      vf = Math.max(-REVERSE_TOP, vf - spec.accel * 0.6 * input.brake * dt);
    }
  }
  // Rolling resistance, air drag and slowing back down after nitro.
  const coasting = throttle === 0 && input.brake === 0;
  const resist = (coasting ? 2.2 : 0.35) + vf * vf * 0.0006;
  vf -= Math.sign(vf) * Math.min(Math.abs(vf), resist * dt);
  if (!c.boosting && vf > spec.top) vf = Math.max(spec.top, vf - 6 * dt);
  if (input.handbrake) {
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
    c.braking = true;
  }

  // Steering: less lock at high speed.
  const speed = Math.abs(vf);
  const lock = spec.steer / (1 + Math.pow(speed / 24, 1.35));
  c.steerAngle += (input.steer * lock - c.steerAngle) * damp(input.steer ? 9 : 14, dt);
  let yawTarget = (vf / (spec.axleF - spec.axleR)) * Math.tan(c.steerAngle);
  const maxYaw = (input.handbrake ? 2.4 : 1.55 + spec.grip * 0.025) * (speed > 30 ? 30 / speed + 0.12 : 1.12);
  yawTarget = clamp(yawTarget, -maxYaw, maxYaw);
  if (input.handbrake && speed > 6) yawTarget *= 1.35;
  c.yawRate += (yawTarget - c.yawRate) * damp(input.handbrake ? 6 : 12, dt);

  // Lateral tyre grip; the handbrake lets the rear slide.
  const grip = input.handbrake ? 1.5 : spec.grip;
  const kept = vl * Math.exp(-grip * dt);
  if (!input.handbrake) vf += Math.sign(vf) * Math.abs(vl - kept) * 0.35;
  vl = kept;
  const slide = clamp((Math.abs(vl) - 2.5) / 10, 0, 1);
  c.skid = Math.max(slide, c.braking && speed > 12 ? 0.55 : 0);

  c.vx = fx * vf + lx * vl;
  c.vz = fz * vf + lz * vl;
  c.yaw += c.yawRate * dt;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  c.forward = vf;
  c.wheelSpin += (vf / spec.wheelR) * dt;

  collideStatic(c, world);
  wheels(c, spec);
  suspension(c, spec, (vf - before) / dt, vf * c.yawRate, dt);
  gearbox(c, spec, throttle, dt);
}

/**
 * Resolve a contact on one of the car's collision circles.
 * (nx,nz) points away from the obstacle, depth is the overlap.
 */
export function contact(c: CarState, offset: number, nx: number, nz: number, depth: number, ovx = 0, ovz = 0) {
  c.x += nx * depth;
  c.z += nz * depth;
  const rvx = c.vx - ovx, rvz = c.vz - ovz;
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return 0;
  const tx = rvx - nx * vn, tz = rvz - nz * vn;
  const hit = -vn;
  const bounce = hit > 4 ? 0.28 : 0;
  const friction = clamp((hit * 0.35) / (Math.hypot(tx, tz) + 1), 0, 0.5);
  c.vx = ovx + tx * (1 - friction) + nx * hit * bounce;
  c.vz = ovz + tz * (1 - friction) + nz * hit * bounce;
  // Off-centre hits spin the car.
  const rx = Math.sin(c.yaw) * offset, rz = Math.cos(c.yaw) * offset;
  c.yawRate = clamp(c.yawRate + (rz * nx - rx * nz) * hit * 0.045, -3, 3);
  c.impact = Math.max(c.impact, hit);
  return hit;
}

export function collideStatic(c: CarState, world: Colliders) {
  const near = world.near(c.x, c.z, 4);
  if (!near.boxes.length && !near.circles.length) return;
  for (const off of CAR_OFFSETS) {
    for (const b of near.boxes) {
      if ((b.y0 ?? 0) > 1) continue; // upstairs walls and furniture
      const px = c.x + Math.sin(c.yaw) * off, pz = c.z + Math.cos(c.yaw) * off;
      const qx = clamp(px, b.x0, b.x1), qz = clamp(pz, b.z0, b.z1);
      let dx = px - qx, dz = pz - qz;
      const d = Math.hypot(dx, dz);
      if (d >= CAR_RADIUS) continue;
      if (d > 1e-5) { const h = contact(c, off, dx / d, dz / d, CAR_RADIUS - d); if (b.prop && h >= b.prop.hard) { breakQueue.push({ prop: b.prop, hit: h, nx: dx / d, nz: dz / d }); breakProp(b.prop); } }
      else {
        // Centre is inside the box: leave through the closest face.
        const exits = [[px - b.x0, -1, 0], [b.x1 - px, 1, 0], [pz - b.z0, 0, -1], [b.z1 - pz, 0, 1]];
        exits.sort((a, e) => a[0] - e[0]);
        [, dx, dz] = exits[0];
        contact(c, off, dx, dz, exits[0][0] + CAR_RADIUS);
      }
    }
    for (const o of near.circles) {
      const px = c.x + Math.sin(c.yaw) * off, pz = c.z + Math.cos(c.yaw) * off;
      const dx = px - o.x, dz = pz - o.z;
      const d = Math.hypot(dx, dz), min = CAR_RADIUS + o.r;
      if (d < min && d > 1e-5) { const h = contact(c, off, dx / d, dz / d, min - d); if (o.prop && h >= o.prop.hard) { breakQueue.push({ prop: o.prop, hit: h, nx: dx / d, nz: dz / d }); breakProp(o.prop); } }
    }
  }
}

/** The four wheel contact points in the world: front-left, front-right, rear-left, rear-right. */
function wheelPoints(c: CarState, spec: CarSpec): [number, number][] {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), lx = fz, lz = -fx, t = spec.track;
  const at = (a: number, l: number): [number, number] => [c.x + fx * a + lx * l, c.z + fz * a + lz * l];
  return [at(spec.axleF, t), at(spec.axleF, -t), at(spec.axleR, t), at(spec.axleR, -t)];
}

/**
 * Kerbs and other steps act like on a real car: a wheel that climbs one takes speed from the car,
 * kicks the body up, and a hard hit from the side of the step thumps. Slow and at an angle it is easy.
 */
function wheels(c: CarState, spec: CarSpec) {
  const pts = wheelPoints(c, spec);
  const now = pts.map(([x, z]) => groundHeight(x, z));
  const was = c.gw;
  c.gw = now;
  if (!was) return;
  for (let i = 0; i < 4; i++) {
    const dh = now[i] - was[i];
    if (dh < 0.04) continue;
    const [x, z] = pts[i];
    // Direction towards the higher ground, from the slope around the wheel.
    const gx = groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), gz = groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5);
    const gl = Math.hypot(gx, gz);
    if (gl < 0.04) continue;
    const nx = gx / gl, nz = gz / gl;
    const vn = c.vx * nx + c.vz * nz;
    if (vn < 0.3) continue;
    const k = Math.min(1, dh / 0.18);
    const loss = Math.min(0.5, 2.2 * dh) * 0.5;
    c.vx -= nx * vn * loss;
    c.vz -= nz * vn * loss;
    c.vy += Math.min(2.5, vn * 0.35 * k);
    c.impact = Math.max(c.impact, Math.min(4, vn * 0.3 * k));
  }
}

function suspension(c: CarState, spec: CarSpec, along: number, side: number, dt: number) {
  // The body rides on the average of its wheels and tilts to match when some are up on a kerb.
  const w = c.gw ?? [0, 0, 0, 0].map(() => groundHeight(c.x, c.z));
  const ground = (w[0] + w[1] + w[2] + w[3]) / 4;
  const tiltP = -Math.atan2((w[0] + w[1] - w[2] - w[3]) / 2, spec.axleF - spec.axleR);
  const tiltR = Math.atan2((w[0] + w[2] - w[1] - w[3]) / 2, spec.track);
  c.vy += ((ground - c.y) * 220 - c.vy * 16) * dt;
  c.y += c.vy * dt;
  const pitchT = clamp(-along * 0.0021, -0.05, 0.06) + tiltP;
  c.pitchV += ((pitchT - c.pitch) * 90 - c.pitchV * 11) * dt - c.vy * dt * 0.5;
  c.pitch += c.pitchV * dt;
  const rollT = clamp(side * 0.0019, -0.065, 0.065) + tiltR;
  c.rollV += ((rollT - c.roll) * 80 - c.rollV * 10) * dt;
  c.roll += c.rollV * dt;
}

/** Engine strength in a manual gear: weak if the gear is too high, zero at the rev limit. */
function gearPull(gear: number, ratio: number, boost: number) {
  const r = ratio / boost;
  const lo = GEARS[gear - 1] * 0.7, hi = GEARS[gear];
  const lugging = gear > 1 && r < lo ? Math.max(0.18, r / lo) : 1;
  return lugging * clamp((hi - r) / 0.015, 0, 1);
}

/** Manual gear change (+1 up, -1 down). Returns false when the change is refused. */
export function shiftGear(c: CarState, spec: CarSpec, dir: 1 | -1): boolean {
  if (!c.manual) return false;
  let next = c.gear + dir;
  if (next === 0) next += dir; // there is no neutral: R <-> 1
  if (next < -1 || next > 6) return false;
  // Into or out of reverse only when almost stopped.
  if ((next === -1 || c.gear === -1) && Math.abs(c.forward) > 2) return false;
  // Refuse a downshift that would badly over-rev the engine.
  if (dir < 0 && next > 0 && c.forward > GEARS[next] * spec.top * 1.15) return false;
  c.gear = next;
  return true;
}

function gearbox(c: CarState, spec: CarSpec, throttle: number, dt: number) {
  const v = c.forward;
  let target: number;
  if (c.manual) {
    const r = Math.abs(v) / spec.top;
    if (c.gear === -1) target = 1000 + (Math.abs(v) / REVERSE_TOP) * 5200;
    else {
      const f = (r - GEARS[c.gear - 1]) / (GEARS[c.gear] - GEARS[c.gear - 1]);
      target = c.gear === 1 ? 1000 + f * 6200 : 3600 + f * 3600;
    }
    if (Math.abs(v) < 1) target = 900 + throttle * 1800;
  } else if (v < -0.5) {
    c.gear = -1;
    target = 1400 + (-v / REVERSE_TOP) * 4500;
  } else {
    const r = Math.max(0, v) / spec.top;
    if (c.gear < 1) c.gear = 1;
    if (c.gear < 6 && r > GEARS[c.gear]) c.gear++;
    else if (c.gear > 1 && r < GEARS[c.gear - 1] - 0.03) c.gear--;
    const lo = GEARS[c.gear - 1], hi = GEARS[c.gear];
    const f = clamp((r - lo) / (hi - lo), 0, 1.15);
    target = c.gear === 1 ? 1000 + f * 6200 : 3600 + f * 3600;
    if (Math.abs(v) < 1) target = 900 + throttle * 1800;
  }
  c.rpm += (clamp(target, 900, 8000) - c.rpm) * damp(12, dt);
}
