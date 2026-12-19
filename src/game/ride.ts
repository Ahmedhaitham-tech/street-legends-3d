// How a passenger reacts to your driving. Pure logic (no DOM or GL) so it can be tested.
// Comfort starts at 100. Hard braking, speeding, sharp corners, drifting and crashes lower it and make the
// passenger complain; calm driving makes them relax and slowly raises it again. Comfort changes the fare and the stars.

export type Mood = 'good' | 'bad' | 'scared';
export interface Say { text: string; mood: Mood; kind: string }
export interface Sample {
  /** Signed forward speed, m/s. */
  speed: number;
  /** Turning rate, rad/s. */
  yawRate: number;
  /** Strongest hit this frame (same scale as the physics' impact). */
  impact: number;
  handbrake: boolean;
}

const LINES: { [kind: string]: string[] } = {
  brake: ['Whoa! Easy on the brakes!', 'Please brake more gently!', 'My coffee! Easy!'],
  launch: ['Not so fast off the line!', 'Easy on the gas, please.'],
  speed: ['Slow down, please!', 'This is too fast!', 'Please, slow down. I have a family!'],
  speed2: ['Stop! Let me out!', 'Are you crazy?! Slow down!'],
  corner: ['Careful in the corners!', 'Whoa, take the turns slower!'],
  crash: ['WATCH OUT!', 'Are you crazy?!', 'What was that?!'],
  bump: ['Ouch!', 'Hey, careful!'],
  drift: ['Stop doing that!', 'Please keep the car straight!'],
  smooth: ['Nice and smooth, thank you.', 'You drive very well.', 'Very comfortable ride, thanks.'],
};

export class Ride {
  comfort = 100;
  /** Seconds of driving without any complaint. */
  calm = 0;
  /** Smoothed acceleration (m/s²), forward positive, and sideways (m/s²). Used for the passenger's lean. */
  accel = 0;
  lat = 0;
  /** Seconds of too-fast driving in a row. */
  fast = 0;
  /** Counts of each complaint, for tests and the end-of-ride summary. */
  counts: { [kind: string]: number } = {};
  private last = 0;
  private cool: { [kind: string]: number } = {};
  private sayCool = 0;
  private n = 0;

  reset() {
    this.comfort = 100; this.calm = 0; this.accel = 0; this.lat = 0; this.fast = 0;
    this.counts = {}; this.cool = {}; this.sayCool = 0; this.last = 0; this.n = 0;
  }

  /** Stars lost or kept because of comfort, and the share of the fare that is paid. */
  get fareFactor() { return 0.55 + 0.45 * (this.comfort / 100); }
  get starPenalty() { return this.comfort < 35 ? 2 : this.comfort < 60 ? 1 : 0; }
  get tip() { return this.comfort >= 92 && this.counts.crash === undefined; }

  private hurt(kind: string, amount: number, cool: number): Say | null {
    if ((this.cool[kind] ?? 0) > 0) return null;
    this.cool[kind] = cool;
    this.comfort = Math.max(0, this.comfort - amount);
    this.calm = 0;
    this.counts[kind] = (this.counts[kind] ?? 0) + 1;
    return this.say(kind, kind === 'crash' || kind === 'speed2' ? 'scared' : 'bad', true);
  }

  private say(kind: string, mood: Mood, force = false): Say | null {
    if (this.sayCool > 0 && !force) return null;
    const lines = LINES[kind];
    this.sayCool = 2.5;
    return { text: lines[this.n++ % lines.length], mood, kind };
  }

  update(dt: number, s: Sample): Say | null {
    for (const k in this.cool) this.cool[k] -= dt;
    this.sayCool -= dt;
    const a = (s.speed - this.last) / Math.max(dt, 1e-4);
    this.last = s.speed;
    const k = Math.min(1, dt * 6);
    this.accel += (Math.max(-30, Math.min(30, a)) - this.accel) * k;
    const lat = s.yawRate * s.speed;
    this.lat += (lat - this.lat) * k;
    const kmh = Math.abs(s.speed) * 3.6;
    let out: Say | null = null;
    const pick = (v: Say | null) => { if (v && !out) out = v; };

    if (s.impact > 6) pick(this.hurt('crash', 15, 1.5));
    else if (s.impact > 2.2) pick(this.hurt('bump', 2, 2));
    if (this.accel < -7.5 && Math.abs(s.speed) > 6) pick(this.hurt('brake', 6, 4));
    if (this.accel > 12 && kmh < 60) pick(this.hurt('launch', 3, 6));
    if (Math.abs(this.lat) > 7.5 && kmh > 35) pick(this.hurt('corner', 5, 4));
    if (s.handbrake && kmh > 30) pick(this.hurt('drift', 6, 4));
    this.fast = kmh > 130 ? this.fast + dt : 0;
    if (this.fast > 2.5) { pick(this.hurt(kmh > 180 ? 'speed2' : 'speed', kmh > 180 ? 12 : 9, 5)); }

    if (!out) {
      const bad = kmh > 130 || Math.abs(this.accel) > 7 || Math.abs(this.lat) > 6.5;
      if (kmh > 5 && !bad) this.calm += dt; else if (bad) this.calm = Math.max(0, this.calm - dt);
      // A calm driver slowly wins the passenger's trust back.
      if (this.calm > 3) this.comfort = Math.min(100, this.comfort + dt * 1.5);
      if (this.calm > 22 && (this.cool.smooth ?? 0) <= 0 && this.comfort > 70) {
        this.cool.smooth = 40; this.calm = 8;
        this.counts.smooth = (this.counts.smooth ?? 0) + 1;
        out = this.say('smooth', 'good');
      }
    }
    return out;
  }
}
