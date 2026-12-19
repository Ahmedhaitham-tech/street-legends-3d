// Phone jobs: drive a taxi or deliver parcels for cash. Pure logic (no DOM or GL) so it can be tested.
import { lineAt, LINES, SPACING, Landmark } from './world';
import type { Ride } from './ride';

export type JobKind = 'taxi' | 'delivery';
export interface Place { x: number; z: number; name: string; type?: string; nx?: number; nz?: number }
export interface Work { cash: number; rides: number; deliveries: number; /** sum of ratings and how many were given */ stars: number; rated: number }
export interface Offer { kind: JobKind; who: string; from: Place; to: Place; metres: number; fare: number; seconds: number; ttl: number }
export interface Active { kind: JobKind; who: string; phase: 'pickup' | 'boarding' | 'dropoff'; from: Place; to: Place; metres: number; fare: number; total: number; time: number; hits: number }
export interface JobEvent { type: 'offer' | 'accepted' | 'boarding' | 'boardfail' | 'picked' | 'paid' | 'late' | 'cancelled' | 'expired'; text: string; amount?: number; stars?: number }
export interface Who { x: number; z: number; speed: number; onFoot: boolean }

export const OFFER_TIME = 25;
export const ARRIVE_RADIUS = { taxi: 9, delivery: 11 };
/** A car must be going slower than this (m/s) to pick up or drop off. */
export const STOP_SPEED = 5;
/** While a passenger walks to the car it must stay slower than this (m/s), and the passenger gives up after this many seconds. */
export const BOARD_SPEED = 8;
export const BOARD_TIMEOUT = 14;

const DISTRICTS = ['Downtown', 'Old Town', 'Harbor View', 'Central Station', 'City Hall', 'Grand Hotel', 'Sunset Mall', 'Tech Park', 'General Hospital', 'Stadium', 'University', 'Opera House', 'Riverside', 'Market Square', 'Airport Road', 'City Museum', 'Sports Club', 'Palm Plaza', 'Cinema Row', 'Lake Side'];
const PEOPLE = ['Ahmed', 'Mona', 'Omar', 'Salma', 'Youssef', 'Nour', 'Karim', 'Laila', 'Hassan', 'Dina', 'Tarek', 'Farida'];
const ITEMS = ['Pizza', 'Groceries', 'Parcel', 'Medicine', 'Flowers', 'Coffee order', 'Burgers', 'Books'];

/** Spots in the middle of each stretch of street. */
export function streetPlaces(): Place[] {
  const out: Place[] = [];
  let n = 0;
  for (let i = 0; i < LINES; i++) for (let j = 0; j < LINES - 1; j++) {
    const mid = lineAt(j) + SPACING / 2;
    out.push({ x: lineAt(i), z: mid, name: DISTRICTS[(n++ * 7) % DISTRICTS.length] });
    out.push({ x: mid, z: lineAt(i), name: DISTRICTS[(n++ * 7 + 3) % DISTRICTS.length] });
  }
  return out;
}

const toPlace = (l: Landmark): Place => ({ x: l.x, z: l.z, name: l.name, type: l.type, nx: l.nx, nz: l.nz });

/** The pavement in front of the shops you can walk into: pickup points for deliveries. */
export function shopPlaces(landmarks: Landmark[]): Place[] {
  return landmarks.filter((l) => l.kind === 'shop').map(toPlace);
}

/** Every named building: taxi rides start and end here. */
export function landmarkPlaces(landmarks: Landmark[]): Place[] {
  return landmarks.map(toPlace);
}

export const fareFor = (kind: JobKind, metres: number) => Math.round(kind === 'taxi' ? 18 + metres * 0.14 : 25 + metres * 0.16);
export const secondsFor = (metres: number) => Math.round((metres * 1.35) / 9 + 25);

export class Jobs {
  /** Which app is online. */
  mode: 'off' | JobKind = 'off';
  offer: Offer | null = null;
  active: Active | null = null;
  private wait = 0;
  private hitCool = 0;
  private boardT = 0;
  /** When true a taxi passenger has to walk to the car and get in (the game calls `board()`); otherwise they are in at once. */
  walkIn = false;

  constructor(public work: Work, private streets: Place[], private shops: Place[], private emit: (e: JobEvent) => void = () => {}, private rnd: () => number = Math.random) {}

  reset() { this.mode = 'off'; this.offer = null; this.active = null; this.wait = 0; }

  get rating() { return this.work.rated ? this.work.stars / this.work.rated : 0; }

  setMode(m: 'off' | JobKind) {
    if (this.active) return false;
    this.mode = m;
    this.offer = null;
    this.wait = 3 + this.rnd() * 3;
    return true;
  }

  /** Where you have to go now, if you are on a job. */
  target(): { x: number; z: number; phase: 'pickup' | 'dropoff'; kind: JobKind } | null {
    const a = this.active;
    if (!a) return null;
    const pick = a.phase !== 'dropoff';
    const p = pick ? a.from : a.to;
    return { x: p.x, z: p.z, phase: pick ? 'pickup' : 'dropoff', kind: a.kind };
  }

  private pick<T>(list: T[]): T { return list[Math.floor(this.rnd() * list.length)]; }

  private make(kind: JobKind, p: Who): Offer {
    const pool = kind === 'delivery' && this.shops.length ? this.shops : this.streets;
    const near = (l: Place[], from: { x: number; z: number }, lo: number, hi: number) => {
      for (let i = 0; i < 30; i++) {
        const c = this.pick(l), d = Math.hypot(c.x - from.x, c.z - from.z);
        if (d >= lo && d <= hi) return c;
      }
      return this.pick(l);
    };
    const from = near(pool, p, 120, 420);
    const dest = kind === 'delivery' ? this.streets.concat(this.shops) : this.streets;
    const to = near(dest.filter((d) => d !== from), from, 250, 650);
    const metres = Math.round(Math.hypot(to.x - from.x, to.z - from.z));
    return { kind, who: kind === 'taxi' ? this.pick(PEOPLE) : this.pick(ITEMS), from, to, metres, fare: fareFor(kind, metres), seconds: secondsFor(metres), ttl: OFFER_TIME };
  }

  accept() {
    const o = this.offer;
    if (!o || this.active) return false;
    this.active = { kind: o.kind, who: o.who, phase: 'pickup', from: o.from, to: o.to, metres: o.metres, fare: o.fare, total: o.seconds, time: o.seconds, hits: 0 };
    this.offer = null;
    this.emit({ type: 'accepted', text: o.kind === 'taxi' ? `Pick up ${o.who} at ${o.from.name}` : `Collect ${o.who} from ${o.from.name}` });
    return true;
  }

  decline() {
    if (!this.offer) return false;
    this.offer = null;
    this.wait = 3 + this.rnd() * 4;
    return true;
  }

  cancel() {
    if (!this.active) return false;
    this.active = null;
    this.wait = 4 + this.rnd() * 3;
    this.emit({ type: 'cancelled', text: 'Job cancelled' });
    return true;
  }

  /** Pay for something in a shop. False (and nothing taken) when the wallet is too thin. */
  spend(n: number) {
    if (this.work.cash < n) return false;
    this.work.cash -= n;
    return true;
  }

  /** The passenger is in the car. */
  board() {
    const a = this.active;
    if (!a || a.phase !== 'boarding') return false;
    a.phase = 'dropoff';
    a.time = a.total;
    this.emit({ type: 'picked', text: `${a.who} is in. Take them to ${a.to.name}` });
    return true;
  }

  /** The car hit something. */
  /** How the passenger felt about the drive (taxi rides only). When set it changes the fare, the tip and the stars. */
  ride: Ride | null = null;

  bump(strength: number) {
    if (this.active && strength > 4 && this.hitCool <= 0) { this.active.hits++; this.hitCool = 1; }
  }

  update(dt: number, p: Who) {
    this.hitCool -= dt;
    const a = this.active;
    if (a) {
      const t = a.phase === 'dropoff' ? a.to : a.from;
      const near = Math.hypot(t.x - p.x, t.z - p.z) < ARRIVE_RADIUS[a.kind];
      const ready = near && (p.onFoot ? a.kind === 'delivery' : p.speed < STOP_SPEED);
      if (a.phase === 'boarding') {
        this.boardT += dt;
        if (!near || p.speed > BOARD_SPEED || p.onFoot) { a.phase = 'pickup'; this.emit({ type: 'boardfail', text: `${a.who} is waiting. Stop next to them` }); }
        else if (this.boardT > BOARD_TIMEOUT) this.board();
        return;
      }
      if (a.phase === 'pickup') {
        if (ready && this.walkIn && a.kind === 'taxi') {
          a.phase = 'boarding';
          this.boardT = 0;
          this.emit({ type: 'boarding', text: `${a.who} is coming` });
        } else if (ready) {
          a.phase = 'dropoff';
          a.time = a.total;
          this.emit({ type: 'picked', text: a.kind === 'taxi' ? `${a.who} is in. Take them to ${a.to.name}` : `Got it. Deliver to ${a.to.name}` });
        }
      } else {
        a.time -= dt;
        if (ready) {
          const frac = Math.max(0, a.time / a.total);
          let pay = Math.round(a.fare * (1 + 0.3 * frac) * Math.max(0.5, 1 - 0.1 * a.hits));
          let stars = Math.max(1, Math.min(5, 5 - (frac < 0.15 ? 1 : 0) - Math.floor(a.hits / 2) - (frac < 0.03 ? 1 : 0)));
          let tip = 0;
          const rd = a.kind === 'taxi' ? this.ride : null;
          if (rd) {
            pay = Math.round(pay * rd.fareFactor);
            stars = Math.max(1, stars - rd.starPenalty);
            if (rd.tip) tip = Math.round(pay * 0.15);
            pay += tip;
          }
          this.work.cash += pay;
          this.work.stars += stars;
          this.work.rated++;
          if (a.kind === 'taxi') this.work.rides++; else this.work.deliveries++;
          this.active = null;
          this.wait = 4 + this.rnd() * 4;
          this.emit({ type: 'paid', text: `+${pay} EGP${tip ? ` (tip ${tip})` : ''}  ${'★'.repeat(stars)}`, amount: pay, stars });
        } else if (a.time <= 0) {
          this.active = null;
          this.wait = 5;
          this.emit({ type: 'late', text: a.kind === 'taxi' ? 'Too late. The passenger left' : 'Too late. The order was cancelled' });
        }
      }
      return;
    }
    if (this.mode === 'off') return;
    if (this.offer) {
      this.offer.ttl -= dt;
      if (this.offer.ttl <= 0) { this.offer = null; this.wait = 4 + this.rnd() * 4; this.emit({ type: 'expired', text: 'Request expired' }); }
      return;
    }
    this.wait -= dt;
    if (this.wait <= 0) {
      this.offer = this.make(this.mode, p);
      const o = this.offer;
      this.emit({ type: 'offer', text: o.kind === 'taxi' ? `Ride request: ${o.fare} EGP` : `Delivery: ${o.fare} EGP` });
    }
  }
}
