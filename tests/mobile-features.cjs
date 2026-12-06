// Phone features in a touch-emulated browser: node tests/mobile-features.cjs <screenshot-dir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2] || '.';
const FILE = path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(fs.readFileSync(FILE)); });
const G = 9.81;
const grav = (deg, base = 0) => { const a = ((base + deg) * Math.PI) / 180; return { x: G * Math.cos(a), y: G * Math.sin(a), z: 0 }; };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [];
  const open = async (settings = {}, view = { width: 844, height: 390 }) => {
    const ctx = await b.newContext({ viewport: view, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript((s) => {
      window.__vib = []; window.__fs = 0; window.__lock = []; window.__wl = { req: 0, rel: 0 };
      navigator.vibrate = (x) => { window.__vib.push(x); return true; };
      Object.defineProperty(document, 'fullscreenEnabled', { value: true });
      Element.prototype.requestFullscreen = function () { window.__fs++; return Promise.resolve(); };
      screen.orientation.lock = (o) => { window.__lock.push(o); return Promise.resolve(); };
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.__wl.req++; return { release: async () => { window.__wl.rel++; } }; } } });
      // A pretend motion sensor: reports whatever gravity the test sets, 60 times a second.
      window.__sensor = { x: 9.81, y: 0, z: 0 };
      setInterval(() => window.dispatchEvent(Object.assign(new Event('devicemotion'), { accelerationIncludingGravity: window.__sensor })), 16);
      if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'off', people: 'off', steering: 'buttons', ...s } }));
    }, settings);
    await p.goto(URL); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game); await p.waitForTimeout(600);
    return p;
  };
  // Set the pretend sensor, then wait until the game's tilt angle has actually reached it (the slow test renderer delays timers).
  const settle = async (p, deg, check = true) => {
    await p.evaluate((g) => { window.__sensor = g; }, grav(deg));
    if (check) await p.waitForFunction((d) => Math.abs(window.__game.tilt.angle - d) < 2.5, deg, { timeout: 8000 }).catch(() => {});
    else await p.waitForTimeout(700);
  };
  const drive = async (p) => { await p.click('#play'); await p.waitForTimeout(400); await p.click('button:has-text("Free Drive")').catch(() => {}); await p.waitForFunction(() => window.__game.scene === 'play'); await p.waitForTimeout(500); };
  const box = async (p, sel) => (await (await p.$(sel))?.boundingBox());

  // ---------- settings
  let p = await open();
  await p.click('#settings'); await p.waitForTimeout(300);
  const heads = await p.$$eval('.panel h3', (h) => h.map((x) => x.textContent));
  ok('settings: Phone & tablet and Offline sections are shown on a phone', heads.some((h) => /Phone/.test(h)) && heads.some((h) => /Offline/.test(h)), heads.join(' | '));
  const labels = await p.$$eval('.row > span', (s) => s.map((x) => x.textContent));
  ok('settings: steering, vibration, button size, layout, fullscreen', ['Steering', 'Vibration', 'Button size', 'Layout', 'Fullscreen'].every((l) => labels.includes(l)), labels.join(','));
  await p.click('.seg[aria-label="Steering"] button:has-text("Tilt")'); await p.waitForTimeout(300);
  const sv = await p.evaluate(() => JSON.parse(localStorage.getItem('street-legends-3d.v1')).settings);
  ok('settings: choosing Tilt works and is saved', sv.steering === 'tilt', sv.steering);
  ok('settings: tilt sensitivity slider appears', !!(await p.$('input[aria-label="Tilt sensitivity"]')));
  await p.screenshot({ path: out + '/mf-settings.png' });
  await p.close();

  // ---------- starting a drive: fullscreen, landscape lock, wake lock
  p = await open();
  await drive(p);
  const dev = await p.evaluate(() => ({ fs: window.__fs, lock: window.__lock, wl: window.__wl }));
  ok('play: asks for fullscreen', dev.fs >= 1, String(dev.fs));
  ok('play: locks the screen to landscape', dev.lock.includes('landscape'), JSON.stringify(dev.lock));
  ok('play: keeps the screen awake', dev.wl.req >= 1, JSON.stringify(dev.wl));
  ok('buttons: GAS, BRAKE, handbrake, nitro, steer left/right, horn, camera are all there', (await Promise.all(['.gasbtn', '.brakebtn', '.hbbtn', '.nitrobtn', '.steerbtn:first-child', '.steerbtn:last-child', '.hornbtn', '.cambtn'].map((s) => p.$(s)))).every(Boolean));
  const fsBefore = dev.fs;
  await (await p.$('.fsbtn')).tap(); await p.waitForTimeout(200);
  ok('fullscreen button works', (await p.evaluate(() => window.__fs)) === fsBefore + 1);
  await p.evaluate(() => window.__game.hooks.pauseToggle()); await p.waitForTimeout(500);
  ok('pause: screen-awake lock is released', (await p.evaluate(() => window.__wl.rel)) >= 1);
  await p.close();

  // ---------- vibration
  p = await open();
  await drive(p);
  await p.evaluate(() => { window.__vib.length = 0; });
  await (await p.$('.hornbtn')).tap(); await p.waitForTimeout(300);
  ok('vibration: the horn button buzzes the phone', (await p.evaluate(() => window.__vib.length)) >= 1);
  await p.evaluate(() => window.__game.audio.play('crash', 1)); 
  ok('vibration: a crash buzzes longer', (await p.evaluate(() => window.__vib.at(-1))) > 60);
  await p.close();
  p = await open({ haptics: false });
  await drive(p);
  await (await p.$('.hornbtn')).tap(); await p.waitForTimeout(300);
  ok('vibration: nothing when switched off', (await p.evaluate(() => window.__vib.length)) === 0);
  await p.close();

  // ---------- tilt steering in the game
  p = await open({ steering: 'tilt' });
  await drive(p);
  ok('tilt: the tilt wheel is shown instead of steer buttons', !!(await p.$('.tiltwheel')) && !(await p.$('.steer')) && !!(await p.$('.calbtn')));
  // Pedal test: yaw change with the right button, for a reference direction.
  await p.evaluate(() => window.__game.save.settings.steering = 'buttons');
  await p.evaluate(() => { const c = window.__game.car; c.vx = Math.sin(c.yaw) * 14; c.vz = Math.cos(c.yaw) * 14; window.__y0 = c.yaw; window.__game.input.setTouch('throttle', true); window.__game.input.setTouch('right', true); });
  await p.waitForTimeout(900);
  const rightDelta = await p.evaluate(() => { window.__game.input.setTouch('right', false); const d = window.__game.car.yaw - window.__y0; return d; });
  await p.evaluate(() => { window.__game.save.settings.steering = 'tilt'; window.__game.applySettings(); window.__game.input.setTouch('throttle', false); window.__game.restart(); });
  await p.waitForFunction(() => window.__game.scene === 'play'); await p.waitForTimeout(500);
  await settle(p, 0, false);
  await p.evaluate(() => window.__game.tilt.calibrate());
  const s0 = await p.evaluate(() => window.__game.input.read().steer);
  ok('tilt: straight means no steering', s0 === 0, String(s0));
  await settle(p, 30);
  const s1 = await p.evaluate(() => window.__game.input.read().steer);
  ok('tilt: turning the phone clockwise steers right', s1 < -0.5, String(s1));
  await settle(p, -30);
  const s2 = await p.evaluate(() => window.__game.input.read().steer);
  ok('tilt: turning anticlockwise steers left', s2 > 0.5, String(s2));
  await p.screenshot({ path: out + '/mf-tilt-left.png' });
  // Same direction as the Right button, on a moving car.
  await p.evaluate(() => { const c = window.__game.car; c.vx = Math.sin(c.yaw) * 14; c.vz = Math.cos(c.yaw) * 14; window.__y0 = c.yaw; window.__game.input.setTouch('throttle', true); });
  await settle(p, 30);
  await p.waitForTimeout(900);
  const tiltDelta = await p.evaluate(() => { window.__game.input.setTouch('throttle', false); return window.__game.car.yaw - window.__y0; });
  ok('tilt: car turns the same way as the Right button', Math.sign(tiltDelta) === Math.sign(rightDelta) && Math.abs(tiltDelta) > 0.05, `button=${rightDelta.toFixed(2)} tilt=${tiltDelta.toFixed(2)}`);
  await settle(p, 20);
  await (await p.$('.calbtn')).tap(); await p.waitForTimeout(100);
  const s3 = await p.evaluate(() => window.__game.input.read().steer);
  ok('tilt: the ⟲ button makes the current hold "straight"', s3 === 0, String(s3));
  const rot = await p.evaluate(() => getComputedStyle(document.querySelector('.tiltdisc')).transform);
  ok('tilt: the wheel graphic is drawn', rot && rot !== 'none');
  await p.close();

  // ---------- size and hand
  const sizes = {};
  for (const sz of ['small', 'medium', 'large']) { p = await open({ controlSize: sz }); await drive(p); sizes[sz] = (await box(p, '.gasbtn')).width; await p.close(); }
  ok('size: Small < Medium < Large gas button', sizes.small < sizes.medium && sizes.medium < sizes.large, JSON.stringify(sizes));
  p = await open(); await drive(p);
  const right = { steer: await box(p, '.steerbtn:first-child'), gas: await box(p, '.gasbtn') };
  await p.close();
  p = await open({ leftHand: true }); await drive(p);
  const left = { steer: await box(p, '.steerbtn:first-child'), gas: await box(p, '.gasbtn') };
  await p.screenshot({ path: out + '/mf-lefthand.png' });
  ok('layout: default has steering on the left and gas on the right', right.steer.x < right.gas.x);
  ok('layout: "Gas on left" swaps the sides', left.gas.x < left.steer.x, `gas=${Math.round(left.gas.x)} steer=${Math.round(left.steer.x)}`);
  ok('layout: left-hand buttons stay on screen', left.steer.x + left.steer.width <= 844 && left.gas.x >= 0);
  await p.close();

  // ---------- portrait tip
  p = await open({}, { width: 390, height: 844 });
  ok('portrait: a "turn your phone" tip is shown', !!(await p.$('.rotate-hint')));
  await p.click('.rotate-hint button'); await p.waitForTimeout(150);
  ok('portrait: the tip can be closed', !(await p.$('.rotate-hint')));
  await p.close();

  // ---------- on-screen steering wheel and pedal icons
  p = await open({ steering: 'wheel' });
  const cdp = await p.context().newCDPSession(p);
  await drive(p);
  ok('wheel: shown instead of steer buttons and tilt', !!(await p.$('.wheelbox')) && !(await p.$('.steer')) && !(await p.$('.tiltwheel')));
  const wb = await (await p.$('.wheelbox')).boundingBox();
  const cx = wb.x + wb.width / 2, cy = wb.y + wb.height / 2, rr = wb.width * 0.38;
  const pt = (deg, id) => ({ x: cx + rr * Math.sin((deg * Math.PI) / 180), y: cy - rr * Math.cos((deg * Math.PI) / 180), id });
  const gb = await (await p.$('.gasbtn')).boundingBox();
  const gas = { x: gb.x + gb.width / 2, y: gb.y + gb.height / 2, id: 2 };
  const steer = () => p.evaluate(() => window.__game.input.read().steer);
  ok('wheel: untouched means straight', (await steer()) === 0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(0, 1), gas] });
  const sweep = async (from, to, step, withGas, id = 1) => { for (let d = from + step; step > 0 ? d <= to : d >= to; d += step) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: withGas ? [pt(d, id), gas] : [pt(d, id)] }); await p.waitForTimeout(60); } await p.waitForTimeout(250); };
  await sweep(0, 90, 30, true);
  const s90 = await steer();
  ok('wheel: a quarter turn is only a little steering (like a real car)', s90 < -0.1 && s90 > -0.3, String(s90));
  await sweep(90, 270, 30, true);
  const sr = await steer();
  ok('wheel: three quarters of a turn clockwise is about half lock to the right', sr < -0.4 && sr > -0.6, String(sr));
  await sweep(270, 540, 30, true);
  const sfull = await steer();
  ok('wheel: one and a half turns clockwise is full lock to the right', sfull <= -0.97, String(sfull));
  ok('wheel: the picture has turned more than one full circle', await p.evaluate(() => { const m = /rotate\(([-\d.]+)deg/.exec(document.querySelector('.wheeldisc').style.transform); return m && +m[1] > 500; }));
  await sweep(540, 700, 30, true);
  ok('wheel: it stops at one and a half turns', (await steer()) <= -0.97 && await p.evaluate(() => { const m = /rotate\(([-\d.]+)deg/.exec(document.querySelector('.wheeldisc').style.transform); return m && +m[1] <= 541; }));
  ok('wheel: gas held with a second finger stays pressed while steering', (await p.evaluate(() => window.__game.input.read().throttle)) === 1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [gas] });
  await p.waitForTimeout(100);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForFunction(() => window.__game.input.read().steer === 0, null, { timeout: 8000 }).catch(() => {});
  ok('wheel: springs back to straight when released', (await steer()) === 0, String(await steer()));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(0, 1)] });
  await sweep(0, -540, -30, false);
  const sl = await steer();
  ok('wheel: one and a half turns anticlockwise is full lock to the left', sl >= 0.97, String(sl));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // A quick right then left must not get stuck on the right.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(0, 1)] });
  await sweep(0, 180, 30, false);
  const right1 = await steer();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(0, 2)] });
  await p.waitForTimeout(300);
  const mid = await steer();
  await sweep(0, -90, -30, false, 2);
  const left1 = await steer();
  ok('wheel: right then a quick left is not held back by the right turn', right1 < -0.2 && left1 > 0.05 && Math.abs(mid) < Math.abs(right1), `right ${right1.toFixed(2)}, still ${mid.toFixed(2)}, left ${left1.toFixed(2)}`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(500);
  // Touching right in the middle of the wheel does not make it jump.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 4, y: cy, id: 3 }] });
  for (const [dx, dy] of [[-4, 3], [3, -4], [-3, -2], [4, 2]]) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + dx, y: cy + dy, id: 3 }] }); await p.waitForTimeout(60); }
  ok('wheel: a finger wobbling in the middle does not spin it', Math.abs(await steer()) < 0.05, String(await steer()));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const icons = await p.evaluate(() => Object.fromEntries(['gasbtn', 'brakebtn', 'hbbtn', 'nitrobtn'].map((c) => { const b = document.querySelector('.' + c); return [c, { svg: !!b.querySelector('svg'), text: b.textContent }]; })));
  ok('icons: gas, brake, handbrake and nitro each have a picture', Object.values(icons).every((i) => i.svg), JSON.stringify(icons));
  ok('icons: no Arabic text on the pedal buttons', !/[\u0600-\u06FF]/.test(Object.values(icons).map((i) => i.text).join('')), JSON.stringify(icons));
  await p.screenshot({ path: `${out}/mf-wheel.png` });
  await p.close();
  p = await open({ steering: 'wheel', leftHand: true });
  await drive(p);
  const lw = await (await p.$('.wheelbox')).boundingBox(), lg = await (await p.$('.gasbtn')).boundingBox();
  ok('wheel: left-hand layout puts the wheel on the right and pedals on the left', lw.x > lg.x && lw.x + lw.width <= 844, `wheel=${Math.round(lw.x)} gas=${Math.round(lg.x)}`);
  await p.close();
  {
    const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    p = await ctx.newPage();
    await p.goto(URL); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
    const def = await p.evaluate(() => window.__game.save.settings.steering);
    ok('wheel: is the default on a phone with no saved settings', def === 'wheel', def);
    await ctx.close();
  }

  const real = errs.filter((e) => !/GPU stall|ReadPixels/.test(e));
  ok('no page errors', real.length === 0, real.slice(0, 2).join('|'));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e); server.close(); process.exit(2); });
