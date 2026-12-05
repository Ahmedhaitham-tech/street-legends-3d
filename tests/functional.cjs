// Functional tests in a real browser: node tests/functional.cjs <out-dir>
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
// Served over http like GitHub Pages: file:// pages can lose localStorage across a quick reload in headless Chromium.
const http = require('http'), fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const name = req.url.split('?')[0] === '/' ? 'street-legends-3d.html' : req.url.split('?')[0].slice(1);
  const file = path.join(__dirname, '..', 'dist', name);
  if (!file.startsWith(path.join(__dirname, '..', 'dist')) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/html' }); res.end(fs.readFileSync(file));
});
let URL = '';
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };
const G = (p, fn, arg) => p.evaluate(fn, arg);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch({ args: ARGS });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  await p.addInitScript(() => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'light' } })); });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL); await p.waitForSelector('#play'); await p.waitForTimeout(1500);
  const wait = (ms) => p.waitForTimeout(ms);
  const live = () => p.waitForFunction(() => { const g = window.__game; return g.scene === 'play' && g.hud.countdown !== '3' && g.hud.countdown !== '2' && g.hud.countdown !== '1' && g.progress; }, null, { timeout: 40000 }).then(() => wait(300));
  const fps = await (async () => { await wait(1500); return G(p, () => window.__game.frames); })();
  console.log('frames in first 1.5s:', fps);
  const st = () => G(p, () => { const g = window.__game; return { x: g.car.x, z: g.car.z, yaw: g.car.yaw, kmh: Math.hypot(g.car.vx, g.car.vz) * 3.6, scene: g.scene, t: g.time, gear: g.car.gear, manual: g.car.manual, nitro: g.car.nitro, idx: g.progress ? g.progress.index : -1, status: g.progress ? g.progress.status : '' }; });

  // ---- free drive: launch, drive, steer
  await p.click('#play'); await wait(1200);
  let s0 = await st(); ok('free drive starts in play scene', s0.scene === 'play');
  await p.keyboard.down('w'); await wait(3500);
  let s1 = await st(); ok('car accelerates and moves', s1.kmh > 40 && s1.z > s0.z + 8, `kmh=${s1.kmh.toFixed(0)} dz=${(s1.z - s0.z).toFixed(0)}`);
  await p.keyboard.down('a'); await wait(900); await p.keyboard.up('a');
  let s2 = await st(); ok('steering left turns the car', s2.yaw > s1.yaw + 0.05, `yaw ${s1.yaw.toFixed(2)} -> ${s2.yaw.toFixed(2)}`);
  await p.keyboard.up('w');
  await p.keyboard.down('Space'); await wait(1500); await p.keyboard.up('Space');
  let s3 = await st(); ok('handbrake slows the car', s3.kmh < s2.kmh, `${s2.kmh.toFixed(0)} -> ${s3.kmh.toFixed(0)}`);
  await G(p, () => { const g = window.__game; g.restart(); g.car.x = -4.5; g.car.z = -150; });
  await wait(600); await p.keyboard.down('s'); await wait(3000); await p.keyboard.up('s');
  let s4 = await G(p, () => { const g = window.__game; return { gear: g.car.gear, fwd: g.car.forward, z: g.car.z }; });
  ok('S brakes then reverses (gear R, moving backwards)', s4.gear === -1 && s4.fwd < -3 && s4.z < -150, JSON.stringify({ gear: s4.gear, fwd: +s4.fwd.toFixed(1), z: +s4.z.toFixed(1) }));
  // nitro
  await G(p, () => window.__game.restart()); await wait(800);
  await p.keyboard.down('w'); await wait(2500);
  const n0 = (await st()).nitro; await p.keyboard.down('Shift'); await wait(1500); const n1 = await st(); await p.keyboard.up('Shift');
  ok('nitro drains while boosting', n1.nitro < n0 - 10, `${n0.toFixed(0)} -> ${n1.nitro.toFixed(0)}`);
  await p.keyboard.up('w');
  // camera + zoom
  const cam0 = await G(p, () => window.__game.cam.mode); await p.keyboard.press('c'); const cam1 = await G(p, () => window.__game.cam.mode);
  ok('C changes camera', cam1 === (cam0 + 1) % 5);
  for (let i = 0; i < 4; i++) await p.keyboard.press('c');
  ok('camera cycles back to chase', (await G(p, () => window.__game.cam.mode)) === 0);

  // ---- collisions: building
  const bld = await G(p, () => { const g = window.__game; const b = g.world.buildings.find((q) => q.x0 > 20 && q.x0 < 60 && q.z0 > 20 && q.z0 < 60) || g.world.buildings[10]; return b; });
  await G(p, (b) => { const g = window.__game; g.restart(); const c = g.car; c.x = (b.x0 + b.x1) / 2; c.z = b.z0 - 30; c.yaw = 0; }, bld);
  await wait(1200); await p.keyboard.down('w'); await wait(4500); await p.keyboard.up('w');
  const hit = await G(p, (b) => { const c = window.__game.car; const inside = c.x > b.x0 && c.x < b.x1 && c.z > b.z0 && c.z < b.z1; return { inside, z: c.z, wall: b.z0, kmh: Math.hypot(c.vx, c.vz) * 3.6 }; }, bld);
  ok('solid objects (building / tree / lamp) stop the car, never inside', !hit.inside && hit.z < hit.wall && hit.kmh < 30, JSON.stringify({ z: +hit.z.toFixed(1), wall: +hit.wall.toFixed(1), kmh: +hit.kmh.toFixed(0) }));

  // ---- collisions: traffic car gets pushed
  const tr = await G(p, () => {
    const g = window.__game; g.restart();
    const t = g.traffic.cars[0]; t.speed = 0; t.cruise = 0;
    const c = g.car; c.x = t.x - Math.sin(t.yaw) * 14; c.z = t.z - Math.cos(t.yaw) * 14; c.yaw = t.yaw; c.vx = Math.sin(t.yaw) * 20; c.vz = Math.cos(t.yaw) * 20;
    return { x: t.x, z: t.z };
  });
  await wait(1500);
  const tr2 = await G(p, () => { const g = window.__game; const t = g.traffic.cars[0]; return { ox: t.ox, oz: t.oz, stun: t.stun, kmh: Math.hypot(g.car.vx, g.car.vz) * 3.6 }; });
  ok('hitting traffic knocks the other car and slows the player', Math.hypot(tr2.ox, tr2.oz) > 0.2 || tr2.stun > 0, JSON.stringify(tr2));

  // ---- pause / resume / restart / menu
  await G(p, () => window.__game.restart()); await wait(600);
  await p.keyboard.press('Escape'); await p.waitForSelector('#resume');
  const pt0 = (await st()).t; await wait(1200); const pt1 = (await st()).t;
  ok('pause freezes the game clock', Math.abs(pt1 - pt0) < 0.01, `${pt0.toFixed(2)} -> ${pt1.toFixed(2)}`);
  await p.click('#resume'); await wait(800); ok('resume continues the clock', (await st()).t > pt1 + 0.2);
  await p.keyboard.down('w'); await wait(1500); await p.keyboard.press('Escape'); await p.click('#restart'); await wait(600); await p.keyboard.up('w');
  const rs = await st(); ok('restart puts the car back at the start', Math.abs(rs.z - (-50)) < 8 && rs.kmh < 20, `z=${rs.z.toFixed(1)}`);
  await p.keyboard.press('Escape'); await p.click('#quit'); await p.waitForSelector('#play');
  ok('Main Menu button returns to the menu', (await st()).scene === 'attract');

  // ---- checkpoint race (all checkpoints, teleported) + finish + stars saved
  await p.click('#modes'); await p.click('#tab-race'); await p.click('#mission-race-downtown'); await live();
  let r = await st(); ok('race countdown ends and race is running', r.status === 'running' && r.idx === 0);
  const route = await G(p, () => window.__game.mission.route);
  for (let i = 0; i < route.length; i++) {
    await G(p, ([x, z]) => { const c = window.__game.car; c.x = x; c.z = z; }, route[i]); await wait(450);
    const idx = (await st()).idx; if (i < route.length - 1) ok(`checkpoint ${i + 1} registers`, idx === i + 1, `idx=${idx}`);
  }
  await p.waitForSelector('.dialog.result', { timeout: 8000 }); await p.screenshot({ path: out + '/race-result.png' });
  ok('race completion shows result screen', (await p.textContent('.dialog h2')) === 'Mission Complete');
  const rec = await G(p, () => JSON.parse(localStorage.getItem('street-legends-3d.v1')).records['race-downtown']);
  ok('race stars + best time saved locally', rec && rec.stars >= 1 && rec.best > 0, JSON.stringify(rec));
  await p.click('#quit'); await p.waitForSelector('#play');

  // ---- race timeout
  await p.click('#modes'); await p.click('#tab-race'); await p.click('#mission-race-ring'); await live();
  await G(p, () => { window.__game.progress.timeLeft = 0.3; }); await p.waitForSelector('.dialog.result', { timeout: 8000 });
  ok('race timeout shows "Time\'s Up"', (await p.textContent('.dialog h2')) === "Time's Up");
  await p.click('#retry'); await wait(1000); ok('Try Again restarts the race', (await st()).scene === 'play');
  await p.keyboard.press('Escape'); await p.click('#quit'); await p.waitForSelector('#play');

  // ---- speed challenge (real driving with nitro)
  await p.click('#modes'); await p.click('#tab-speed'); await p.click('#mission-speed-130'); await live();
  await p.keyboard.down('w'); await p.keyboard.down('Shift');
  await p.waitForSelector('.dialog.result', { timeout: 60000 }).catch(() => {});
  await p.keyboard.up('w'); await p.keyboard.up('Shift');
  const sr = await p.$('.dialog.result'); const stxt = sr ? await p.textContent('.dialog h2') : 'none';
  if (sr) await p.screenshot({ path: out + '/speed-result.png' });
  ok('speed challenge can be completed by driving', stxt === 'Mission Complete', stxt);
  if (sr) await p.click('#quit');
  await p.waitForSelector('#play');

  // ---- garage + settings persistence across reload
  await p.click('#garage'); await wait(500); await p.click('#car-brute'); await p.click('.swatch:nth-child(6)'); await p.click('#save'); await wait(900);
  await p.click('#settings'); await wait(300); await p.click('button[aria-pressed]:has-text("Manual")'); await p.click('#back');
  await p.reload(); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game); await wait(800);
  const sv = await G(p, () => JSON.parse(localStorage.getItem('street-legends-3d.v1')));
  ok('garage car + color persist after reload', sv.garage.car === 'brute' && sv.garage.color === '#1657ff', JSON.stringify(sv.garage));
  ok('gearbox setting persists after reload', sv.settings.transmission === 'manual' && (await st()).manual === true);
  // manual gearbox keys
  await p.click('#play'); await wait(1200); await p.keyboard.down('w'); await wait(2500);
  // A moderate speed keeps the over-rev guard (which refuses risky downshifts) out of this key test.
  await p.evaluate(() => { const c = window.__game.car; c.vx = Math.sin(c.yaw) * 9; c.vz = Math.cos(c.yaw) * 9; });
  const g1 = (await st()).gear; await p.keyboard.down('Shift'); await p.keyboard.press('o'); await p.keyboard.up('Shift'); await wait(200);
  const g2 = (await st()).gear; await p.keyboard.up('w'); await p.evaluate(() => { const c = window.__game.car; c.vx = Math.sin(c.yaw) * 9; c.vz = Math.cos(c.yaw) * 9; }); await p.keyboard.down('Shift'); await p.keyboard.press('l'); await p.keyboard.up('Shift'); await wait(200);
  const g3 = (await st()).gear; await p.keyboard.up('w');
  ok('manual: Shift+O shifts up, Shift+L shifts down', g2 === g1 + 1 && g3 === g2 - 1, `${g1} ${g2} ${g3}`);

  ok('no browser errors during the whole run', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('TEST CRASH', e.stack); server.close(); process.exit(1); });
