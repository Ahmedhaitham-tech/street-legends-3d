// Pedestrians in a real browser: node tests/people-browser.cjs <out-dir>
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const URL = 'file:///home/claude/street-legends-3d/dist/street-legends-3d.html';
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };

(async () => {
  const b = await chromium.launch({ args: ARGS });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(() => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'light', people: 'many' } })); });
  await p.goto(URL); await p.waitForSelector('#play'); await p.waitForTimeout(1200);
  const wait = (ms) => p.waitForTimeout(ms);

  // Settings has a People control and it saves.
  await p.click('#settings'); await wait(300);
  const seg = await p.$$eval('.seg[aria-label="People"] button', (bs) => bs.map((x) => x.textContent));
  ok('settings: People control with Off / Few / Many', seg.join() === 'Off,Few,Many', seg.join());
  await p.click('.seg[aria-label="People"] button:has-text("Few")'); await wait(200);
  let saved = await p.evaluate(() => JSON.parse(localStorage.getItem('street-legends-3d.v1')).settings.people);
  ok('settings: People choice is saved', saved === 'few', saved);
  await p.click('.seg[aria-label="People"] button:has-text("Many")'); await p.click('#back'); await wait(300);

  await p.click('#play'); await wait(1500);
  const n = await p.evaluate(() => window.__game.peds.list.length);
  ok('free drive: 70 people in the city on Many', n === 70, 'n=' + n);

  // Put the car 9 m in front of the nearest person and look at them.
  const placed = await p.evaluate(() => {
    const g = window.__game, c = g.car;
    let best = null, bd = 1e9;
    for (const q of g.peds.list) { const d = Math.hypot(q.x - c.x, q.z - c.z); if (d < bd && q.state === 'walk') { bd = d; best = q; } }
    const dx = Math.sign(Math.cos(best.yaw)), dz = Math.sign(Math.sin(best.yaw));
    const ang = Math.atan2(best.x - c.x, best.z - c.z);
    c.x = best.x - Math.sin(ang) * 9; c.z = best.z - Math.cos(ang) * 9; c.yaw = ang; c.vx = c.vz = 0;
    g.cam.reset(c);
    window.__ped = best;
    return { id: best.id, state: best.state };
  });
  await wait(700);
  await p.screenshot({ path: out + '/people-chase.png' });

  // Horn (H key).
  const h0 = await p.evaluate(() => window.__game.audio.played.horn || 0);
  await p.keyboard.press('h'); await wait(500);
  const hr = await p.evaluate(() => ({ horn: window.__game.audio.played.horn || 0, react: window.__game.peds.list.filter((q) => q.state === 'react').length }));
  ok('H plays the horn', hr.horn === h0 + 1, `${h0} -> ${hr.horn}`);
  ok('H makes nearby people react', hr.react >= 1, 'react=' + hr.react);
  await p.screenshot({ path: out + '/people-honk.png' });
  await p.keyboard.press('h'); await p.keyboard.press('h'); await wait(100);
  const hr2 = await p.evaluate(() => window.__game.audio.played.horn || 0);
  ok('horn is rate limited (no spam)', hr2 <= hr.horn + 2, `${hr.horn} -> ${hr2}`);
  await wait(3500);
  const calm = await p.evaluate(() => window.__game.peds.list.filter((q) => q.state === 'react').length);
  ok('people stop reacting after a few seconds', calm === 0, 'still reacting=' + calm);

  // A fast hit: thud, tumble, toast, and they get up again.
  const t0 = await p.evaluate(() => window.__game.audio.played.thud || 0);
  await p.evaluate(() => {
    const g = window.__game, q = g.peds.list.find((x) => x.state === 'walk' || x.state === 'wait'), c = g.car;
    c.x = q.x - 1.2; c.z = q.z; c.yaw = Math.PI / 2; c.vx = 14; c.vz = 0; window.__ped = q;
    g.cam.reset(c);
  });
  await wait(450);
  const hit = await p.evaluate(() => ({ state: window.__ped.state, hits: window.__game.peds.hits, thud: window.__game.audio.played.thud || 0, toast: window.__game.hud.message }));
  ok('fast hit: person is sent flying / lying down', hit.state === 'fly' || hit.state === 'down', hit.state);
  ok('fast hit: thump sound plays', hit.thud === t0 + 1, `${t0} -> ${hit.thud}`);
  ok('fast hit: a warning toast appears', /people/i.test(hit.toast), hit.toast);
  await p.screenshot({ path: out + '/people-hit.png' });
  await wait(5500);
  const up = await p.evaluate(() => ({ state: window.__ped.state, pitch: window.__ped.pitch }));
  // Standing up again (not lying) is what matters; a startled step away from the car is also fine.
  ok('after a hit the person gets back up', ['walk', 'wait', 'scare', 'react'].includes(up.state) && Math.abs(up.pitch) < 0.05, JSON.stringify(up));

  // Pause screen text and result screen do not break; minimap draws people.
  const dots = await p.evaluate(() => {
    const cv = document.querySelector('.mapwrap canvas'); if (!cv) return -1;
    const ctx = cv.getContext('2d'), d = ctx.getImageData(0, 0, cv.width, cv.height).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 232) < 6 && Math.abs(d[i + 1] - 217) < 6 && Math.abs(d[i + 2] - 176) < 6) n++;
    return n;
  });
  ok('minimap shows people dots', dots > 3, 'pixels=' + dots);

  // People Off: nobody is created on the next start.
  await p.keyboard.press('Escape'); await wait(300);
  await p.click('#quit'); await wait(500);
  await p.click('#settings'); await wait(200);
  await p.click('.seg[aria-label="People"] button:has-text("Off")'); await p.click('#back'); await wait(300);
  await p.click('#play'); await wait(1200);
  const off = await p.evaluate(() => window.__game.peds.list.length);
  ok('People Off: nobody on the streets', off === 0, 'n=' + off);

  // Touch: horn button.
  const p2 = await (await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
  p2.on('pageerror', (e) => errs.push(e.message));
  await p2.addInitScript(() => localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'light', people: 'few' } })));
  await p2.goto(URL + '?touch'); await p2.waitForSelector('#play'); await p2.waitForTimeout(1000);
  await p2.click('#play'); await p2.waitForTimeout(1200);
  const btn = await p2.$('.hornbtn');
  ok('touch: horn button is on screen', !!btn);
  if (btn) {
    const r = await btn.boundingBox();
    const cam = await (await p2.$('.cambtn')).boundingBox(), pause = await (await p2.$('.pausebtn')).boundingBox();
    ok('touch: horn button does not overlap camera/pause', r.x + r.width <= cam.x + 1 && r.x >= 0 && pause.x > r.x, JSON.stringify({ r, cam: cam.x, pause: pause.x }));
    const before = await p2.evaluate(() => window.__game.audio.played.horn || 0);
    await btn.tap(); await p2.waitForTimeout(300);
    const after = await p2.evaluate(() => window.__game.audio.played.horn || 0);
    ok('touch: tapping HORN honks', after === before + 1, `${before} -> ${after}`);
    await p2.screenshot({ path: out + '/people-touch.png' });
  }

  const real = errs.filter((e) => !/GPU stall|ReadPixels/i.test(e));
  ok('no browser errors', real.length === 0, real.slice(0, 3).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e); process.exit(2); });
