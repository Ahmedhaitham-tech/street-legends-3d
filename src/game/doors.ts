// Openable doors: shop doors you walk through and garage doors you drive through.
// Pure logic (no DOM or GL) so it can be tested. A closed door is a solid box in the collision
// grid; an open one is moved far away so nothing collides with it.
import { Box, DoorSpec } from './world';

export interface Door extends DoorSpec { open: number; want: boolean; home: Box }

const FAR = 1e6;
/** Seconds for the door to move all the way. */
export const OPEN_TIME = { shop: 0.5, garage: 2.4 };
/** The doorway is clear once the door is opened this far. */
export const CLEAR_AT = { shop: 0.4, garage: 0.6 };
/** How far away you can be to use a door: on foot, and from a car (garage doors only). */
export const FOOT_REACH = { shop: 3.2, garage: 5 };
export const CAR_REACH = 14;

export class Doors {
  list: Door[];
  constructor(specs: DoorSpec[]) {
    this.list = specs.map((s) => ({ ...s, open: 0, want: false, home: { ...s.box } }));
  }

  private apply(d: Door) {
    const s = d.box, h = d.home;
    if (d.open < CLEAR_AT[d.kind]) { s.x0 = h.x0; s.x1 = h.x1; s.z0 = h.z0; s.z1 = h.z1; }
    else { s.x0 = s.x1 = s.z0 = s.z1 = FAR; }
  }

  reset() {
    for (const d of this.list) { d.open = 0; d.want = false; this.apply(d); }
  }

  update(dt: number) {
    for (const d of this.list) {
      const goal = d.want ? 1 : 0;
      if (d.open === goal) continue;
      const step = dt / OPEN_TIME[d.kind];
      d.open = d.open < goal ? Math.min(goal, d.open + step) : Math.max(goal, d.open - step);
      this.apply(d);
    }
  }

  toggle(d: Door) { d.want = !d.want; return d.want; }

  /** Closest door you could use from here. `car` limits it to garage doors, from further away. */
  nearest(x: number, z: number, car: boolean): Door | null {
    let best: Door | null = null, bd = Infinity;
    for (const d of this.list) {
      if (car && d.kind !== 'garage') continue;
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist <= (car ? CAR_REACH : FOOT_REACH[d.kind]) && dist < bd) { bd = dist; best = d; }
    }
    return best;
  }
}
