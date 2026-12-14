// Fuel and petrol stations in the real game: node tests/fuel-browser.cjs <screenshot-dir>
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
  const st = await g(() => window.__game.world.stations.map((s) => ({ name: s.name, x: s.x, z: s.z, pumps: s.pumps })));
  ok('the city has at least 3 petrol stations', st.length >= 3, st.map((s) => s.name).join(', '));
  ok('every station has 4 pumps and its own name', st.every((s) => s.pumps.length === 4) && new Set(st.map((s) => s.name)).size === st.length);
  ok('stations are on the map list', (await g(() => window.__game.world.landmarks.filter((l) => l.kind === 'station').length)) === st.length);
  const h0 = await g(() => ({ ...window.__game.hud }));
  ok('free drive starts with a full tank and the gauge on', h0.fuelOn && h0.fuel > 99 && h0.fuelL > 59);
  ok('the gauge is visible beside the speed', await g(() => { const e = document.querySelector('.fuel'); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 10; }));
  const place = (x, z, yaw = 0) => g(([x, z, yaw]) => { const c = window.__game.car; c.x = x; c.z = z; c.yaw = yaw; c.vx = c.vz = 0; c.forward = 0; }, [x, z, yaw]);
  // Burning
  await g(() => { window.__game.fuel.reset(40); });
  await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w');
  const burnt = await g(() => window.__game.fuel.litres);
  ok('driving burns fuel', burnt < 40 && burnt > 35, burnt.toFixed(2));
  ok('the gauge number follows', (await g(() => document.querySelector('.ftxt b').textContent)) === String(Math.ceil(burnt)));
  // Low fuel warning and waypoint
  await g(() => { window.__game.waypoint = null; window.__game.fuel.reset(13); });
  await place(0, 0, 0);
  await p.keyboard.down('w'); await p.waitForTimeout(1500); await p.keyboard.up('w');
  await g(() => { window.__game.fuel.litres = 11; });
  await p.waitForTimeout(500);
  const low = await g(() => ({ m: window.__game.hud.message, w: window.__game.waypoint }));
  ok('low fuel warns and marks a station', /Low fuel/.test(low.m) && !!low.w, low.m);
  await shot('fuel-low');
  // Filling up
  const s0 = st[0], pm = s0.pumps[0];
  await g(() => { const G = window.__game; G.waypoint = null; G.save.work.cash = 100; G.fuel.reset(10); });
  await place(pm.x - 2.6, pm.z, 0);
  await p.waitForTimeout(1500);
  const f1 = await g(() => ({ l: window.__game.fuel.litres, c: window.__game.save.work.cash, m: window.__game.hud.message }));
  ok('beside a pump the tank fills and money goes down', f1.l > 14 && f1.c < 100, JSON.stringify(f1));
  ok('a message shows the fill', /Filling|full/i.test(f1.m), f1.m);
  await shot('fuel-pump');
  await p.waitForFunction(() => window.__game.fuel.litres > 59.9 || window.__game.save.work.cash < 1, null, { timeout: 60000 });
  await p.waitForTimeout(300);
  const f2 = await g(() => ({ l: window.__game.fuel.litres, c: window.__game.save.work.cash, m: window.__game.hud.message }));
  ok('it stops when the tank is full and cost matches 2 EGP per litre', f2.l > 59.9 && Math.abs((100 - f2.c) - (f2.l - 10) * 2) <= 1.01, JSON.stringify(f2));
  await shot('fuel-hud');
  // Not slow enough: no fuel
  await g(() => { window.__game.fuel.reset(10); });
  await place(pm.x - 2.6, pm.z, 0);
  await g(() => { window.__game.car.vz = 12; window.__game.car.forward = 12; });
  // too fast for a moment
  const fast = await g(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(window.__game.fuel.litres)))));
  ok('driving past does not fill', fast <= 10);
  await p.waitForTimeout(3500);
  // Pity grant when broke
  await g(() => { const G = window.__game; G.save.work.cash = 0; G.fuel.reset(2); });
  await place(pm.x - 2.6, pm.z, 0);
  await p.waitForTimeout(1200);
  const pity = await g(() => ({ l: window.__game.fuel.litres, m: window.__game.hud.message }));
  ok('with no money the attendant gives a few litres', pity.l >= 9, JSON.stringify(pity));
  // Partial pay
  await g(() => { const G = window.__game; G.save.work.cash = 6; G.fuel.reset(20); });
  await p.waitForTimeout(3000);
  const part = await g(() => ({ l: window.__game.fuel.litres, c: window.__game.save.work.cash }));
  ok('with little money it buys only what it can', part.l > 20 && part.l < 24.5 && part.c <= 1, JSON.stringify(part));
  // Empty tank: no engine
  await g(() => { window.__game.fuel.reset(0); });
  await place(0, 0, 0);
  await p.keyboard.down('w'); await p.waitForTimeout(2000);
  const spd = await g(() => Math.abs(window.__game.car.forward));
  await p.keyboard.up('w');
  ok('an empty tank means the throttle does nothing', spd < 1.5, spd.toFixed(2));
  ok('the gauge turns red when empty', await g(() => document.querySelector('.fuel').classList.contains('crit')));
  // Rescue
  await place(0, 0, 0);
  await g(() => { const G = window.__game; G.save.work.cash = 200; G.fuel.reset(0); });
  await p.waitForFunction(() => window.__game.fuel.litres > 5, null, { timeout: 90000 });
  const rs = await g(() => ({ l: window.__game.fuel.litres, c: window.__game.save.work.cash, x: window.__game.car.x, z: window.__game.car.z, m: window.__game.hud.message }));
  const near = st.some((s) => s.pumps.some((q) => Math.hypot(q.x - rs.x, q.z - rs.z) < 6));
  ok('stuck empty: towed to a station with some fuel and a fee', near && rs.l >= 11 && rs.c < 200, JSON.stringify(rs));
  // Only free drive uses fuel
  const ids = await g(() => window.__game.mission ? [window.__game.mission.id] : []);
  const other = await g(() => { const G = window.__game; return (window.__missions || []).length; });
  const gone = errs.filter((e) => !/GPU stall/.test(e));
  ok('no script errors', gone.length === 0, gone.join(' | '));
  console.log(`\nfuel-browser: ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
