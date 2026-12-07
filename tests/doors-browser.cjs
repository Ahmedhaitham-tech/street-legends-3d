// Doors in the real game: node tests/doors-browser.cjs <screenshot-dir>
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const seed = JSON.stringify({ settings: { quality: 'low', traffic: 'off', people: 'off', steering: 'buttons', police: false } });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
  await p.click('#play'); await p.waitForSelector('.hud'); await p.waitForTimeout(1500);
  const g = (f, a) => p.evaluate(f, a);

  // --- shop door, on foot
  await g(() => {
    const G = window.__game, d = G.doors.list.find((x) => x.kind === 'shop');
    window.__shop = d.id;
    G.car.x = d.x + d.nx * 14 + d.nz * 5; G.car.z = d.z + d.nz * 14 - d.nx * 5; G.car.vx = G.car.vz = 0;
    G.onFoot = { x: d.x + d.nx * 3, z: d.z + d.nz * 3, yaw: Math.atan2(-d.nx, -d.nz), speed: 0, phase: 0 };
    G.savedCam = G.cam.mode; G.cam.mode = 0;
  });
  await p.waitForTimeout(900);
  ok('shop: F would use the door, not the car', (await g(() => window.__game.useDoor()?.id)) === (await g(() => window.__shop)));
  await p.screenshot({ path: path.join(out, 'shop-closed.png') });
  await p.keyboard.press('KeyF'); await p.waitForTimeout(150);
  ok('shop: F starts opening', (await g(() => window.__game.doors.list[window.__shop].want)) === true);
  await p.waitForTimeout(900);
  ok('shop: fully open', (await g(() => window.__game.doors.list[window.__shop].open)) === 1);
  await p.screenshot({ path: path.join(out, 'shop-open.png') });
  await p.keyboard.down('KeyW'); await p.waitForTimeout(3500); await p.keyboard.up('KeyW');
  const inRoom = await g(() => { const G = window.__game, d = G.doors.list[window.__shop], r = d.room, w = G.onFoot; return w.x > r.x0 && w.x < r.x1 && w.z > r.z0 && w.z < r.z1; });
  ok('shop: you walked inside', inRoom);
  await p.screenshot({ path: path.join(out, 'shop-inside.png') });
  await p.keyboard.down('KeyW'); await p.waitForTimeout(2500); await p.keyboard.up('KeyW');
  await p.screenshot({ path: path.join(out, 'shop-inside2.png') });

  // --- garage door, in the car
  await g(() => {
    const G = window.__game, d = G.doors.list.find((x) => x.kind === 'garage');
    window.__gar = d.id;
    G.onFoot = null; G.cam.mode = 3 >= 0 ? G.savedCam : 0;
    G.car.x = d.x + d.nx * 11; G.car.z = d.z + d.nz * 11; G.car.yaw = Math.atan2(-d.nx, -d.nz); G.car.vx = G.car.vz = 0;
    G.cam.reset(G.car);
  });
  await p.waitForTimeout(900);
  ok('garage: F would open it from the car', (await g(() => window.__game.useDoor()?.id)) === (await g(() => window.__gar)));
  await p.screenshot({ path: path.join(out, 'garage-closed.png') });
  await p.keyboard.press('KeyF'); await p.waitForTimeout(1300);
  await p.screenshot({ path: path.join(out, 'garage-half.png') });
  await p.waitForTimeout(1600);
  ok('garage: open', (await g(() => window.__game.doors.list[window.__gar].open)) === 1);
  await p.keyboard.down('KeyW'); await p.waitForTimeout(2200); await p.screenshot({ path: path.join(out, 'garage-driving-in.png') });
  await p.waitForTimeout(1500); await p.keyboard.up('KeyW');
  const carIn = await g(() => { const G = window.__game, d = G.doors.list[window.__gar], r = d.room, c = G.car; return c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1; });
  ok('garage: the car drove inside', carIn);
  await p.keyboard.down('KeyS'); await p.waitForTimeout(300); await p.keyboard.up('KeyS');
  await p.screenshot({ path: path.join(out, 'garage-inside.png') });
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
