// Tilt steering, settings validation and input merging.
import { Tilt, Haptics } from '../src/game/device';
import { Input } from '../src/game/input';
import { parseSave, defaultSave } from '../src/game/storage';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const G = 9.81;
/** Gravity seen by the phone when it is turned `deg` clockwise (as the player looks at the screen) from straight. sign=-1 mimics iPhone (inverted axes). */
const grav = (deg: number, base = 90, sign = 1): [number, number] => {
  const a = ((base + deg) * Math.PI) / 180;
  return [sign * G * Math.cos(a), sign * G * Math.sin(a)];
};
const settle = (t: Tilt, g: [number, number]) => { for (let i = 0; i < 40; i++) t.feed(g[0], g[1]); };

for (const [name, sign, base] of [['Android portrait', 1, 90], ['Android landscape', 1, 0], ['iPhone landscape (inverted axes)', -1, 180], ['landscape other way', 1, 180]] as const) {
  const t = new Tilt();
  settle(t, grav(0, base, sign));
  t.calibrate();
  ok(`${name}: straight means no steering`, t.value() === 0 && Math.abs(t.angle) < 0.5, `v=${t.value()}`);
  settle(t, grav(25, base, sign));
  ok(`${name}: turning clockwise steers right (negative)`, t.value() < -0.4 && t.angle > 20, `v=${t.value().toFixed(2)} angle=${t.angle.toFixed(1)}`);
  settle(t, grav(-25, base, sign));
  ok(`${name}: turning anticlockwise steers left (positive)`, t.value() > 0.4 && t.angle < -20, `v=${t.value().toFixed(2)}`);
  settle(t, grav(70, base, sign));
  ok(`${name}: full lock is capped at 1`, t.value() === -1);
}

{
  const t = new Tilt();
  settle(t, grav(0));
  t.calibrate();
  settle(t, grav(2));
  ok('dead zone: a 2° wobble does not steer', t.value() === 0);
  settle(t, grav(0));
  settle(t, grav(20));
  const normal = t.value();
  t.sens = 1.8;
  const sensitive = t.value();
  t.sens = 0.5;
  const calm = t.value();
  ok('sensitivity: higher is quicker, lower is calmer', sensitive < normal && normal < calm && calm <= 0, `${sensitive.toFixed(2)} ${normal.toFixed(2)} ${calm.toFixed(2)}`);
  t.calibrate();
  ok('recalibrating makes the current hold "straight"', t.value() === 0);
}

{
  const t = new Tilt();
  settle(t, grav(0));
  t.calibrate();
  t.feed(0.1, 0.2); t.feed(0.3, -0.2);
  ok('phone lying flat (tiny gravity in the screen plane) is ignored', t.value() === 0 && Math.abs(t.angle) < 0.5);
  const u = new Tilt();
  ok('before any sensor data nothing is active', !u.active && u.value() === 0);
  const wrap = new Tilt();
  settle(wrap, grav(0, 170));
  wrap.calibrate();
  settle(wrap, grav(30, 170));
  ok('angle wraps correctly across ±180°', wrap.angle > 25 && wrap.angle < 35, `angle=${wrap.angle.toFixed(1)}`);
}

// Input: tilt is used only when enabled and active; keys and buttons win.
{
  const inp = new Input(), t = new Tilt();
  inp.tilt = t;
  settle(t, grav(0)); t.calibrate(); settle(t, grav(30));
  inp.useTilt = false;
  ok('input: tilt ignored while Buttons steering is selected', inp.read().steer === 0);
  inp.useTilt = true;
  ok('input: tilt steers when selected', inp.read().steer < -0.5, String(inp.read().steer));
  inp.setTouch('left', true);
  ok('input: a pressed button overrides tilt', inp.read().steer === 1);
  inp.setTouch('left', false);
  inp.tilt = new Tilt();
  ok('input: no sensor data means no steering (not stuck)', inp.read().steer === 0);
  inp.setTouch('throttle', true);
  ok('input: pedals still work in tilt mode', inp.read().throttle === 1);
}

// Settings: defaults and validation of stored values.
{
  const d = defaultSave(true).settings;
  ok('defaults: wheel steering on phones, vibration on, medium, right hand, fullscreen on', d.steering === 'wheel' && d.haptics && d.controlSize === 'medium' && !d.leftHand && d.fullscreen && d.tiltSens === 1);
  const bad = parseSave(JSON.stringify({ settings: { steering: 'bogus', tiltSens: 99, haptics: 'yes', controlSize: 'huge', leftHand: 1, fullscreen: null } })).settings;
  ok('settings: invalid stored values fall back to defaults', bad.steering === 'buttons' && bad.tiltSens === 1.8 && bad.haptics === true && bad.controlSize === 'medium' && bad.leftHand === false && bad.fullscreen === true, JSON.stringify(bad));
  const good = parseSave(JSON.stringify({ settings: { steering: 'tilt', tiltSens: 0.2, haptics: false, controlSize: 'large', leftHand: true, fullscreen: false } })).settings;
  ok('settings: valid stored values are kept (sensitivity clamped)', good.steering === 'tilt' && good.tiltSens === 0.5 && !good.haptics && good.controlSize === 'large' && good.leftHand && !good.fullscreen);
  const old = parseSave(JSON.stringify({ settings: { volume: 0.3 } })).settings;
  ok('settings: saves from older versions still load', old.volume === 0.3 && old.steering === 'buttons');
}

// Haptics map sounds to vibration and respect the switch.
{
  const calls: (number | number[])[] = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { vibrate: (p: number | number[]) => { calls.push(p); return true; } } });
  const h = new Haptics();
  h.sfx('crash', 1); h.sfx('thud'); h.sfx('win'); h.sfx('click');
  ok('haptics: crash, thud and win vibrate; click does not', calls.length === 3 && calls[0] === 95 && calls[1] === 35 && Array.isArray(calls[2]), JSON.stringify(calls));
  h.sfx('crash', 0);
  ok('haptics: gentle bumps are shorter than hard crashes', (calls[3] as number) < (calls[0] as number));
  h.enabled = false;
  const n = calls.length;
  h.sfx('crash', 1); h.buzz(50);
  ok('haptics: nothing when turned off', calls.length === n);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
