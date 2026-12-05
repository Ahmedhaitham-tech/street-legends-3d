// Tyre smoke and exhaust backfire. Pure logic (no DOM or GL) so it can be tested; Game draws the particles.
import { CarState } from './physics';
import { MeshBuilder, MeshData, MAT, hex } from '../engine/mesh';
import { Vec3 } from '../engine/math';

export interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number }
export interface Pop { x: number; y: number; z: number; yaw: number; age: number; size: number }

export const MAX_PUFFS = 120;
export const MAX_POPS = 16;
export const POP_LIFE = 0.14;
const REAR = -1.35;      // rear axle, metres behind the middle of the car
const WHEEL_SIDE = 0.85; // distance of each rear wheel from the middle
const PIPE_BACK = -2.3;  // exhaust tips
const PIPE_SIDE = 0.5;

/** Size and see-through amount of a smoke puff at its current age. */
export const puffSize = (p: Puff) => 0.55 + 2.0 * (p.age / p.life);
export const puffAlpha = (p: Puff) => Math.min(1, p.age / 0.12) * (1 - p.age / p.life) * 0.17;

export class Effects {
  puffs: Puff[] = [];
  pops: Pop[] = [];
  /** Totals since reset, used by tests. */
  stats = { puffs: 0, pops: 0 };
  /** 1 = full, lower on slow phones. */
  quality = 1;
  onPop: (strength: number) => void = () => {};
  rand: () => number = Math.random;
  private acc = 0;
  private prevThrottle = 0;
  private prevBoost = false;
  private cooldown = 0;
  private queue: number[] = []; // seconds until each queued bang

  reset() {
    this.puffs.length = 0;
    this.pops.length = 0;
    this.queue.length = 0;
    this.acc = 0;
    this.cooldown = 0;
    this.prevThrottle = 0;
    this.prevBoost = false;
    this.stats = { puffs: 0, pops: 0 };
  }

  /** Call once per frame while driving. */
  update(dt: number, car: CarState, throttle: number) {
    const speed = Math.hypot(car.vx, car.vz);
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const lx = fz, lz = -fx;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // Tyre smoke while the car slides, handbrakes or brakes hard.
    if (speed > 5 && car.skid > 0.3 && car.y < 0.6) {
      this.acc += dt * 70 * car.skid * this.quality;
      while (this.acc >= 1) {
        this.acc -= 1;
        const side = this.rand() < 0.5 ? -1 : 1;
        this.addPuff(car.x + fx * REAR + lx * WHEEL_SIDE * side, car.z + fz * REAR + lz * WHEEL_SIDE * side, car, lx * side);
      }
    } else this.acc = 0;

    // Backfire: lifting off at high revs, or the nitro running out.
    if (this.prevThrottle > 0.6 && throttle < 0.15 && car.rpm > 5200 && speed > 8 && this.rand() < 0.75) this.bang(2 + (this.rand() < 0.5 ? 1 : 0));
    if (this.prevBoost && !car.boosting) this.bang(3);
    this.prevThrottle = throttle;
    this.prevBoost = car.boosting;

    for (let i = this.queue.length - 1; i >= 0; i--) {
      this.queue[i] -= dt;
      if (this.queue[i] <= 0) {
        this.queue.splice(i, 1);
        this.fire(car, fx, fz, lx, lz);
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs[i] = this.puffs[this.puffs.length - 1]; this.puffs.pop(); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const drag = Math.exp(-1.6 * dt);
      p.vx *= drag; p.vz *= drag;
    }
    for (let i = this.pops.length - 1; i >= 0; i--) {
      this.pops[i].age += dt;
      if (this.pops[i].age >= POP_LIFE) { this.pops[i] = this.pops[this.pops.length - 1]; this.pops.pop(); }
    }
  }

  /** The driver changed gear by hand: a pop if the engine is revving. */
  shift(car: CarState, throttle: number) {
    if (car.rpm > 4200 && throttle > 0.3 && this.rand() < 0.85) this.bang(1 + (this.rand() < 0.4 ? 1 : 0));
  }

  private bang(n: number) {
    if (this.cooldown > 0) return;
    this.cooldown = 0.35;
    for (let i = 0; i < n; i++) this.queue.push(i * (0.05 + this.rand() * 0.09));
  }

  private fire(car: CarState, fx: number, fz: number, lx: number, lz: number) {
    const size = 0.8 + this.rand() * 0.6;
    for (const side of [-1, 1]) {
      if (this.pops.length >= MAX_POPS) break;
      this.pops.push({ x: car.x + fx * PIPE_BACK + lx * PIPE_SIDE * side, y: car.y + 0.45, z: car.z + fz * PIPE_BACK + lz * PIPE_SIDE * side, yaw: car.yaw, age: 0, size });
    }
    this.stats.pops++;
    this.onPop(size);
  }

  private addPuff(x: number, z: number, car: CarState, out: number) {
    if (this.puffs.length >= MAX_PUFFS) return;
    const r = this.rand;
    this.puffs.push({
      x: x + (r() - 0.5) * 0.3, y: car.y + 0.25, z: z + (r() - 0.5) * 0.3,
      vx: car.vx * 0.25 + out * (0.4 + r() * 0.8) + (r() - 0.5) * 0.6, vy: 0.5 + r() * 0.7, vz: car.vz * 0.25 + (r() - 0.5) * 0.6,
      age: 0, life: 0.9 + r() * 0.7,
    });
    this.stats.puffs++;
  }
}

/** A rough ball (once-subdivided icosahedron) that grows into a smoke puff. Radius 0.5. */
export function puffMesh(): MeshData {
  const t = (1 + Math.sqrt(5)) / 2;
  const base: Vec3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = (v: Vec3): Vec3 => { const l = Math.hypot(...v); return [(v[0] / l) * 0.5, (v[1] / l) * 0.5, (v[2] / l) * 0.5]; };
  const mid = (a: Vec3, b: Vec3): Vec3 => norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  const b = new MeshBuilder();
  const white: Vec3 = [1, 1, 1];
  const put = (a: Vec3, c: Vec3, d: Vec3) => {
    const cross = [(c[1] - a[1]) * (d[2] - a[2]) - (c[2] - a[2]) * (d[1] - a[1]), (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]), (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0])];
    const outward = cross[0] * (a[0] + c[0] + d[0]) + cross[1] * (a[1] + c[1] + d[1]) + cross[2] * (a[2] + c[2] + d[2]);
    if (outward >= 0) b.tri(a, c, d, white, MAT.GLOW); else b.tri(a, d, c, white, MAT.GLOW);
  };
  for (const [i, j, k] of faces) {
    const a = norm(base[i]), c = norm(base[j]), d = norm(base[k]);
    const ab = mid(a, c), cd = mid(c, d), da = mid(d, a);
    put(a, ab, da); put(ab, c, cd); put(da, cd, d); put(ab, cd, da);
  }
  return b.build();
}

/** Orange exhaust flame pointing along -Z, about one metre long. */
export function backfireMesh(): MeshData {
  const b = new MeshBuilder();
  for (const [r, len, color] of [[0.17, 1.1, hex('#ff6a10')], [0.09, 0.65, hex('#fff2b0')]] as const) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2, n = ((i + 1) / 7) * Math.PI * 2;
      b.tri([Math.cos(a) * r, Math.sin(a) * r, 0], [0, 0, -len], [Math.cos(n) * r, Math.sin(n) * r, 0], color, MAT.GLOW);
    }
  }
  return b.build();
}
