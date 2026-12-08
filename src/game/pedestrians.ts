// Pedestrians: they walk the sidewalks, wait for the light at crosswalks, step out of the way of fast cars,
// react to the horn, and get knocked over (and back up again) if a car hits them. No gore, nobody is hurt.
import { rng, clamp, lerpAngle, damp } from '../engine/math';
import { LINES, lineAt, groundHeight, Colliders } from './world';
import { CAR_OFFSETS, CAR_RADIUS, CarState } from './physics';
import { redRemaining } from './traffic';
import { HIP_HEIGHT, VARIANTS, SHIRTS, PANTS } from './peopleMesh';

/** Sidewalk lane centre, measured from the road centre line. */
export const WALK = 11;
const WALK_SPEED = [1.15, 1.7];
const CROSS_SPEED = 2.1;
const RADIUS = 0.32;
/** Time a crosswalk trip needs, plus a margin; people only step out if the light stays red this long. */
const CROSS_TIME = (WALK * 2) / CROSS_SPEED + 0.8;

type Axis = 'ns' | 'ew';
/** A sidewalk corner: next to junction (i,j), on side sx (x) and sz (z) of the roads. */
interface Node { i: number; j: number; sx: -1 | 1; sz: -1 | 1 }
interface Edge { to: Node; cross: Axis | null; len: number }

const nodeX = (n: Node) => lineAt(n.i) + n.sx * WALK;
const nodeZ = (n: Node) => lineAt(n.j) + n.sz * WALK;
const inRange = (v: number) => v >= 0 && v < LINES;

/** Where a person standing on node `n` can walk next. */
export function edgesFrom(n: Node): Edge[] {
  const out: Edge[] = [];
  const walk = 100 - WALK * 2;
  // Along x on the same side of the road, to the next junction.
  if (inRange(n.i + n.sx)) out.push({ to: { i: n.i + n.sx, j: n.j, sx: -n.sx as -1 | 1, sz: n.sz }, cross: null, len: walk });
  // Across the road that runs along z (crosswalk on the z-arm at this corner).
  if (inRange(n.j + n.sz)) out.push({ to: { i: n.i, j: n.j, sx: -n.sx as -1 | 1, sz: n.sz }, cross: 'ns', len: WALK * 2 });
  if (inRange(n.j + n.sz)) out.push({ to: { i: n.i, j: n.j + n.sz, sx: n.sx, sz: -n.sz as -1 | 1 }, cross: null, len: walk });
  if (inRange(n.i + n.sx)) out.push({ to: { i: n.i, j: n.j, sx: n.sx, sz: -n.sz as -1 | 1 }, cross: 'ew', len: WALK * 2 });
  return out;
}

export type PedState = 'walk' | 'wait' | 'scare' | 'react' | 'fly' | 'down' | 'rise';
export type Emote = 'wave' | 'jump' | 'fist';

export interface Ped {
  id: number;
  from: Node;
  edge: Edge;
  s: number;
  speed: number;
  /** Sideways position on the sidewalk, so people do not walk in a line. */
  lane: number;
  state: PedState;
  timer: number;
  emote: Emote;
  /** Smoothed path position */
  px: number; pz: number;
  /** Knock-around offset from the path */
  ox: number; oz: number; ovx: number; ovz: number;
  /** Height above the ground and vertical speed (jumps and flying) */
  oy: number; ovy: number;
  x: number; z: number; yaw: number;
  pitch: number; roll: number; spinP: number; spinR: number;
  phase: number;
  /** 0 standing, 1 running pace; used by the walk animation. */
  pace: number;
  variant: number; shirt: number; pants: number;
  acc: number;
  /** Times this person was knocked down. */
  hits: number;
}

export interface PedHit { ped: Ped; speed: number }

const edgeDir = (p: Ped) => {
  const a = p.from, b = p.edge.to;
  return { x: Math.sign(nodeX(b) - nodeX(a)), z: Math.sign(nodeZ(b) - nodeZ(a)) };
};

export class Pedestrians {
  list: Ped[] = [];
  /** People standing in the road (cars stop for them). Rebuilt every update. */
  inRoad: { x: number; z: number }[] = [];
  /** Total knock-downs by the player in this session of play. */
  hits = 0;
  private r: () => number;

  constructor(count: number, seed = 31, avoid = { x: 0, z: 0 }, private colliders: Colliders | null = null) {
    this.r = rng(seed);
    let guard = 0;
    while (this.list.length < count && guard++ < 4000) {
      const n: Node = {
        i: Math.floor(this.r() * LINES), j: Math.floor(this.r() * LINES),
        sx: this.r() < 0.5 ? -1 : 1, sz: this.r() < 0.5 ? -1 : 1,
      };
      const walks = edgesFrom(n).filter((e) => !e.cross);
      if (!walks.length) continue;
      const edge = walks[Math.floor(this.r() * walks.length)];
      this.list.push(this.make(n, edge, this.r() * edge.len));
      const p = this.list[this.list.length - 1];
      if (Math.hypot(p.x - avoid.x, p.z - avoid.z) < 14) this.list.pop();
    }
  }

  private make(from: Node, edge: Edge, s: number): Ped {
    const speed = WALK_SPEED[0] + this.r() * (WALK_SPEED[1] - WALK_SPEED[0]);
    const p: Ped = {
      id: this.list.length, from, edge, s, speed, lane: (this.r() - 0.5) * 2.2,
      state: 'walk', timer: 0, emote: 'wave', px: 0, pz: 0, ox: 0, oz: 0, ovx: 0, ovz: 0, oy: 0, ovy: 0,
      x: 0, z: 0, yaw: 0, pitch: 0, roll: 0, spinP: 0, spinR: 0, phase: this.r() * 6.28, pace: 1,
      variant: Math.floor(this.r() * VARIANTS.length), shirt: Math.floor(this.r() * SHIRTS.length), pants: Math.floor(this.r() * PANTS.length),
      acc: 0, hits: 0,
    };
    const t = this.target(p);
    p.px = t.x; p.pz = t.z; p.x = t.x; p.z = t.z;
    const d = edgeDir(p);
    p.yaw = Math.atan2(d.x, d.z);
    return p;
  }

  /** Where the path says the person should be. */
  private target(p: Ped) {
    const a = p.from, b = p.edge.to, t = p.s / p.edge.len;
    const d = edgeDir(p);
    // Sideways direction is perpendicular to travel.
    return {
      x: nodeX(a) + (nodeX(b) - nodeX(a)) * t + d.z * p.lane,
      z: nodeZ(a) + (nodeZ(b) - nodeZ(a)) * t - d.x * p.lane,
    };
  }

  private arrive(p: Ped) {
    const here = p.edge.to, back = p.from;
    const all = edgesFrom(here);
    // Do not turn straight back unless it is a dead end.
    const options = all.filter((e) => !(e.to.i === back.i && e.to.j === back.j && e.to.sx === back.sx && e.to.sz === back.sz));
    const list = options.length ? options : all;
    // Walking on is more likely than crossing the road.
    const weights = list.map((e) => (e.cross ? 0.9 : 1.6));
    let roll = this.r() * weights.reduce((a, b) => a + b, 0), k = 0;
    while (k < list.length - 1 && (roll -= weights[k]) > 0) k++;
    p.from = here;
    p.edge = list[k];
    p.s = 0;
    p.state = p.edge.cross ? 'wait' : 'walk';
  }

  private canCross(p: Ped, time: number) {
    return p.edge.cross !== null && redRemaining(time, p.edge.cross) >= CROSS_TIME;
  }

  /** Honk: nearby people look at the car and wave, jump or shake a fist. */
  honk(car: CarState) {
    for (const p of this.list) {
      if (p.state !== 'walk' && p.state !== 'wait') continue;
      const d = Math.hypot(p.x - car.x, p.z - car.z);
      if (d > 34) continue;
      const roll = (p.id * 7919 + this.hits * 13) % 10;
      p.emote = d < 9 ? (roll < 5 ? 'jump' : 'fist') : roll < 6 ? 'wave' : 'jump';
      p.state = 'react';
      p.timer = 1.5 + (roll % 4) * 0.25;
      p.pace = 0;
    }
  }

  /** Advance everyone. Returns people the car just knocked over. */
  update(dt: number, time: number, car: CarState | null, hits: PedHit[] = []): PedHit[] {
    this.inRoad.length = 0;
    const cvx = car ? car.vx : 0, cvz = car ? car.vz : 0;
    const csp = Math.hypot(cvx, cvz);
    for (const p of this.list) {
      const dcar = car ? Math.hypot(p.x - car.x, p.z - car.z) : Infinity;
      // People far from the player only need a rough update.
      if (dcar > 130) {
        p.acc += dt;
        if (p.acc < 0.25) {
          if (p.state !== 'fly' && groundHeight(p.x, p.z) === 0) this.inRoad.push(p);
          continue;
        }
        const step = p.acc;
        p.acc = 0;
        this.step(p, step, time, null, 0, 0, 0, false);
      } else {
        this.step(p, dt, time, car, cvx, cvz, csp, dcar < 60);
        if (car && p.state !== 'fly' && p.state !== 'down' && p.state !== 'rise' && dcar < 8 && this.collideCar(p, car, csp)) {
          hits.push({ ped: p, speed: csp });
        }
      }
      if (p.state !== 'fly' && groundHeight(p.x, p.z) === 0) this.inRoad.push(p);
    }
    return hits;
  }

  private step(p: Ped, dt: number, time: number, car: CarState | null, cvx: number, cvz: number, csp: number, near: boolean) {
    // ---- threat: a fast car coming at this person --------------------------------
    if (car && near && csp > 4 && (p.state === 'walk' || p.state === 'wait' || p.state === 'react')) {
      const fx = cvx / csp, fz = cvz / csp;
      const rx = p.x - car.x, rz = p.z - car.z;
      const along = rx * fx + rz * fz;
      const lat = rx * fz - rz * fx;
      if (along > -1.5 && along < csp * 1.5 + 3 && Math.abs(lat) < 2.8) {
        const side = Math.abs(lat) < 0.3 ? (p.id % 2 ? 1 : -1) : Math.sign(lat);
        p.ovx = fz * side * 5.2 + fx * 0.8;
        p.ovz = -fx * side * 5.2 + fz * 0.8;
        p.state = 'scare';
        p.timer = 0.9;
        p.pace = 1;
      }
    }

    switch (p.state) {
      case 'walk': {
        const sp = p.edge.cross ? CROSS_SPEED : p.speed;
        p.s += sp * dt;
        if (p.s >= p.edge.len) {
          this.arrive(p);
          p.pace = 0;
        } else {
          p.pace = clamp(sp / 1.4, 0, 1.6);
        }
        break;
      }
      case 'wait': {
        p.pace = 0;
        if (this.canCross(p, time)) {
          p.state = 'walk';
          p.s = 0;
        }
        break;
      }
      case 'scare':
        p.timer -= dt;
        p.pace = 2.4;
        p.ox += p.ovx * dt;
        p.oz += p.ovz * dt;
        p.ovx *= Math.exp(-2 * dt);
        p.ovz *= Math.exp(-2 * dt);
        if (p.timer <= 0) p.state = p.edge.cross && p.s === 0 ? 'wait' : 'walk';
        break;
      case 'react':
        p.timer -= dt;
        p.pace = 0;
        if (car) p.yaw = lerpAngle(p.yaw, Math.atan2(car.x - p.x, car.z - p.z), damp(8, dt));
        if (p.emote === 'jump') {
          // Little hops.
          p.ovy -= 22 * dt;
          p.oy += p.ovy * dt;
          if (p.oy <= 0) { p.oy = 0; p.ovy = 4.2; }
        }
        if (p.timer <= 0) {
          p.oy = 0; p.ovy = 0;
          p.state = p.edge.cross && p.s === 0 ? 'wait' : 'walk';
        }
        break;
      case 'fly':
        p.ovy -= 15 * dt;
        p.oy += p.ovy * dt;
        p.ox += p.ovx * dt;
        p.oz += p.ovz * dt;
        p.pitch += p.spinP * dt;
        p.roll += p.spinR * dt;
        p.pace = 0;
        if (p.oy <= 0 && p.ovy < 0) {
          p.oy = 0;
          p.ovy = 0;
          p.ovx *= 0.35;
          p.ovz *= 0.35;
          p.state = 'down';
          p.timer = 2.4 + (p.id % 3) * 0.3;
          // Wrap the tumble angle so settling flat is a short move.
          p.pitch = ((((p.pitch + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
          p.roll = 0;
          p.spinP = 0;
          p.spinR = 0;
        }
        break;
      case 'down':
        p.timer -= dt;
        p.pace = 0;
        // Settle flat, face up or face down.
        p.pitch += ((p.id % 2 ? 1.5 : -1.5) - p.pitch) * damp(10, dt);
        p.ox += p.ovx * dt;
        p.oz += p.ovz * dt;
        p.ovx *= Math.exp(-5 * dt);
        p.ovz *= Math.exp(-5 * dt);
        if (p.timer <= 0) { p.state = 'rise'; p.timer = 0.9; }
        break;
      case 'rise': {
        p.timer -= dt;
        p.pitch *= Math.exp(-6 * dt);
        if (p.timer <= 0) {
          p.pitch = 0;
          p.state = p.edge.cross && p.s === 0 ? 'wait' : 'walk';
        }
        break;
      }
    }

    // ---- follow the path (not while being knocked around) -------------------------
    const t = this.target(p);
    const k = damp(9, dt);
    p.px += (t.x - p.px) * k;
    p.pz += (t.z - p.pz) * k;
    // Offsets spring back to the path after a dodge.
    if (p.state === 'walk' || p.state === 'wait' || p.state === 'react') {
      const len = Math.hypot(p.ox, p.oz);
      if (len > 1e-4) {
        const back = Math.min(len, 2.2 * dt);
        p.ox -= (p.ox / len) * back;
        p.oz -= (p.oz / len) * back;
      }
    }
    p.x = p.px + p.ox;
    p.z = p.pz + p.oz;

    // ---- facing --------------------------------------------------------------------
    if (p.state === 'walk') {
      const d = edgeDir(p);
      p.yaw = lerpAngle(p.yaw, Math.atan2(d.x, d.z), damp(10, dt));
    } else if (p.state === 'wait') {
      const d = edgeDir(p);
      p.yaw = lerpAngle(p.yaw, Math.atan2(d.x, d.z), damp(4, dt));
    } else if (p.state === 'scare') {
      const m = Math.hypot(p.ovx, p.ovz);
      if (m > 0.3) p.yaw = lerpAngle(p.yaw, Math.atan2(p.ovx, p.ovz), damp(14, dt));
    }
    p.phase += dt * (3.4 + p.pace * 4.2) * (p.pace > 0.02 ? 1 : 0.2);

    if (near && this.colliders) this.pushOut(p);
  }

  /** Slide out of lamp posts, trees, bins and buildings. */
  private pushOut(p: Ped) {
    const c = this.colliders!;
    const near = c.near(p.x, p.z, 1.5);
    for (const o of near.circles) {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = o.r + RADIUS;
      if (d < min && d > 1e-5) {
        p.ox += (dx / d) * (min - d);
        p.oz += (dz / d) * (min - d);
        p.x = p.px + p.ox;
        p.z = p.pz + p.oz;
      }
    }
    for (const b of near.boxes) {
      if (b.h < 0.5 || (b.y0 ?? 0) > 1) continue;
      const x0 = b.x0 - RADIUS, x1 = b.x1 + RADIUS, z0 = b.z0 - RADIUS, z1 = b.z1 + RADIUS;
      if (p.x <= x0 || p.x >= x1 || p.z <= z0 || p.z >= z1) continue;
      const left = p.x - x0, right = x1 - p.x, back = p.z - z0, front = z1 - p.z;
      const m = Math.min(left, right, back, front);
      if (m === left) p.ox -= left; else if (m === right) p.ox += right; else if (m === back) p.oz -= back; else p.oz += front;
      p.x = p.px + p.ox;
      p.z = p.pz + p.oz;
    }
  }

  /** Car against one person. Slow bumps shove them aside, fast ones knock them down. */
  private collideCar(p: Ped, car: CarState, speed: number): boolean {
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    for (const a of CAR_OFFSETS) {
      const dx = p.x - (car.x + s * a), dz = p.z - (car.z + c * a);
      const d = Math.hypot(dx, dz), min = CAR_RADIUS + RADIUS;
      if (d >= min || d < 1e-5) continue;
      const nx = dx / d, nz = dz / d;
      if (speed < 2.5) {
        // Gentle bump: step away.
        p.ox += nx * (min - d);
        p.oz += nz * (min - d);
        p.state = 'scare';
        p.timer = 0.6;
        p.ovx = nx * 3;
        p.ovz = nz * 3;
        return false;
      }
      p.state = 'fly';
      p.ovx = car.vx * 0.9 + nx * 1.5;
      p.ovz = car.vz * 0.9 + nz * 1.5;
      p.ovy = clamp(2.2 + speed * 0.13, 2.5, 7.5);
      p.oy = 0.05;
      p.spinP = (p.id % 2 ? 1 : -1) * (5 + speed * 0.25);
      p.spinR = (p.id % 3 - 1) * 3;
      p.hits++;
      this.hits++;
      // The car loses a little speed.
      car.vx *= 0.97;
      car.vz *= 0.97;
      return true;
    }
    return false;
  }
}

export interface PedPose {
  /** Position of the hip centre in the world */
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  legL: number; legR: number; armL: number; armR: number;
  /** Extra sideways raise for arms (waving), radians */
  armLz: number; armRz: number;
}

/** Turn a ped's state into joint angles. */
export function pose(p: Ped, time: number, out: PedPose): PedPose {
  const ground = groundHeight(p.x, p.z);
  const swing = Math.sin(p.phase);
  const amp = clamp(p.pace, 0, 1.4) * 0.6;
  let legL = swing * amp, legR = -swing * amp, armL = -swing * amp * 0.8, armR = swing * amp * 0.8;
  let armLz = 0, armRz = 0;
  let bob = Math.abs(Math.cos(p.phase)) * 0.035 * Math.min(1, p.pace);
  let pitch = p.pitch, roll = p.roll;
  let lift = 0;
  if (p.state === 'wait') {
    // Weight shift while waiting.
    armL = armR = 0;
    legL = Math.sin(time * 1.5 + p.id) * 0.04;
    legR = -legL;
  } else if (p.state === 'scare') {
    pitch = 0.22;
    armL = -1.2 + swing * 0.5;
    armR = -1.2 - swing * 0.5;
  } else if (p.state === 'react') {
    bob = 0;
    legL = legR = 0;
    armL = armR = 0;
    if (p.emote === 'wave') {
      armR = -2.7;
      armRz = -0.3 - Math.sin(time * 13 + p.id) * 0.4;
    } else if (p.emote === 'jump') {
      armL = armR = -2.5;
      armLz = 0.35;
      armRz = -0.35;
      legL = legR = 0.25;
    } else {
      armR = -1.9 + Math.sin(time * 16 + p.id) * 0.35;
      armL = 0.2;
    }
    lift = p.oy;
  } else if (p.state === 'fly') {
    legL = Math.sin(time * 14 + p.id) * 0.9;
    legR = -legL;
    armL = -2 + Math.sin(time * 17) * 0.7;
    armR = -2 - Math.sin(time * 17) * 0.7;
    armLz = 0.6;
    armRz = -0.6;
    lift = p.oy;
  } else if (p.state === 'down' || p.state === 'rise') {
    legL = legR = armL = armR = 0.1;
    bob = 0;
  }
  // Lying people rest on the ground instead of floating at hip height.
  const lying = Math.min(1, Math.abs(Math.sin(pitch)));
  out.x = p.x;
  out.z = p.z;
  out.y = ground + HIP_HEIGHT * (1 - lying * 0.78) + lying * 0.1 + bob + lift;
  out.yaw = p.yaw;
  out.pitch = pitch;
  out.roll = roll;
  out.legL = legL; out.legR = legR; out.armL = armL; out.armR = armR; out.armLz = armLz; out.armRz = armRz;
  return out;
}
