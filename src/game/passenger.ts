// A real person for a job: they wait on the pavement, walk to your car, get in, ride, and walk away at the end.
// Pure logic (no DOM or GL) so it can be tested. The game draws them with the same people meshes as the crowd.

export type PassState = 'wait' | 'walk' | 'back' | 'enter' | 'ride' | 'exit' | 'leave' | 'gone';
export interface CarRef { x: number; z: number; yaw: number; speed: number }

/** Back seat on the kerb side, in car space (+x is the left side, +z is forward). */
export const SEAT = { x: -0.42, z: -0.3 };
/** Where they stand to get in: beside the right back door. */
export const DOOR = { x: -1.5, z: -0.3 };
export const WALK_SPEED = 3.2;
export const ENTER_TIME = 0.55;
export const LEAVE_DISTANCE = 8;

export const toWorld = (car: { x: number; z: number; yaw: number }, lx: number, lz: number): [number, number] => {
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
  return [car.x + c * lx + s * lz, car.z - s * lx + c * lz];
};

export class Passenger {
  state: PassState = 'wait';
  yaw = 0;
  phase = 0;
  /** 0 standing still, 1 walking. Drives the leg swing. */
  pace = 0;
  /** True while they wave at an approaching car. */
  waving = false;
  /** 0 standing, 1 sitting. */
  sit = 0;
  private t = 0;
  private from: [number, number] = [0, 0];
  private goal: [number, number] = [0, 0];
  private idle = 0;

  constructor(public x: number, public z: number, public variant: number, public shirt: number, public pants: number, public home: [number, number] = [x, z]) {
    this.yaw = Math.random() * 6;
  }

  get inCar() { return this.state === 'ride' || this.state === 'enter' || this.state === 'exit'; }
  get done() { return this.state === 'gone'; }

  /** The car has stopped next to them: walk to it. */
  call() { if (this.state === 'wait' || this.state === 'back') this.state = 'walk'; }
  /** Put them in the seat at once (used when the job moves on without waiting for the walk). */
  snapIn() { if (this.state !== 'ride') { this.state = 'ride'; this.sit = 1; } }
  /** The car drove off before they got in: go back to where they were standing. */
  recall() { if (this.state === 'walk') this.state = 'back'; }
  /** The ride is over: get out of the car. */
  getOut(car: CarRef) {
    if (this.state !== 'ride' && this.state !== 'enter') return;
    this.state = 'exit';
    this.t = 0;
    this.from = [this.x, this.z];
    this.goal = toWorld(car, DOOR.x, DOOR.z);
  }
  /** Walk away along (dx, dz) and disappear. */
  leave(dx: number, dz: number, dist = LEAVE_DISTANCE) {
    if (this.state === 'gone') return;
    const l = Math.hypot(dx, dz) || 1;
    this.state = 'leave';
    this.goal = [this.x + (dx / l) * dist, this.z + (dz / l) * dist];
    this.waving = false;
    this.t = 0;
  }
  /** Walk off in the direction away from the car's right side (used after getting out). */
  leaveFromCar(car: CarRef) {
    this.leave(-Math.cos(car.yaw), Math.sin(car.yaw));
  }

  private step(dt: number, tx: number, tz: number, speed: number) {
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { this.pace = 0; return true; }
    const k = Math.min(d, speed * dt);
    this.x += (dx / d) * k;
    this.z += (dz / d) * k;
    const want = Math.atan2(dx, dz);
    let da = want - this.yaw;
    da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
    this.yaw += da * Math.min(1, dt * 10);
    this.pace = Math.min(1, speed / 3.2);
    this.phase += dt * speed * 3.1;
    return d - k < 0.05;
  }

  update(dt: number, car: CarRef | null) {
    switch (this.state) {
      case 'wait': {
        this.pace = 0;
        this.idle += dt;
        if (car) {
          const dx = car.x - this.x, dz = car.z - this.z, d = Math.hypot(dx, dz);
          this.waving = d < 40;
          if (d < 55) this.yaw = Math.atan2(dx, dz);
        } else this.waving = false;
        break;
      }
      case 'back':
        this.waving = false;
        if (this.step(dt, this.home[0], this.home[1], 2.4)) this.state = 'wait';
        break;
      case 'walk': {
        this.waving = false;
        if (!car) break;
        const [tx, tz] = toWorld(car, DOOR.x, DOOR.z);
        if (this.step(dt, tx, tz, WALK_SPEED) && Math.hypot(tx - this.x, tz - this.z) < 0.3) {
          this.state = 'enter';
          this.t = 0;
          this.from = [this.x, this.z];
        }
        break;
      }
      case 'enter': {
        this.pace = 0;
        this.t = Math.min(1, this.t + dt / ENTER_TIME);
        if (car) {
          const [sx, sz] = toWorld(car, SEAT.x, SEAT.z);
          const k = this.t * this.t * (3 - 2 * this.t);
          this.x = this.from[0] + (sx - this.from[0]) * k;
          this.z = this.from[1] + (sz - this.from[1]) * k;
          this.yaw = car.yaw;
        }
        this.sit = this.t;
        if (this.t >= 1) this.state = 'ride';
        break;
      }
      case 'ride':
        this.pace = 0;
        this.sit = 1;
        if (car) { [this.x, this.z] = toWorld(car, SEAT.x, SEAT.z); this.yaw = car.yaw; }
        break;
      case 'exit': {
        this.pace = 0;
        this.t = Math.min(1, this.t + dt / ENTER_TIME);
        const k = this.t * this.t * (3 - 2 * this.t);
        this.x = this.from[0] + (this.goal[0] - this.from[0]) * k;
        this.z = this.from[1] + (this.goal[1] - this.from[1]) * k;
        this.sit = 1 - this.t;
        if (this.t >= 1) {
          if (car) this.leaveFromCar(car); else this.leave(1, 0);
        }
        break;
      }
      case 'leave':
        this.sit = 0;
        if (this.step(dt, this.goal[0], this.goal[1], 1.9)) {
          this.t += dt;
          this.pace = 0;
          if (this.t > 0.6) this.state = 'gone';
        }
        break;
      case 'gone':
        break;
    }
  }
}
