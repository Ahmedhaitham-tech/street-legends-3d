// Get out of the car, walk, get back in, in the real game: node tests/onfoot-browser.cjs <screenshot-dir>
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const seed = JSON.stringify({ settings: { quality: 'low', traffic: 'off', people: 'few', steering: 'buttons' } });
  const ctx = await b.newContext({ viewport: { width: 1000, height: 560 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
  await p.click('#play'); await p.waitForTimeout(1500);
  const g = (f, a) => p.evaluate(f, a);
  const foot = () => g(() => { const G = window.__game; return G.onFoot ? { x: G.onFoot.x, z: G.onFoot.z, yaw: G.onFoot.yaw } : null; });
  const toast = () => g(() => window.__game.hud.message + '|' + window.__game.hud.messageT);
  const hold = async (code, ms) => { await p.keyboard.down(code); await p.waitForTimeout(ms); await p.keyboard.up(code); };
  const wait = async (fn, arg, t = 20000) => p.waitForFunction(fn, arg, { timeout: t });

  // Moving car: refused.
  await g(() => { const c = window.__game.car; c.vx = Math.sin(c.yaw) * 20; c.vz = Math.cos(c.yaw) * 20; });
  await p.keyboard.press('f'); await p.waitForTimeout(200);
  ok('moving car: F does not let you out', (await foot()) === null && /Stop the car/.test(await toast()), await toast());
  await g(() => { const c = window.__game.car; c.vx = 0; c.vz = 0; });
  await wait(() => Math.hypot(window.__game.car.vx, window.__game.car.vz) < 1);
  // Out.
  await p.keyboard.press('f'); await wait(() => window.__game.onFoot !== null);
  ok('F: you get out of the car', (await foot()) !== null);
  ok('HUD: shows ON FOOT and hides the speedometer', await (async () => { await p.waitForTimeout(300); return (await g(() => window.__game.hud.objective)) === 'ON FOOT' && (await g(() => getComputedStyle(document.querySelector('.speedo')).display)) === 'none'; })());
  const f0 = await foot();
  const car0 = await g(() => ({ x: window.__game.car.x, z: window.__game.car.z }));
  await p.screenshot({ path: `${out}/foot-out.png` });
  // Walk away and see the car stays.
  await p.keyboard.down('w'); await p.keyboard.down('a'); await p.waitForTimeout(700); await p.keyboard.up('a');
  await p.waitForTimeout(2500); await p.keyboard.up('w');
  const f1 = await foot();
  ok('W: you walk away from the car', Math.hypot(f1.x - f0.x, f1.z - f0.z) > 2, `${Math.hypot(f1.x - f0.x, f1.z - f0.z).toFixed(1)} m`);
  ok('A: you turned while walking', Math.abs(f1.yaw - f0.yaw) > 0.3);
  const car1 = await g(() => ({ x: window.__game.car.x, z: window.__game.car.z, kmh: window.__game.hud.kmh }));
  ok('the car stays where you left it', Math.hypot(car1.x - car0.x, car1.z - car0.z) < 0.5);
  await p.screenshot({ path: `${out}/foot-walking.png` });
  // Too far.
  await g(() => { const G = window.__game; G.onFoot.x = G.car.x + 12; G.onFoot.z = G.car.z + 12; });
  await p.keyboard.press('f'); await p.waitForTimeout(250);
  ok('too far: F does not get you in', (await foot()) !== null && /Too far/.test(await toast()), await toast());
  ok('C does not change the camera on foot', await (async () => { const m0 = await g(() => window.__game.cam.mode); await p.keyboard.press('c'); return m0 === (await g(() => window.__game.cam.mode)); })());
  // R brings you back beside the car, then F gets you in.
  await p.keyboard.press('r'); await p.waitForTimeout(200);
  ok('R: puts you back beside your car', await g(() => { const G = window.__game; return G.onFoot && Math.hypot(G.onFoot.x - G.car.x, G.onFoot.z - G.car.z) < 2.5; }));
  await p.keyboard.press('f'); await wait(() => window.__game.onFoot === null);
  ok('F next to the car: you get back in', (await foot()) === null);
  await p.waitForTimeout(400);
  ok('HUD: speedometer is back', (await g(() => getComputedStyle(document.querySelector('.speedo')).display)) !== 'none' && (await g(() => window.__game.hud.objective)) === 'FREE DRIVE');
  // Driving still works.
  const z0 = await g(() => window.__game.car.z + window.__game.car.x);
  await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w');
  ok('after getting in, the car drives again', (await g(() => Math.hypot(window.__game.car.vx, window.__game.car.vz))) > 3);
  // Missions: not allowed.
  await p.close();

  // Touch button
  const tctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const t = await tctx.newPage();
  t.on('pageerror', (e) => errs.push(e.message));
  await t.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await t.goto(FILE); await t.waitForSelector('#play'); await t.waitForFunction(() => !!window.__game);
  await t.tap('#play'); await t.waitForSelector('.touch'); await t.waitForTimeout(1500);
  ok('touch: an OUT button is shown in Free Drive', !!(await t.$('.usebtn')) && /OUT/.test(await t.textContent('.usebtn')));
  await t.evaluate(() => { const c = window.__game.car; c.vx = 0; c.vz = 0; });
  await t.waitForFunction(() => Math.hypot(window.__game.car.vx, window.__game.car.vz) < 1);
  await t.tap('.usebtn'); await t.waitForFunction(() => window.__game.onFoot !== null, null, { timeout: 15000 });
  await t.waitForFunction(() => /IN/.test(document.querySelector('.usebtn').textContent), null, { timeout: 5000 });
  ok('touch: tapping OUT gets you out and the button says IN', true);
  ok('touch: the handbrake button is hidden on foot', (await t.evaluate(() => getComputedStyle(document.querySelector('.hbbtn')).display)) === 'none');
  const before = await t.evaluate(() => ({ x: window.__game.onFoot.x, z: window.__game.onFoot.z }));
  await t.evaluate(() => window.__game.input.setTouch('throttle', true)); await t.waitForTimeout(2000); await t.evaluate(() => window.__game.input.setTouch('throttle', false));
  const after = await t.evaluate(() => ({ x: window.__game.onFoot.x, z: window.__game.onFoot.z }));
  ok('touch: the GAS button walks you forward', Math.hypot(after.x - before.x, after.z - before.z) > 1);
  await t.screenshot({ path: `${out}/foot-touch.png` });
  await t.evaluate(() => window.__game.input.onCommand('reset'));
  await t.tap('.usebtn'); await t.waitForFunction(() => window.__game.onFoot === null, null, { timeout: 15000 });
  ok('touch: tapping IN gets you back in the car', true);
  // Speed challenge: no exit.
  await t.evaluate(() => window.__game.start('speed-130'));
  await t.waitForTimeout(500);
  const missionBtn = await t.evaluate(() => !!document.querySelector('.usebtn'));
  ok('touch: no OUT button during a mission', !missionBtn);
  await t.evaluate(() => { window.__game.countdown = 0; window.__game.input.onCommand('use'); });
  await t.waitForTimeout(300);
  ok('missions: F does nothing during a speed challenge or race', await t.evaluate(() => window.__game.onFoot === null && /only get out in Free Drive/.test(window.__game.hud.message)));
  ok('no page errors', errs.length === 0, errs.slice(0, 2).join('|'));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e.message); process.exit(2); });
