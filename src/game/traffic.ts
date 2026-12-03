// AI traffic: cars follow right-hand lanes, obey signals and keep their distance.
import { rng, clamp, damp, lerpAngle } from '../engine/math';
import { LINES, SPACING, ROAD_HW, LANE, lineAt, HALF } from './world';
import { CarState, contact, CAR_OFFSETS, CAR_RADIUS } from './physics';

export type SignalColor = 0 | 1 | 2; // red, yellow, green
export const GREEN = 9, YELLOW = 2.5, ALLRED = 1.5;
export const CYCLE = 2 * (GREEN + YELLOW + ALLRED);

export function signalState(t: number): { ns: SignalColor; ew: SignalColor } {
  const p = ((t % CYCLE) + CYCLE) % CYCLE;
  const half = CYCLE / 2;
  const color = (q: number): SignalColor => (q < GREEN ? 2 : q < GREEN + YELLOW ? 1 : 0);
  return p < half ? { ns: color(p), ew: 0 } : { ns: 0, ew: color(p - half) };
}

/**
 * Seconds until cars on this road axis next get a non-red light (0 if they have one now).
 * 'ns' = cars driving along z, 'ew' = cars driving along x.
 */
export function redRemaining(t: number, axis: 'ns' | 'ew'): number {
  const p = ((t % CYCLE) + CYCLE) % CYCLE;
  const half = CYCLE / 2, g = GREEN + YELLOW;
  if (axis === 'ns') return p >= g ? CYCLE - p : 0;
  return p >= half + g ? CYCLE - p + half : p < half ? half - p : 0;
}

/** Values for the shader uniform: NS red/yellow/green, EW red/yellow/green. */
export function signalUniform(t: number): [number, number, number, number, number, number] {
  const s = signalState(t);
  const f = (v: SignalColor, i: number) => (v === i ? 1 : 0);
  return [f(s.ns, 0), f(s.ns, 1), f(s.ns, 2), f(s.ew, 0), f(s.ew, 1), f(s.ew, 2)];
}

type Node = [number, number];
interface Pt { x: number; z: number }

export interface TrafficCar {
  from: Node;
  to: Node;
  next: Node;
  /** Distance along the current piece */
  s: number;
  turning: boolean;
  curve: [Pt, Pt, Pt] | null;
  curveLen: number;
  speed: number;
  cruise: number;
  x: number; z: number; yaw: number;
  /** Knock-back from collisions */
  ox: number; oz: number; ovx: number; ovz: number; spin: number; stun: number;
  kind: number;
  color: number;
  blocked: number;
  ignore: number;
}

const SEG = SPACING - ROAD_HW * 2;
const dirOf = (a: Node, b: Node): Pt => ({ x: Math.sign(b[0] - a[0]), z: Math.sign(b[1] - a[1]) });

/** Point on the lane from a to b, measured from where the lane leaves junction a. */
function lanePoint(a: Node, b: Node, s: number): Pt {
  const d = dirOf(a, b);
  return {
    x: lineAt(a[0]) + d.x * (ROAD_HW + s) - d.z * LANE,
    z: lineAt(a[1]) + d.z * (ROAD_HW + s) + d.x * LANE,
  };
}

export class Traffic {
  cars: TrafficCar[] = [];
  private r: () => number;
  private obstacles: { x: number; z: number }[] = [];

  constructor(count: number, seed = 7, avoid: Pt = { x: 0, z: -50 }) {
    this.r = rng(seed);
    let guard = 0;
    while (this.cars.length < count && guard++ < 2000) {
      const from: Node = [Math.floor(this.r() * LINES), Math.floor(this.r() * LINES)];
      const options = this.neighbours(from);
      const to = options[Math.floor(this.r() * options.length)];
      const s = 6 + this.r() * (SEG - 28);
      const p = lanePoint(from, to, s);
      if (Math.hypot(p.x - avoid.x, p.z - avoid.z) < 45) continue;
      if (this.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 16)) continue;
      const d = dirOf(from, to);
      this.cars.push({
        from, to, next: this.pick(from, to), s, turning: false, curve: null, curveLen: 0,
        speed: 6, cruise: 9 + this.r() * 5, x: p.x, z: p.z, yaw: Math.atan2(d.x, d.z),
        ox: 0, oz: 0, ovx: 0, ovz: 0, spin: 0, stun: 0,
        kind: Math.floor(this.r() * 4), color: Math.floor(this.r() * 8), blocked: 0, ignore: 0,
      });
    }
  }

  private neighbours(n: Node): Node[] {
    const out: Node[] = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = n[0] + dx, z = n[1] + dz;
      if (x >= 0 && z >= 0 && x < LINES && z < LINES) out.push([x, z]);
    }
    return out;
  }

  private pick(from: Node, at: Node): Node {
    const options = this.neighbours(at).filter((n) => n[0] !== from[0] || n[1] !== from[1]);
    const d = dirOf(from, at);
    const straight = options.find((n) => n[0] === at[0] + d.x && n[1] === at[1] + d.z);
    if (straight && this.r() < 0.55) return straight;
    return options[Math.floor(this.r() * options.length)];
  }

  /** Free distance ahead of a car before the nearest obstacle in its lane. */
  private gap(c: TrafficCar, others: { x: number; z: number }[]): number {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    let best = Infinity;
    for (const o of others) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0.5) continue;
      if (Math.abs(dx * fz - dz * fx) > 2.7) continue;
      best = Math.min(best, ahead - 5.4);
    }
    return best;
  }

  /** `people` are pedestrians standing in the road; cars stop for them. */
  update(dt: number, time: number, player: { x: number; z: number } | null, people: { x: number; z: number }[] = []) {
    const signals = signalState(time);
    const obstacles = this.obstacles;
    obstacles.length = 0;
    for (const c of this.cars) obstacles.push(c);
    if (player) obstacles.push(player);
    for (const p of people) obstacles.push(p);
    for (const c of this.cars) {
      let target = c.turning ? Math.min(c.cruise, 7.5) : c.cruise;
      if (!c.turning) {
        const d = dirOf(c.from, c.to);
        const light = d.x === 0 ? signals.ns : signals.ew;
        const junction = this.neighbours(c.to).length > 2;
        const toStop = SEG - 6.4 - c.s; // distance from nose to the stop line
        if (junction && toStop > -1.2) {
          const mustStop = light === 0 || (light === 1 && toStop > c.speed * c.speed * 0.07);
          if (mustStop) target = Math.min(target, toStop < 0.4 ? 0 : Math.sqrt(2 * 5 * toStop));
        }
        if (SEG - c.s < 16) target = Math.min(target, 9);
      }
      c.ignore = Math.max(0, c.ignore - dt);
      const gap = this.gap(c, c.ignore > 0 && player ? [player] : obstacles);
      const limited = gap < 18 ? Math.max(0, Math.sqrt(2 * 5 * Math.max(0, gap - 0.8))) : Infinity;
      if (limited < target) target = limited;
      // Break grid-locks where cars wait for each other.
      if (limited < 0.6) {
        c.blocked += dt;
        if (c.blocked > 5 + (c.color % 4)) { c.ignore = 2.5; c.blocked = 0; }
      } else c.blocked = 0;

      c.stun = Math.max(0, c.stun - dt);
      if (c.stun > 0) target = 0;
      const rate = target < c.speed ? 14 : 4.5;
      c.speed += clamp(target - c.speed, -rate * dt, rate * dt);
      this.advance(c, c.speed * dt);

      // Spring back into the lane after being hit.
      c.ox += c.ovx * dt;
      c.oz += c.ovz * dt;
      const drag = Math.exp(-3.2 * dt);
      c.ovx *= drag;
      c.ovz *= drag;
      if (c.stun <= 0) {
        const back = 1 - damp(1.4, dt);
        c.ox *= back;
        c.oz *= back;
        c.spin *= back;
      }
    }
  }

  private advance(c: TrafficCar, dist: number) {
    c.s += dist;
    if (!c.turning && c.s >= SEG) {
      const p0 = lanePoint(c.from, c.to, SEG);
      const p2 = lanePoint(c.to, c.next, 0);
      const d0 = dirOf(c.from, c.to), d1 = dirOf(c.to, c.next);
      const straight = d0.x === d1.x && d0.z === d1.z;
      const p1 = straight ? { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 } : d0.x === 0 ? { x: p0.x, z: p2.z } : { x: p2.x, z: p0.z };
      c.curve = [p0, p1, p2];
      c.curveLen = (Math.hypot(p2.x - p0.x, p2.z - p0.z) + Math.hypot(p1.x - p0.x, p1.z - p0.z) + Math.hypot(p2.x - p1.x, p2.z - p1.z)) / 2;
      c.s -= SEG;
      c.turning = true;
    }
    if (c.turning && c.s >= c.curveLen) {
      c.s -= c.curveLen;
      c.turning = false;
      c.from = c.to;
      c.to = c.next;
      c.next = this.pick(c.from, c.to);
    }
    let yaw: number;
    if (c.turning && c.curve) {
      const t = c.s / c.curveLen, [a, b, d] = c.curve;
      c.x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * b.x + t * t * d.x;
      c.z = (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * b.z + t * t * d.z;
      yaw = Math.atan2((1 - t) * (b.x - a.x) + t * (d.x - b.x), (1 - t) * (b.z - a.z) + t * (d.z - b.z));
    } else {
      const p = lanePoint(c.from, c.to, c.s);
      c.x = p.x;
      c.z = p.z;
      const d = dirOf(c.from, c.to);
      yaw = Math.atan2(d.x, d.z);
    }
    c.yaw = lerpAngle(c.yaw, yaw, 0.5);
  }

  /** Two-way collision between the player and traffic. Returns the hardest hit. */
  collide(p: CarState): number {
    let worst = 0;
    for (const c of this.cars) {
      const cx = c.x + c.ox, cz = c.z + c.oz;
      if (Math.abs(cx - p.x) > 6 || Math.abs(cz - p.z) > 6) continue;
      const yaw = c.yaw + c.spin;
      for (const a of CAR_OFFSETS) {
        for (const b of CAR_OFFSETS) {
          const dx = p.x + Math.sin(p.yaw) * a - (c.x + c.ox + Math.sin(yaw) * b);
          const dz = p.z + Math.cos(p.yaw) * a - (c.z + c.oz + Math.cos(yaw) * b);
          const d = Math.hypot(dx, dz), min = CAR_RADIUS * 2;
          if (d >= min || d < 1e-5) continue;
          const nx = dx / d, nz = dz / d, depth = min - d;
          const tvx = Math.sin(c.yaw) * c.speed + c.ovx, tvz = Math.cos(c.yaw) * c.speed + c.ovz;
          const closing = -((p.vx - tvx) * nx + (p.vz - tvz) * nz);
          // The traffic car takes part of the overlap and momentum.
          c.ox -= nx * depth * 0.55;
          c.oz -= nz * depth * 0.55;
          contact(p, a, nx, nz, depth * 0.45, tvx * 0.8, tvz * 0.8);
          if (closing > 1) {
            c.ovx -= nx * closing * 0.65;
            c.ovz -= nz * closing * 0.65;
            c.spin = clamp(c.spin + (nx * Math.cos(yaw) - nz * Math.sin(yaw)) * b * closing * -0.012, -0.9, 0.9);
            c.stun = Math.min(2.5, 0.4 + closing * 0.1);
            c.speed *= 0.5;
            worst = Math.max(worst, closing);
          }
        }
      }
      // Keep knocked cars inside the city.
      const lim = HALF + ROAD_HW;
      c.ox = clamp(c.x + c.ox, -lim, lim) - c.x;
      c.oz = clamp(c.z + c.oz, -lim, lim) - c.z;
    }
    return worst;
  }
}
