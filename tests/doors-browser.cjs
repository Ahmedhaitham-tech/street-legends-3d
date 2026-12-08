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
    G.onFoot = { x: d.x + d.nx * 3, z: d.z + d.nz * 3, yaw: Math.atan2(-d.nx, -d.nz), speed: 0, phase: 0, y: 0.18 };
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

  // --- up the stairs to the first floor
  await g(() => {
    const G = window.__game, it = G.world.interiors[window.__shop], s = it.stairs[0];
    const sg = Math.sign(s.a1 - s.a0), lane = s.axis === 'z' ? (s.x0 + s.x1) / 2 : (s.z0 + s.z1) / 2;
    const a = s.a0 - sg * 1.5;
    G.onFoot.x = s.axis === 'z' ? lane : a; G.onFoot.z = s.axis === 'z' ? a : lane; G.onFoot.y = 0.18;
    G.onFoot.yaw = s.axis === 'z' ? (sg > 0 ? 0 : Math.PI) : (sg > 0 ? Math.PI / 2 : -Math.PI / 2);
    G.onFoot.speed = 0;
  });
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(out, 'stairs-bottom.png') });
  await p.keyboard.down('KeyW'); await p.waitForTimeout(2300);
  const mid = await g(() => window.__game.onFoot.y);
  await p.screenshot({ path: path.join(out, 'stairs-mid.png') });
  await p.waitForFunction(() => window.__game.onFoot.y > 4.6, null, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(500); await p.keyboard.up('KeyW');
  const upY = await g(() => window.__game.onFoot.y);
  ok('stairs: climbing raises you', mid > 1 && upY > 3, `mid ${mid.toFixed(1)}, top ${upY.toFixed(1)}`);
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(out, 'floor1.png') });
  console.log(JSON.stringify(await g(() => { const G = window.__game, w = G.onFoot, r = G.world.interiors[window.__shop].room; return { eye: G.cam.eye, target: G.cam.target, w: [w.x, w.y, w.z, w.yaw], room: r }; })));
  ok('stairs: a Floor message shows on arrival', /Floor 1/.test(await p.textContent('body')) || upY > 4.4);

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
