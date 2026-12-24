// Every sound is synthesised with Web Audio, so there are no audio files to break.
import { CarState } from './physics';

export type Sfx = 'click' | 'hover' | 'beep' | 'go' | 'checkpoint' | 'win' | 'lose' | 'crash' | 'save' | 'horn' | 'thud' | 'pop' | 'cash';

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  cabin: BiquadFilterNode;
  drive: GainNode;
  engineGain: GainNode;
  engineFilter: BiquadFilterNode;
  oscs: [OscillatorNode, number][];
  intake: AudioParam;
  intakeFilter: BiquadFilterNode;
  wind: AudioParam;
  skid: AudioParam;
  nitro: AudioParam;
  noise: AudioBuffer;
}

export class GameAudio {
  private g: Graph | null = null;
  private volume = 0.7;
  private engine = 0.7;
  private muted = false;
  private interior = false;
  private wasBoosting = false;
  private siren: { osc: OscillatorNode; gain: GainNode } | null = null;
  /** Count of effects played, handy for diagnostics. */
  played: { [k: string]: number } = {};

  /** Must be called from a user gesture (browser autoplay rules). */
  unlock = () => {
    if (!this.g) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.g = this.build(new AC());
      } catch {
        return;
      }
      this.apply();
    }
    if (this.g.ctx.state === 'suspended') void this.g.ctx.resume().catch(() => {});
  };

  private build(ctx: AudioContext): Graph {
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    // Inside the car the highs are muffled.
    const cabin = ctx.createBiquadFilter();
    cabin.type = 'lowpass';
    cabin.frequency.value = this.interior ? 2400 : 20000;
    cabin.connect(comp);
    const master = ctx.createGain();
    master.connect(cabin);
    const drive = ctx.createGain();
    drive.gain.value = 0;
    drive.connect(master);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number, out: AudioNode) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(out);
      src.start();
      return { gain, filter };
    };

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.Q.value = 4;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineFilter.connect(engineGain).connect(drive);
    const oscs: [OscillatorNode, number][] = ([['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 1.505, 0.22]] as const).map(([type, mult, level]) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(engineFilter);
      o.start();
      return [o, mult];
    });
    const intake = loop('bandpass', 600, 1.4, drive);
    const wind = loop('lowpass', 500, 0.5, drive);
    const skid = loop('bandpass', 1900, 7, drive);
    const nitro = loop('highpass', 2200, 0.7, drive);
    return { ctx, master, cabin, drive, engineGain, engineFilter, oscs, intake: intake.gain.gain, intakeFilter: intake.filter, wind: wind.gain.gain, skid: skid.gain.gain, nitro: nitro.gain.gain, noise };
  }

  settings(volume: number, engine: number, muted: boolean) {
    this.volume = volume;
    this.engine = engine;
    this.muted = muted;
    this.apply();
  }
  /** Muffle the sound while the camera is inside the car. */
  setInterior(on: boolean) {
    if (on === this.interior) return;
    this.interior = on;
    if (this.g) this.g.cabin.frequency.setTargetAtTime(on ? 2400 : 20000, this.g.ctx.currentTime, 0.08);
  }
  private apply() {
    if (this.g) this.g.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.g.ctx.currentTime, 0.02);
  }

  /** Continuous driving sounds. Pass null to silence them (menus and pause). */
  /** Police siren, 0 = silent, 1 = right next to you. */
  setSiren(level: number) {
    const g = this.g;
    if (!g || (level <= 0.001 && !this.siren)) return;
    if (!this.siren) {
      const osc = g.ctx.createOscillator();
      osc.type = 'sawtooth';
      const lp = g.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1700;
      const gain = g.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(g.master);
      osc.start();
      this.siren = { osc, gain };
    }
    const t = g.ctx.currentTime;
    this.siren.osc.frequency.setTargetAtTime(820 + 330 * Math.sign(Math.sin(t * 3.1)) * 0.5 + 330 * Math.sin(t * 3.1) * 0.5, t, 0.04);
    this.siren.gain.gain.setTargetAtTime(this.muted ? 0 : Math.max(0, level) * 0.05, t, 0.15);
    this.played.siren = (this.played.siren ?? 0) + (level > 0.01 ? 1 : 0);
  }

  update(car: CarState | null, throttle: number) {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const set = (p: AudioParam, v: number, k = 0.05) => p.setTargetAtTime(v, t, k);
    set(g.drive.gain, car ? 1 : 0, 0.04);
    if (!car) {
      this.wasBoosting = false;
      return;
    }
    const speed = Math.abs(car.forward);
    const base = 28 + (car.rpm / 8000) * 150;
    for (const [o, mult] of g.oscs) set(o.frequency, base * mult, 0.03);
    set(g.engineFilter.frequency, 260 + car.rpm * 0.22 + throttle * 900);
    set(g.engineGain.gain, this.engine * (0.1 + throttle * 0.12 + (car.rpm / 8000) * 0.07));
    set(g.intake, this.engine * throttle * (0.03 + (car.rpm / 8000) * 0.12));
    set(g.intakeFilter.frequency, 300 + car.rpm * 0.3);
    set(g.wind, Math.min(0.3, speed / 220));
    const squeal = car.braking && speed > 8 ? 0.1 : 0;
    set(g.skid, speed > 5 ? Math.max(car.skid * 0.16, squeal) : 0, 0.04);
    set(g.nitro, car.boosting ? 0.17 : 0, 0.05);
    if (car.boosting && !this.wasBoosting) this.sweep();
    this.wasBoosting = car.boosting;
  }

  /** A held note with a flat middle (a horn), unlike tone() which fades away straight after the attack. */
  private held(freq: number, dur: number, vol: number, type: OscillatorType = 'sawtooth', attack = 0.01, release = 0.09) {
    const g = this.g!;
    const t = g.ctx.currentTime;
    const o = g.ctx.createOscillator(), a = g.ctx.createGain();
    // A low-pass filter takes the harsh buzz off the top so the horn sounds round, not scratchy.
    const lp = g.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1900, t);
    lp.Q.value = 0.5;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(vol, t + attack);
    a.gain.setValueAtTime(vol, t + dur - release);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(a).connect(g.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private horn: { start: number; env: GainNode; oscs: OscillatorNode[]; timer: number } | null = null;

  /** Start the horn. It sounds for as long as it is held (at least 0.2 s) and fades out in hornOff(). */
  hornOn() {
    const g = this.g;
    if (!g || this.horn) return;
    const ctx = g.ctx, t = ctx.currentTime;
    const env = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1900; lp.Q.value = 0.5;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.025);
    env.connect(lp).connect(g.master);
    // Matched to the reference recording: 392 Hz + 494 Hz (a major third), rich harmonics, a hair of chorus.
    const oscs: OscillatorNode[] = [];
    for (const [f, vol, type] of [[392, 0.2, 'sawtooth'], [494, 0.11, 'sawtooth'], [392.8, 0.07, 'triangle'], [784, 0.03, 'triangle']] as [number, number, OscillatorType][]) {
      const o = ctx.createOscillator(), v = ctx.createGain();
      o.type = type; o.frequency.value = f; v.gain.value = vol;
      o.connect(v).connect(env); o.start(t); oscs.push(o);
    }
    // Safety: never get stuck on if a key-up is lost.
    this.horn = { start: t, env, oscs, timer: window.setTimeout(() => this.hornOff(), 6000) };
  }

  hornOff() {
    const h = this.horn, g = this.g;
    if (!h || !g) return;
    this.horn = null;
    clearTimeout(h.timer);
    const t = Math.max(g.ctx.currentTime, h.start + 0.2);
    h.env.gain.setValueAtTime(1, t);
    h.env.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    for (const o of h.oscs) o.stop(t + 0.1);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'triangle', delay = 0, endFreq?: number) {
    const g = this.g!;
    const t = g.ctx.currentTime + delay;
    const o = g.ctx.createOscillator(), a = g.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a).connect(g.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(from: number, to: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass') {
    const g = this.g!;
    const t = g.ctx.currentTime;
    const src = g.ctx.createBufferSource(), f = g.ctx.createBiquadFilter(), a = g.ctx.createGain();
    src.buffer = g.noise;
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(vol, t);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(a).connect(g.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  private sweep() {
    this.played.nitro = (this.played.nitro ?? 0) + 1;
    this.burst(400, 5200, 0.55, 0.35, 'bandpass');
    this.tone(90, 0.5, 0.18, 'sawtooth', 0, 340);
  }

  /** Lets other systems (vibration) react to sounds. */
  hook: ((name: Sfx, strength: number) => void) | null = null;

  play(name: Sfx, strength = 1) {
    this.played[name] = (this.played[name] ?? 0) + 1;
    this.hook?.(name, strength);
    if (!this.g) return;
    switch (name) {
      case 'click': this.tone(520, 0.09, 0.22, 'square', 0, 880); break;
      case 'hover': this.tone(380, 0.04, 0.05); break;
      case 'save': this.tone(660, 0.1, 0.2); this.tone(990, 0.18, 0.2, 'triangle', 0.09); break;
      case 'beep': this.tone(440, 0.18, 0.28, 'square'); break;
      case 'go': this.tone(880, 0.45, 0.3, 'square'); break;
      case 'checkpoint': this.tone(740, 0.12, 0.3); this.tone(1110, 0.22, 0.3, 'triangle', 0.08); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 0.28, 'triangle', i * 0.12)); break;
      case 'lose': [392, 311, 233].forEach((f, i) => this.tone(f, 0.4, 0.25, 'sawtooth', i * 0.18)); break;
      case 'horn': this.hornOn(); break;
      case 'cash':
        this.tone(880, 0.12, 0.16, 'triangle');
        this.tone(1320, 0.22, 0.16, 'triangle', 0.1);
        break;
      case 'pop':
        this.burst(3200, 260, 0.08, 0.28 + Math.min(1, strength) * 0.1);
        this.tone(95, 0.1, 0.2, 'sine', 0, 55);
        break;
      case 'thud':
        this.burst(900, 140, 0.1, 0.3);
        this.tone(130, 0.18, 0.28, 'sine', 0, 48);
        break;
      case 'crash': {
        const s = Math.min(1, strength / 22);
        this.burst(2600, 120, 0.2 + s * 0.35, 0.25 + s * 0.6);
        this.tone(110, 0.25, 0.2 + s * 0.4, 'sine', 0, 38);
      }
    }
  }

  suspend() {
    if (this.g) void this.g.ctx.suspend().catch(() => {});
  }
  dispose() {
    if (this.g) void this.g.ctx.close().catch(() => {});
    this.g = null;
  }
}
