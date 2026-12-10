// Shop interiors in the real game: node tests/shops-browser.cjs <screenshot-dir>
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const seed = JSON.stringify({ settings: { quality: 'low', traffic: 'off', people: 'off', steering: 'buttons', police: false, mirrors: 'off' } });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
  await p.click('#play'); await p.waitForSelector('.hud'); await p.waitForTimeout(1200);
  const g = (f, a) => p.evaluate(f, a);
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  const doors = await g(() => window.__game.doors.list.map((d) => ({ id: d.id, type: d.type, name: d.name, kind: d.kind, x: d.x, z: d.z, nx: d.nx, nz: d.nz, sv: d.serve, kp: d.keeper })));
  // get out of the car once so we have a walker
  await p.keyboard.press('f'); await p.waitForFunction(() => window.__game.onFoot !== null, null, { timeout: 15000 });
  const stand = (x, z, yaw) => g(([x, z, yaw]) => { const w = window.__game.onFoot; w.x = x; w.z = z; w.yaw = yaw; w.y = 0.18; w.vx = w.vz = 0; }, [x, z, yaw]);
  const seen = new Set();
  for (const d of doors) {
    if (seen.has(d.type)) continue; seen.add(d.type);
    if (seen.size === 1) { await stand(d.x + d.nx * 6, d.z + d.nz * 6, 0); await p.waitForTimeout(300); }
    await stand(d.x - d.nx * 2.5, d.z - d.nz * 2.5, Math.atan2(-d.nx, -d.nz));
    await p.waitForTimeout(300);
    const msg = await g(() => window.__game.hud.message);
    await p.waitForTimeout(600);
    if (seen.size === 1) ok('walking in shows a welcome', /Welcome to|Press F/.test(msg) && (await g(() => window.__game.insideDoor)) === d.id, msg);
    await shot('shop-' + d.type + '-a');
    const ang = Math.atan2(d.kp.x - d.sv.x, d.kp.z - d.sv.z);
    await stand(d.sv.x, d.sv.z, ang);
    await p.waitForTimeout(900);
    await shot('shop-' + d.type + '-b');
  }
  ok('shot every kind of place', seen.size >= 8, [...seen].join(','));
  // Buying
  const pz = doors.find((d) => d.type === 'pizza');
  await stand(pz.sv.x, pz.sv.z, Math.atan2(pz.kp.x - pz.sv.x, pz.kp.z - pz.sv.z));
  await g(() => { const G = window.__game; G.save.work.cash = 100; G.car.nitro = 10; });
  await p.waitForTimeout(500);
  ok('the counter offers a purchase', await g(() => !!window.__game.serveNear()));
  await p.keyboard.press('f'); await p.waitForTimeout(300);
  const r = await g(() => ({ cash: window.__game.save.work.cash, nitro: window.__game.car.nitro, msg: window.__game.hud.message }));
  ok('F buys a pizza slice: money down, nitro full', r.cash === 60 && r.nitro === 100, JSON.stringify(r));
  await g(() => { const G = window.__game; G.save.work.cash = 5; G.car.nitro = 10; });
  await p.keyboard.press('f'); await p.waitForTimeout(300);
  const r2 = await g(() => ({ cash: window.__game.save.work.cash, nitro: window.__game.car.nitro, msg: window.__game.hud.message }));
  ok('too poor: nothing is taken', r2.cash === 5 && r2.nitro < 50 && /costs/.test(r2.msg), r2.msg);
  const bk = doors.find((d) => d.type === 'books');
  await stand(bk.sv.x, bk.sv.z, 0);
  await g(() => { window.__game.car.nitro = 10; });
  await p.waitForTimeout(400); await p.keyboard.press('f'); await p.waitForTimeout(300);
  ok('a bookshop just chats', await g(() => window.__game.car.nitro < 50 && /"/.test(window.__game.hud.message)));
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
