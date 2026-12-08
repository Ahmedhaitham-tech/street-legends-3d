// Floors and stairs inside the buildings you can walk into. Pure logic (no DOM or GL).
export const PITCH = 4.5;   // height from one floor to the next
export const SLAB = 0.3;    // thickness of a floor
export const STEP_UP = 0.6; // the most you can step up without stairs

export interface Rect { x0: number; z0: number; x1: number; z1: number }
/** A hole in the floor of storey k (where the stairs come up). */
export interface Hole extends Rect { k: number }
/** A straight flight of stairs. `a0` is where the bottom is and `a1` where the top is, measured along `axis`. */
export interface Stair extends Rect { axis: 'x' | 'z'; a0: number; a1: number; yBottom: number; yTop: number }
export interface Interior {
  room: Rect;
  /** Height of the ground floor. */
  baseY: number;
  /** How many storeys you can walk on (0 is the ground floor). */
  storeys: number;
  holes: Hole[];
  stairs: Stair[];
}

export const floorY = (it: Interior, k: number) => it.baseY + k * PITCH;
export const inRect = (r: Rect, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;

/** Height of the stairs under a point (the middle of the step there). */
export function rampY(s: Stair, x: number, z: number) {
  const p = s.axis === 'x' ? x : z;
  const t = Math.min(1, Math.max(0, (p - s.a0) / (s.a1 - s.a0)));
  const n = 24, rise = (s.yTop - s.yBottom) / n;
  return s.yBottom + Math.min(n - 1, Math.floor(t * n)) * rise + rise;
}

/** The height you stand at: the highest floor or stair under (x,z) that is no more than a step above `y`. */
export function supportAt(ints: Interior[], x: number, z: number, y: number, ground: number): number {
  let best = -Infinity, inside = false;
  const lim = y + STEP_UP;
  for (const it of ints) {
    if (!inRect(it.room, x, z)) continue;
    inside = true;
    for (let k = 0; k < it.storeys; k++) {
      if (k > 0 && it.holes.some((h) => h.k === k && inRect(h, x, z))) continue;
      const f = floorY(it, k);
      if (f <= lim && f > best) best = f;
    }
    for (const s of it.stairs) {
      if (!inRect(s, x, z)) continue;
      const f = rampY(s, x, z);
      if (f <= lim && f > best) best = f;
    }
  }
  return inside && best > -Infinity ? best : ground;
}

/** True when (x,z) is on a flight of stairs that is too high to step onto from height y (you would walk into its side). */
export function stairBlocked(ints: Interior[], x: number, z: number, y: number): boolean {
  for (const it of ints) {
    if (!inRect(it.room, x, z)) continue;
    for (const s of it.stairs) if (inRect(s, x, z) && s.yBottom <= y + 1 && rampY(s, x, z) > y + STEP_UP) return true;
  }
  return false;
}
