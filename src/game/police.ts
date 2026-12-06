// Police: a wanted level, patrol cars that chase you along the roads, and getting busted.
// Pure logic (no DOM or GL) so it can be tested; Game draws the cars.
import { clamp, rng, wrapAngle } from '../engine/math';
import { LINES, SPACING, lineAt, Colliders } from './world';
import { CarState, Controls, NO_CONTROLS, createCar, stepCar, contact, CAR_OFFSETS, CAR_RADIUS } from './physics';
import { CARS, CarSpec } from './cars';

/** Heat needed for 1, 2 and 3 stars. */
export const STAR_AT = [18, 50, 90];
/** Top speed (m/s) of police cars at each star level (index = stars). */
export const COP_TOP = [30, 36, 46, 56];
export const COPS_FOR = [0, 2, 3, 4];
export const SIGHT = 75;
export const BUST_RADIUS = 6.5;
export const BUST_SPEED = 7;
export const BUST_TIME = 2.2;
export const SPAWN_MIN = 105;
export const SPAWN_MAX = 190;
export const GIVE_UP = 340;
/** After a new crime the police are given this long to find you before the heat can start to fade. */
export const GRACE = 12;

export const starsFor = (heat: number) => (heat >= STAR_AT[2] ? 3 : heat >= STAR_AT[1] ? 2 : heat >= STAR_AT[0] ? 1 : 0);

/** Crime sizes, in heat. One pedestrian knocked over is enough for a star. */
export const CRIME = { pedestrian: 35, crash: 22, ramCop: 40 };

type Node = [number, number];

export interface Cop {
  id: number;
  car: CarState;
  spec: CarSpec;
  path: Node[];
  at: number;
  repath: number;
  stuck: number;
  reverse: number;
  reverseSteer: number;
  los: boolean;
  losTimer: number;
  dist: number;
  /** Seconds since this car was told to stand down */
  idle: number;
  controls: Controls;
}

const nearestLine = (v: number) => clamp(Math.round((v - lineAt(0)) / SPACING), 0, LINES - 1);
const nodeOf = (x: number, z: number): Node => [nearestLine(x), nearestLine(z)];

/** Shortest way along the road grid between two junctions (breadth first). */
export function route(a: Node, b: Node): Node[] {
  const key = (n: Node) => n[0] * LINES + n[1];
  const prev = new Map<number, Node | null>([[key(a), null]]);
  const queue: Node[] = [a];
  for (let h = 0; h < queue.length; h++) {
    const n = queue[h];
    if (n[0] === b[0] && n[1] === b[1]) break;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const m: Node = [n[0] + dx, n[1] + dz];
      if (m[0] < 0 || m[1] < 0 || m[0] >= LINES || m[1] >= LINES || prev.has(key(m))) continue;
      prev.set(key(m), n);
      queue.push(m);
    }
  }
  const out: Node[] = [];
  let at: Node | null = b;
  while (at) { out.push(at); at = prev.get(key(at)) ?? null; }
  return out.reverse();
}

/** Can these two points see each other, or does a building get in the way? */
export function lineOfSight(world: Colliders, ax: number, az: number, bx: number, bz: number): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 5));
  for (let i = 1; i < n; i++) {
    const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
    for (const b of world.near(x, z, 1).boxes) if (b.h > 2 && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return false;
  }
  return true;
}

/** Two cars touching: both are pushed apart and slowed. Returns how hard they closed. */
export function bump(a: CarState, b: CarState): number {
  let worst = 0;
  if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) return 0;
  for (const oa of CAR_OFFSETS) for (const ob of CAR_OFFSETS) {
    const dx = a.x + Math.sin(a.yaw) * oa - (b.x + Math.sin(b.yaw) * ob);
    const dz = a.z + Math.cos(a.yaw) * oa - (b.z + Math.cos(b.yaw) * ob);
    const d = Math.hypot(dx, dz), min = CAR_RADIUS * 2;
    if (d >= min || d < 1e-5) continue;
    const nx = dx / d, nz = dz / d, depth = (min - d) * 0.5;
    const bvx = b.vx, bvz = b.vz, avx = a.vx, avz = a.vz;
    worst = Math.max(worst, contact(a, oa, nx, nz, depth, bvx, bvz), contact(b, ob, -nx, -nz, depth, avx, avz));
  }
  return worst;
}

export class Police {
  cops: Cop[] = [];
  heat = 0;
  stars = 0;
  /** Seconds since any cop last saw you. */
  unseen = 99;
  /** 0..BUST_TIME while a cop is next to a slow or stopped car. */
  bust = 0;
  busted = false;
  seen = false;
  enabled = true;
  stats = { spawned: 0, crimes: 0, maxStars: 0, escapes: 0, rams: 0 };
  rand = rng(4242);
  onStars: (stars: number, before: number) => void = () => {};
  onBusted: () => void = () => {};
  private nextId = 1;
  private spawnTimer = 0;
  private standDown = 0;
  private grace = 0;

  reset() {
    this.cops.length = 0;
    this.heat = 0;
    this.stars = 0;
    this.unseen = 99;
    this.bust = 0;
    this.busted = false;
    this.seen = false;
    this.spawnTimer = 0;
    this.standDown = 0;
    this.grace = 0;
    this.stats = { spawned: 0, crimes: 0, maxStars: 0, escapes: 0, rams: 0 };
  }

  /** The player did something wrong. */
  crime(amount: number) {
    if (!this.enabled || this.busted) return;
    this.stats.crimes++;
    this.setHeat(Math.min(130, this.heat + amount));
  }

  setHeat(h: number) {
    if (h > this.heat) this.grace = GRACE;
    this.heat = Math.max(0, h);
    const before = this.stars;
    this.stars = starsFor(this.heat);
    if (this.stars === before) return;
    this.stats.maxStars = Math.max(this.stats.maxStars, this.stars);
    if (this.stars === 0) { this.stats.escapes++; this.standDown = 0; }
    this.onStars(this.stars, before);
  }

  update(dt: number, player: CarState, world: Colliders) {
    if (!this.enabled || this.busted) return;
    if (this.stars > 0) this.spawnTimer -= dt;
    else this.standDown += dt;

    // Spawn up to the number of cars this star level brings.
    if (this.stars > 0 && this.cops.length < COPS_FOR[this.stars] && this.spawnTimer <= 0) {
      this.spawnTimer = 0.8;
      this.spawn(player);
    }

    let seen = false, near: Cop | null = null;
    const speed = Math.hypot(player.vx, player.vz);
    for (let i = this.cops.length - 1; i >= 0; i--) {
      const c = this.cops[i];
      c.dist = Math.hypot(c.car.x - player.x, c.car.z - player.z);
      c.losTimer -= dt;
      if (c.losTimer <= 0) { c.losTimer = 0.25; c.los = c.dist < SIGHT && lineOfSight(world, c.car.x, c.car.z, player.x, player.z); }
      if (c.dist >= SIGHT) c.los = false;
      if (c.los) seen = true;
      if (!near || c.dist < near.dist) near = c;
      // Cars that are far behind, or no longer needed, go away.
      if (this.stars === 0 ? (this.standDown > 6 && c.dist > 60) || c.dist > 160 : c.dist > GIVE_UP) { this.cops.splice(i, 1); continue; }
      this.drive(c, player, world, dt);
    }
    this.seen = seen;
    this.unseen = seen ? 0 : this.unseen + dt;

    // The longer they cannot find you, the more the heat drops.
    this.grace = Math.max(0, this.grace - dt);
    if (this.stars > 0 && this.unseen > 3 && this.grace <= 0) this.setHeat(this.heat - (2 + 2 * this.stars) * dt);

    // Police cars run into you and each other.
    let worst = 0;
    for (let i = 0; i < this.cops.length; i++) {
      worst = Math.max(worst, bump(player, this.cops[i].car));
      for (let j = i + 1; j < this.cops.length; j++) bump(this.cops[i].car, this.cops[j].car);
    }
    if (worst > 6) this.stats.rams++;

    // Busted: boxed in by a police car and nearly stopped.
    if (this.stars > 0 && near && near.dist < BUST_RADIUS && speed < BUST_SPEED) this.bust += dt;
    else this.bust = Math.max(0, this.bust - dt * 1.5);
    if (this.bust >= BUST_TIME) {
      this.busted = true;
      this.onBusted();
    }
  }

  private spawn(player: CarState) {
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(this.rand() * LINES), k = Math.floor(this.rand() * LINES);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => i + dx >= 0 && k + dz >= 0 && i + dx < LINES && k + dz < LINES);
      const [dx, dz] = dirs[Math.floor(this.rand() * dirs.length)];
      const t = 0.25 + this.rand() * 0.5;
      const x = lineAt(i) + dx * SPACING * t, z = lineAt(k) + dz * SPACING * t;
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      if (this.cops.some((c) => Math.hypot(c.car.x - x, c.car.z - z) < 30)) continue;
      // Face the way that points towards the player.
      const toward = (player.x - x) * dx + (player.z - z) * dz >= 0 ? 1 : -1;
      const yaw = Math.atan2(dx * toward, dz * toward);
      const car = createCar(x, z, yaw);
      car.vx = Math.sin(yaw) * 10; car.vz = Math.cos(yaw) * 10; // already rolling
      const spec: CarSpec = { ...CARS[0], id: 'police', name: 'POLICE', top: COP_TOP[this.stars] };
      this.cops.push({ id: this.nextId++, car, spec, path: [], at: 0, repath: 0, stuck: 0, reverse: 0, reverseSteer: 0, los: false, losTimer: 0, dist: d, idle: 0, controls: { ...NO_CONTROLS } });
      this.stats.spawned++;
      return;
    }
  }

  private drive(c: Cop, player: CarState, world: Colliders, dt: number) {
    const car = c.car;
    c.spec.top = COP_TOP[this.stars];
    const speed = Math.hypot(car.vx, car.vz);
    const chasing = this.stars > 0;
    // Where to aim: straight at you when they can see you, otherwise along the roads.
    let tx = player.x + player.vx * 0.35, tz = player.z + player.vz * 0.35;
    if (!(c.los && c.dist < 110)) {
      c.repath -= dt;
      if (c.repath <= 0 || !c.path.length) {
        c.repath = 1.2;
        c.path = route(nodeOf(car.x, car.z), nodeOf(player.x, player.z));
        c.at = 0;
      }
      while (c.at < c.path.length - 1) {
        const w = c.path[c.at];
        const wx = lineAt(w[0]) - car.x, wz = lineAt(w[1]) - car.z;
        const behind = wx * Math.sin(car.yaw) + wz * Math.cos(car.yaw) < 0;
        if (Math.hypot(wx, wz) < 14 || (behind && Math.hypot(wx, wz) < 40)) c.at++;
        else break;
      }
      const w = c.path[Math.min(c.at, c.path.length - 1)];
      if (w) { tx = lineAt(w[0]); tz = lineAt(w[1]); }
    }
    const err = wrapAngle(Math.atan2(tx - car.x, tz - car.z) - car.yaw);
    const ctl = c.controls;
    ctl.handbrake = false; ctl.nitro = false;
    if (c.reverse > 0) {
      c.reverse -= dt;
      ctl.throttle = 0; ctl.brake = 1; ctl.steer = c.reverseSteer;
    } else {
      const top = chasing ? c.spec.top : 14;
      const want = top * clamp(1.2 - Math.abs(err) * 0.95, 0.22, 1);
      ctl.steer = clamp(err * 2.2, -1, 1);
      if (speed > want + 2) { ctl.throttle = 0; ctl.brake = clamp((speed - want) / 12, 0.2, 1); }
      else { ctl.throttle = 1; ctl.brake = 0; }
      if (ctl.throttle > 0 && Math.abs(car.forward) < 1.5) c.stuck += dt; else c.stuck = 0;
      if (c.stuck > 1.1) { c.reverse = 1.1; c.reverseSteer = err > 0 ? -1 : 1; c.stuck = 0; }
    }
    stepCar(car, c.spec, ctl, world, dt);
  }
}
