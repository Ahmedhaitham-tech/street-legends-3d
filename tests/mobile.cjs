// Touch / phone test: node tests/mobile.cjs <out-dir>
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  for (const [name, vp] of [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.addInitScript(() => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { steering: 'buttons' } })); });
    const cdp = await ctx.newCDPSession(p);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const center = async (sel) => { const r = await (await p.$(sel)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const st = () => p.evaluate(() => { const g = window.__game, c = g.car; return { kmh: Math.hypot(c.vx, c.vz) * 3.6, yaw: c.yaw, z: c.z, gear: c.gear, scene: g.scene, paused: g.paused, nitro: c.nitro }; });
    await p.goto('file:///home/claude/street-legends-3d/dist/street-legends-3d.html'); await p.waitForSelector('#play'); await p.waitForTimeout(1500);
    const q = await p.evaluate(() => JSON.parse(localStorage.getItem('street-legends-3d.v1') || '{}')); void q;
    await p.screenshot({ path: `${out}/m-${name}-menu.png` });
    ok(`${name}: menu fits the screen (no horizontal scroll)`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.tap('#play'); await p.waitForSelector('.touch'); await p.waitForTimeout(1200);
    ok(`${name}: touch controls appear while driving`, !!(await p.$('.gasbtn')) && !!(await p.$('.steerbtn')) && !!(await p.$('.nitrobtn')) && !!(await p.$('.brakebtn')) && !!(await p.$('.pausebtn')));
    const [gx, gy] = await center('.gasbtn');
    await touch('touchStart', gx, gy); await p.waitForTimeout(3500);
    const s1 = await st(); ok(`${name}: holding GAS accelerates`, s1.kmh > 30, `kmh=${s1.kmh.toFixed(0)}`);
    await p.screenshot({ path: `${out}/m-${name}-driving.png` });
    // steer with a second finger while GAS is held
    const [lx, ly] = await center('.steerbtn:first-child');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gx, y: gy, id: 1 }, { x: lx, y: ly, id: 2 }] });
    await p.waitForTimeout(1200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: gx, y: gy, id: 1 }] });
    const s2 = await st(); ok(`${name}: LEFT button steers while GAS is held (two fingers)`, s2.yaw > s1.yaw + 0.03, `yaw ${s1.yaw.toFixed(2)} -> ${s2.yaw.toFixed(2)}`);
    await touch('touchEnd');
    const [nx, ny] = await center('.nitrobtn'); const n0 = (await st()).nitro;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gx, y: gy, id: 1 }, { x: nx, y: ny, id: 3 }] });
    await p.waitForTimeout(1200); await touch('touchEnd');
    ok(`${name}: NITRO button drains nitro`, (await st()).nitro < n0 - 5, `${n0.toFixed(0)} -> ${(await st()).nitro.toFixed(0)}`);
    await p.evaluate(() => { const g = window.__game, c = g.car; g.input.clear(); c.x = -4.5; c.z = -280; c.yaw = 0; c.vx = 0; c.vz = 40; g.traffic.cars.length = 0; });
    await p.waitForTimeout(100);
    const fwd = () => p.evaluate(() => window.__game.car.forward * 3.6);
    const v0 = await fwd(); const [bx, by] = await center('.brakebtn');
    await touch('touchStart', bx, by); await p.waitForTimeout(2000); await touch('touchEnd');
    const v1 = await fwd();
    ok(`${name}: BRAKE slows the car`, v0 > 100 && v1 < v0 - 40, `${v0.toFixed(0)} -> ${v1.toFixed(0)} km/h`);
    const cam0 = await p.evaluate(() => window.__game.cam.mode); await p.tap('.cambtn');
    ok(`${name}: CAM button changes the camera`, (await p.evaluate(() => window.__game.cam.mode)) !== cam0);
    await p.tap('.pausebtn'); await p.waitForSelector('#resume');
    ok(`${name}: pause button opens the pause menu`, (await st()).paused);
    await p.screenshot({ path: `${out}/m-${name}-paused.png` });
    await p.tap('#resume'); await p.waitForTimeout(400); ok(`${name}: resume works by touch`, !(await st()).paused);
    await p.tap('.pausebtn'); await p.tap('#quit'); await p.waitForSelector('#play');
    // menus by touch
    await p.tap('#garage'); await p.waitForTimeout(900); await p.tap('#car-apex'); await p.screenshot({ path: `${out}/m-${name}-garage.png` });
    ok(`${name}: garage: save button reachable on screen`, await p.evaluate(() => { const r = document.getElementById('save').getBoundingClientRect(); return r.bottom <= innerHeight + 2 || document.querySelector('.panel').scrollHeight > document.querySelector('.panel').clientHeight; }));
    await p.evaluate(() => document.getElementById('save').scrollIntoView()); await p.tap('#save'); await p.waitForSelector('#play');
    await p.tap('#modes'); await p.waitForTimeout(600); await p.screenshot({ path: `${out}/m-${name}-select.png` });
    await p.tap('#tab-race'); await p.tap('#mission-race-downtown'); await p.waitForTimeout(1500);
    ok(`${name}: race starts from mission list by touch`, (await p.evaluate(() => window.__game.mission.id)) === 'race-downtown');
    await p.screenshot({ path: `${out}/m-${name}-race.png` });
    await ctx.close();
  }
  ok('no browser errors on phone layouts', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})().catch((e) => { console.log('TEST CRASH', e.message); process.exit(1); });
