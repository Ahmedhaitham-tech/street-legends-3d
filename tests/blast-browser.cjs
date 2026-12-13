// Pump attendants and exploding pumps: node tests/blast-browser.cjs <screenshot-dir>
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
  const st = await g(() => window.__game.world.stations.map((s) => ({ x: s.x, z: s.z, pumps: s.pumps })));
  const pm = st[0].pumps[0]; // left island, lane side is +x
  const att = await g(() => window.__game.attendants().length);
  ok('two attendants per station', att === st.length * 2, String(att));
  // Look at the station
  await g(([x, z]) => { const G = window.__game, c = G.car; c.x = x - 9.6; c.z = z; c.yaw = 0; c.vx = c.vz = 0; c.forward = 0; G.save.work.cash = 500; G.fuel.reset(30); }, [pm.x, pm.z]);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(out, 'attendants.png') });
  // A gentle bump does not blow it up
  await g(([x, z]) => { const c = window.__game.car; c.x = x - 4; c.z = z; c.yaw = Math.PI / 2; c.vx = 2.5; c.vz = 0; }, [pm.x, pm.z]);
  await p.waitForTimeout(1500);
  ok('a slow touch does not blow it up', await g(() => window.__game.pumpList().every((q) => q.boom < 0)));
  // Refuelling still works beside an intact pump
  // A hard hit blows it up
  await g(([x, z]) => { const G = window.__game, c = G.car; c.x = x - 11; c.z = z; c.yaw = Math.PI / 2; c.vx = 22; c.vz = 0; c.forward = 22; G.save.work.cash = 500; G.paused = false; }, [pm.x, pm.z]);
  await p.waitForTimeout(700);
  await p.screenshot({ path: path.join(out, 'blast.png') });
  await p.waitForTimeout(1200);
  const r = await g(() => { const G = window.__game; return { booms: G.pumpList().filter((q) => q.boom >= 0).length, cash: G.save.work.cash, m: G.hud.message, fled: [...G.hidden.keys()].length }; });
  ok('a hard hit blows up the pump', r.booms >= 1, JSON.stringify(r));
  ok('the pumps beside it blow up too', r.booms >= 2, String(r.booms));
  ok('the damage is charged', r.cash < 500, String(r.cash));
  ok('the attendants nearby ran away', r.fled >= 1, String(r.fled));
  ok('the message says what happened', /BOOM/.test(r.m), r.m);
  await p.waitForTimeout(800);
  await p.screenshot({ path: path.join(out, 'fire.png') });
  ok('a burnt pump no longer sells fuel', await g(() => { const G = window.__game; return G.pumps.length < G.pumpList().length; }));
  const gone = errs.filter((e) => !/GPU stall/.test(e));
  ok('no script errors', gone.length === 0, gone.join(' | '));
  console.log(`\nblast-browser: ${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
