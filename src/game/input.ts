import { Controls } from './physics';
import type { Tilt } from './device';

export type Action = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'nitro';
export type Command = 'camera' | 'pause' | 'reset' | 'zoomIn' | 'zoomOut' | 'gearUp' | 'gearDown' | 'horn' | 'use' | 'mirrors' | 'phone' | 'map' | 'accept' | 'decline' | 'time' | 'lights' | 'hornUp';

const HELD: { [code: string]: Action } = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake', ShiftLeft: 'nitro', ShiftRight: 'nitro',
};
const PRESSED: { [code: string]: Command } = {
  KeyC: 'camera', KeyH: 'horn', KeyF: 'use', Escape: 'pause', KeyP: 'phone', Tab: 'map', KeyM: 'mirrors', KeyT: 'time', KeyL: 'lights', KeyY: 'accept', KeyX: 'decline', KeyR: 'reset',
  Equal: 'zoomIn', NumpadAdd: 'zoomIn', Minus: 'zoomOut', NumpadSubtract: 'zoomOut',
};

/** Merges keyboard and touch state into one set of driving controls. */
export class Input {
  private keys = new Set<string>();
  private touch = new Set<Action>();
  /** True while driving, so keys are captured instead of scrolling or clicking. */
  capture = false;
  /** Manual gearbox: Shift+O / Shift+L change gear and nitro moves to N. */
  manual = false;
  /** Tilt steering (phones). Keys and buttons still win when pressed. */
  tilt: Tilt | null = null;
  useTilt = false;
  /** On-screen steering wheel, -1 (right) to +1 (left); 0 when untouched. */
  wheel = 0;
  onCommand: (c: Command) => void = () => {};

  private down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const gear = this.manual && e.shiftKey ? (e.code === 'KeyO' ? 'gearUp' : e.code === 'KeyL' ? 'gearDown' : undefined) : undefined;
    const cmd = gear ?? PRESSED[e.code];
    if (cmd) {
      if (!e.repeat) this.onCommand(cmd);
      e.preventDefault();
    }
    if (HELD[e.code] || e.code === 'KeyN') {
      this.keys.add(e.code);
      if (this.capture) e.preventDefault();
    }
  };
  private up = (e: KeyboardEvent) => {
    if (e.code === 'KeyH') this.onCommand('hornUp');
    this.keys.delete(e.code);
    if (this.capture && HELD[e.code]) e.preventDefault();
  };
  clear = () => {
    this.onCommand('hornUp');
    this.keys.clear();
    this.touch.clear();
  };

  attach() {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.clear);
  }
  detach() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.clear);
  }

  setTouch(a: Action, on: boolean) {
    if (on) this.touch.add(a);
    else this.touch.delete(a);
  }

  read(): Controls {
    const action = (k: string) => {
      if (this.manual && k.startsWith('Shift')) return undefined;
      if (this.manual && k === 'KeyN') return 'nitro';
      return HELD[k];
    };
    const on = (a: Action) => this.touch.has(a) || Array.from(this.keys).some((k) => action(k) === a);
    const pressed = (on('left') ? 1 : 0) - (on('right') ? 1 : 0);
    return {
      throttle: on('throttle') ? 1 : 0,
      brake: on('brake') ? 1 : 0,
      steer: pressed !== 0 ? pressed : this.wheel !== 0 ? this.wheel : !this.useTilt || !this.tilt?.active ? 0 : this.tilt.value(),
      handbrake: on('handbrake'),
      nitro: on('nitro'),
    };
  }
}
