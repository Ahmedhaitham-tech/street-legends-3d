// Phone and tablet features that a PC does not have: tilt steering, vibration, fullscreen and keeping the screen awake.
import { clamp } from '../engine/math';

const DEAD_DEG = 3;
const FULL_DEG = 38;

/** Steer by turning the phone like a steering wheel. Uses the gravity direction from the motion sensor. */
export class Tilt {
  /** Smoothed gravity direction in the screen plane (unit vector). */
  private sx = 0;
  private sy = 1;
  private neutral = 0;
  private have = false;
  private listening = false;
  /** True once the browser has delivered any motion reading at all (even from a phone lying flat). */
  private sensor = false;
  private waiter: (() => void) | null = null;
  /** True once real sensor data has arrived. */
  get active() { return this.have; }
  sens = 1;

  private onMotion = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (g && g.x != null && g.y != null) {
      this.sensor = true;
      this.waiter?.();
      this.feed(g.x, g.y);
    }
  };

  static supported() {
    return typeof window !== 'undefined' && typeof DeviceMotionEvent !== 'undefined';
  }

  /** Ask for permission (iOS needs a tap) and start listening. */
  async enable(): Promise<'ok' | 'denied' | 'unsupported'> {
    if (!Tilt.supported()) return 'unsupported';
    // iPhones ask the player; most other browsers have no such call. Only an explicit "denied" counts as a refusal.
    const req = (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    if (typeof req === 'function') {
      try {
        if ((await req.call(DeviceMotionEvent)) === 'denied') return 'denied';
      } catch {
        return 'denied';
      }
    }
    if (!this.listening) {
      window.addEventListener('devicemotion', this.onMotion);
      this.listening = true;
    }
    if (this.sensor) return 'ok';
    // Wait a moment for a first reading: a device without a motion sensor never sends one.
    await new Promise<void>((done) => {
      const t = setTimeout(done, 1200);
      this.waiter = () => { clearTimeout(t); done(); };
    });
    this.waiter = null;
    return this.sensor ? 'ok' : 'unsupported';
  }

  disable() {
    if (this.listening) window.removeEventListener('devicemotion', this.onMotion);
    this.listening = false;
    this.have = false;
    this.sensor = false;
  }

  /** One sensor reading (gravity x and y in the device frame, m/s²). Ignored when the phone lies flat. */
  feed(gx: number, gy: number) {
    const m = Math.hypot(gx, gy);
    if (m < 3) return;
    const ux = gx / m, uy = gy / m;
    if (!this.have) {
      this.sx = ux; this.sy = uy;
      this.neutral = Math.atan2(uy, ux);
      this.have = true;
      return;
    }
    // Low-pass on the direction so the wheel is smooth but still quick.
    const k = 0.35;
    this.sx += (ux - this.sx) * k;
    this.sy += (uy - this.sy) * k;
  }

  /** Remember the current hold of the phone as "straight ahead". */
  calibrate() {
    if (this.have) this.neutral = Math.atan2(this.sy, this.sx);
  }

  /** How far the phone is turned from straight, in degrees. Clockwise is positive. */
  get angle() {
    if (!this.have) return 0;
    let d = Math.atan2(this.sy, this.sx) - this.neutral;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return (d * 180) / Math.PI;
  }

  /** Steering for the car: +1 full left, -1 full right (same as the keyboard). */
  value(): number {
    const a = this.angle, mag = Math.abs(a);
    const full = FULL_DEG / clamp(this.sens, 0.4, 2);
    if (mag <= DEAD_DEG) return 0;
    const v = clamp((mag - DEAD_DEG) / (full - DEAD_DEG), 0, 1);
    return a > 0 ? -v : v;
  }
}

/** Vibration feedback (Android Chrome and most Android browsers; iPhone Safari has no vibration API). */
export class Haptics {
  enabled = true;
  static supported() { return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'; }
  buzz(pattern: number | number[]) {
    if (!this.enabled || !Haptics.supported()) return;
    try { navigator.vibrate(pattern); } catch { /* some browsers block it until a tap */ }
  }
  /** Map a game sound to a vibration. */
  sfx(name: string, strength = 1) {
    switch (name) {
      case 'crash': this.buzz(Math.round(25 + clamp(strength, 0, 1) * 70)); break;
      case 'thud': this.buzz(35); break;
      case 'horn': this.buzz(45); break;
      case 'beep': this.buzz(12); break;
      case 'go': this.buzz(60); break;
      case 'checkpoint': this.buzz([30, 30, 30]); break;
      case 'win': this.buzz([50, 40, 50, 40, 140]); break;
      case 'lose': this.buzz(200); break;
    }
  }
}

export function fullscreenSupported() {
  return typeof document !== 'undefined' && !!document.fullscreenEnabled;
}
export function isFullscreen() {
  return typeof document !== 'undefined' && !!document.fullscreenElement;
}
/** Go fullscreen and lock to landscape. Must be called from a tap. Fails quietly where unsupported (iPhone Safari). */
export async function enterFullscreen() {
  try {
    if (fullscreenSupported() && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch { /* refused */ }
  try {
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch { /* not allowed outside fullscreen or unsupported */ }
}
export async function exitFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    (screen.orientation as unknown as { unlock?: () => void }).unlock?.();
  } catch { /* ignore */ }
}

/** Keeps the screen on while driving. */
export class WakeLock {
  private lock: { release: () => Promise<void> } | null = null;
  private wanted = false;
  private onVisible = () => { if (this.wanted && !document.hidden) void this.request(); };
  constructor() { document.addEventListener('visibilitychange', this.onVisible); }
  private async request() {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl && !this.lock) this.lock = await wl.request('screen');
    } catch { this.lock = null; }
  }
  acquire() { this.wanted = true; void this.request(); }
  release() {
    this.wanted = false;
    const l = this.lock;
    this.lock = null;
    void l?.release().catch(() => {});
  }
  dispose() { this.release(); document.removeEventListener('visibilitychange', this.onVisible); }
}
