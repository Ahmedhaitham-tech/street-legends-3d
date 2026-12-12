/** Fuel: a tank, how fast it burns, and what filling it costs. Pure logic, no drawing. */

export const TANK = 60;          // litres
export const PRICE = 2;          // EGP per litre (game value)
export const FILL_RATE = 6;      // litres per second at the pump
export const LOW = 0.2;          // below this share the gauge turns orange
export const CRITICAL = 0.08;    // below this share it turns red
export const PUMP_RANGE = 4.5;   // metres from the pump
export const PUMP_SPEED = 2.5;   // must be this slow (m/s)

/** Litres per second. Idling sips, a full throttle at speed drinks, nitro is thirsty. */
export function burnRate(throttle: number, speedMs: number, boosting: boolean): number {
  const kmh = Math.abs(speedMs) * 3.6;
  const t = Math.max(0, Math.min(1, throttle));
  return 0.008 + t * (0.02 + kmh * 0.00018) + (boosting ? 0.03 : 0);
}

export class Fuel {
  litres = TANK;
  /** Cash left over from rounding, so that tiny steps still add up to real money. */
  private owed = 0;

  get share() { return this.litres / TANK; }
  get empty() { return this.litres <= 0.001; }
  reset(l = TANK) { this.litres = Math.max(0, Math.min(TANK, l)); this.owed = 0; }

  burn(dt: number, throttle: number, speedMs: number, boosting: boolean) {
    if (this.empty) return;
    this.litres = Math.max(0, this.litres - burnRate(throttle, speedMs, boosting) * dt);
  }

  /**
   * Pour fuel for `dt` seconds. `cash` is what the player has. Returns the litres added and the cost.
   * Stops when the tank is full or the money runs out (`broke`).
   */
  refuel(dt: number, cash: number): { litres: number; cost: number; full: boolean; broke: boolean } {
    const room = TANK - this.litres;
    if (room < 0.05) return { litres: 0, cost: 0, full: true, broke: false };
    let l = Math.min(room, FILL_RATE * dt);
    const afford = Math.max(0, cash) / PRICE;
    let broke = false;
    if (l > afford) { l = afford; broke = true; }
    this.litres += l;
    return { litres: l, cost: l * PRICE, full: TANK - this.litres < 0.05, broke };
  }
}

/** Money is paid in whole piastres. Collects the pending amount and keeps the remainder. */
export function roundCash(x: number): number { return Math.round(x * 100) / 100; }
