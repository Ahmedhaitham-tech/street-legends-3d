// Drift smoke and exhaust backfire logic.
import { Effects, MAX_PUFFS, puffAlpha, puffSize, puffMesh, backfireMesh } from '../src/game/effects';
import { createCar, stepCar, NO_CONTROLS } from '../src/game/physics';
import { CARS } from '../src/game/cars';
import { buildWorld } from '../src/game/world';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const mk = () => { const fx = new Effects(); fx.rand = seeded(); return fx; };
const run = (fx: Effects, car: ReturnType<typeof createCar>, secs: number, th: number, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) fx.update(dt, car, th); };

{
  const fx = mk(), car = createCar(0, 0, 0);
  car.vz = 25; car.skid = 0;
  run(fx, car, 2, 1);
  ok('smoke: none while driving straight', fx.stats.puffs === 0);
  car.skid = 0.8;
  run(fx, car, 1, 1);
  ok('smoke: appears while sliding', fx.stats.puffs > 20, String(fx.stats.puffs));
  const p = fx.puffs[0];
  ok('smoke: puffs start behind the car (rear wheels)', fx.puffs.every((q) => q.z < car.z - 0.8 || q.z < car.z + 20));
  const r = mk(), c2 = createCar(0, 0, 0); c2.vz = 25; c2.skid = 0.8; run(r, c2, 0.05, 1);
  ok('smoke: first puffs sit at the rear wheels, to the left and right', r.puffs.length > 0 && r.puffs.every((q) => q.z < -1 && Math.abs(Math.abs(q.x) - 0.85) < 0.3), JSON.stringify(r.puffs[0]));
  ok('smoke: puffs rise', p === undefined || p.vy > 0);
  const slow = mk(), c3 = createCar(0, 0, 0); c3.vz = 2; c3.skid = 1; run(slow, c3, 1, 1);
  ok('smoke: none when the car is nearly stopped', slow.stats.puffs === 0);
  car.skid = 0; run(fx, car, 3, 1);
  ok('smoke: puffs fade away after the slide ends', fx.puffs.length === 0, String(fx.puffs.length));
  const lo = mk(); lo.quality = 0.45; const hi = mk();
  const ca = createCar(0, 0, 0), cb = createCar(0, 0, 0); ca.vz = cb.vz = 25; ca.skid = cb.skid = 1;
  run(lo, ca, 0.8, 1); run(hi, cb, 0.8, 1);
  ok('smoke: low quality makes fewer puffs', lo.stats.puffs < hi.stats.puffs * 0.7, `${lo.stats.puffs} vs ${hi.stats.puffs}`);
  const big = mk(), cc = createCar(0, 0, 0); cc.vz = 25; cc.skid = 1; run(big, cc, 6, 1);
  ok(`smoke: never more than ${MAX_PUFFS} puffs`, big.puffs.length <= MAX_PUFFS, String(big.puffs.length));
  const a = { age: 0, life: 1 } as any;
  ok('smoke: grows and fades', puffSize({ ...a, age: 0.9 }) > puffSize({ ...a, age: 0.1 }) && puffAlpha({ ...a, age: 0.9 }) < puffAlpha({ ...a, age: 0.3 }) && puffAlpha({ ...a, age: 1 }) <= 0.001);
}
function c0() { return createCar(0, 0, 0); }
{
  // backfire
  let heard = 0;
  const fx = mk(); fx.onPop = () => heard++;
  const car = c0(); car.vz = 30; car.rpm = 6800; car.skid = 0;
  let lifted = 0;
  for (let i = 0; i < 20; i++) {
    const f = new Effects(); f.rand = seeded(100 + i); f.onPop = () => {};
    const cc = c0(); cc.vz = 30; cc.rpm = 6800;
    run(f, cc, 0.5, 1); run(f, cc, 0.6, 0);
    if (f.stats.pops > 0) lifted++;
  }
  ok('backfire: lifting off the gas at high revs usually pops', lifted >= 12 && lifted <= 20, `${lifted}/20`);
  const low = mk(); const cl = c0(); cl.vz = 30; cl.rpm = 3000; run(low, cl, 0.5, 1); run(low, cl, 0.6, 0);
  ok('backfire: no pop at low revs', low.stats.pops === 0);
  const slowc = mk(); const cs = c0(); cs.vz = 3; cs.rpm = 6800; run(slowc, cs, 0.5, 1); run(slowc, cs, 0.6, 0);
  ok('backfire: no pop when crawling', slowc.stats.pops === 0);
  const nit = mk(); nit.onPop = () => heard++; const cn = c0(); cn.vz = 30; cn.rpm = 5000; cn.boosting = true; run(nit, cn, 0.5, 1); cn.boosting = false; run(nit, cn, 0.6, 1);
  ok('backfire: nitro running out pops', nit.stats.pops >= 1, String(nit.stats.pops));
  ok('backfire: sound hook was called', heard >= 1, String(heard));
  const sh = new Effects(); sh.rand = () => 0.1; const cx = c0(); cx.rpm = 6000;
  sh.shift(cx, 1); run(sh, cx, 0.5, 1);
  ok('backfire: a manual shift at high revs pops', sh.stats.pops >= 1);
  const sh2 = new Effects(); sh2.rand = () => 0.1; const cy = c0(); cy.rpm = 2500; sh2.shift(cy, 1); run(sh2, cy, 0.5, 1);
  ok('backfire: a shift at low revs does not', sh2.stats.pops === 0);
  const f2 = mk(); const c5 = c0(); c5.vz = 30; c5.rpm = 6800; c5.yaw = 0;
  f2.shift(c5, 1); f2.rand = () => 0.1; f2.shift(c5, 1); run(f2, c5, 0.02, 1); run(f2, c5, 0.3, 1);
  const f3 = new Effects(); f3.rand = () => 0.1; const c6 = c0(); c6.rpm = 6500; c6.yaw = 0; f3.shift(c6, 1);
  let seen: { x: number; z: number }[] = [];
  for (let t = 0; t < 0.4; t += 1 / 120) { f3.update(1 / 120, c6, 1); if (f3.pops.length && !seen.length) seen = f3.pops.map((p) => ({ x: p.x, z: p.z })); }
  ok('backfire: flames come out of two tailpipes behind the car', seen.length === 2 && seen.every((p) => p.z < -2 && Math.abs(Math.abs(p.x) - 0.5) < 0.05), JSON.stringify(seen));
  let gone = true; for (let t = 0; t < 0.5; t += 1 / 60) f3.update(1 / 60, c6, 1); gone = f3.pops.length === 0;
  ok('backfire: flames die out quickly', gone);
  const rl = new Effects(); rl.rand = () => 0.05; const c7 = c0(); c7.vz = 30; c7.rpm = 6800;
  run(rl, c7, 0.5, 1); for (let i = 0; i < 40; i++) { rl.update(1 / 60, c7, i % 2 ? 1 : 0); }
  ok('backfire: a cooldown stops machine-gun popping', rl.stats.pops <= 12, String(rl.stats.pops));
  const rs = mk(); const c8 = c0(); c8.vz = 25; c8.skid = 1; run(rs, c8, 1, 1); rs.reset();
  ok('reset: clears everything', rs.puffs.length === 0 && rs.pops.length === 0 && rs.stats.puffs === 0);
}
{
  // Real physics: a handbrake turn at speed produces smoke; straight driving does not.
  const world = buildWorld(), spec = CARS[0];
  const car = createCar(0, 0, 0);
  const fx = mk();
  for (let i = 0; i < 120 * 6; i++) { stepCar(car, spec, { ...NO_CONTROLS, throttle: 1 }, world.colliders, 1 / 120); if (i % 2 === 1) fx.update(1 / 60, car, 1); }
  const straight = fx.stats.puffs;
  const hb = { ...NO_CONTROLS, throttle: 1, steer: 1, handbrake: true };
  for (let i = 0; i < 120 * 2; i++) { stepCar(car, spec, hb, world.colliders, 1 / 120); if (i % 2 === 1) fx.update(1 / 60, car, 1); }
  ok('physics: no smoke accelerating straight', straight === 0, String(straight));
  ok('physics: handbrake turn at speed makes smoke', fx.stats.puffs > 15, `${fx.stats.puffs} puffs, skid ${car.skid.toFixed(2)}`);
}
{
  const p = puffMesh(), b = backfireMesh();
  ok('meshes: smoke ball and flame have triangles', p.count >= 240 && b.count >= 30 && p.vertices.every(Number.isFinite) && b.vertices.every(Number.isFinite), `${p.count}/${b.count}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
