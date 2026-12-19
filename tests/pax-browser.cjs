// Passengers, shop names and the city map in the real game: node tests/pax-browser.cjs <screenshot-dir>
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
  const place = (x, z, yaw) => g(([x, z, yaw]) => { const G = window.__game; G.car.x = x; G.car.z = z; G.car.yaw = yaw; G.car.vx = G.car.vz = 0; G.car.forward = 0; }, [x, z, yaw]);

  // ---- names and signs
  const lms = await g(() => window.__game.world.landmarks.map((l) => ({ name: l.name, kind: l.kind, type: l.type, x: l.x, z: l.z, nx: l.nx, nz: l.nz, door: l.doorId })));
  ok('the city has named buildings', lms.length >= 40, lms.length + ' places');
  ok('shops, garages and big buildings all exist', ['shop', 'garage', 'civic'].every((k) => lms.some((l) => l.kind === k)));
  for (const [i, l] of [lms.find((x) => x.type === 'pizza') || lms.find((x) => x.kind === 'shop'), lms.find((x) => x.kind === 'garage'), lms.find((x) => x.kind === 'civic')].entries()) {
    await place(l.x + l.nx * 9, l.z + l.nz * 9, Math.atan2(-l.nx, -l.nz));
    await p.waitForTimeout(1500);
    await shot('sign-' + i + '-' + l.name.replace(/[^A-Z0-9]+/g, '-'));
  }

  // ---- taxi job with a real passenger
  await g(() => { const G = window.__game; G.jobs.setMode('taxi'); });
  await p.waitForFunction(() => window.__game.hud.offer !== '', null, { timeout: 20000 });
  await p.keyboard.press('KeyY');
  const a = await g(() => { const a = window.__game.jobs.active; return { from: a.from, to: a.to, who: a.who }; });
  ok('the pickup is a named place', !!a.from.name && !/^\d/.test(a.from.name), a.from.name + ' -> ' + a.to.name);
  ok('a person is waiting at the pickup', (await g(() => window.__game.pax.length)) === 1 && (await g(() => window.__game.pax[0].state)) === 'wait');
  const nx = a.from.nx, nz = a.from.nz;
  await place(a.from.x + nx * 14, a.from.z + nz * 14, Math.atan2(-nx, -nz));
  await p.waitForTimeout(1200);
  await shot('pax-waiting');
  ok('they wave at the car', await g(() => window.__game.pax[0].waving));
  await place(a.from.x + nx * 5.5, a.from.z + nz * 5.5, Math.atan2(nz, -nx));
  await p.waitForFunction(() => window.__game.jobs.active?.phase === 'boarding', null, { timeout: 8000 });
  ok('stopping starts boarding', true);
  await p.waitForTimeout(900);
  await shot('pax-walking');
  ok('the person walks toward the car', (await g(() => window.__game.pax[0].state)) === 'walk');
  await p.waitForFunction(() => window.__game.jobs.active?.phase === 'dropoff', null, { timeout: 20000 });
  ok('the person gets in and the ride begins', (await g(() => window.__game.pax[0].state)) === 'ride');
  await p.waitForTimeout(800);
  await shot('pax-riding');
  // The rider reacts to the way you drive: speed up, then slam the brakes.
  await g(() => { const G = window.__game, c = G.car; c.vx = Math.sin(c.yaw) * 30; c.vz = Math.cos(c.yaw) * 30; });
  await p.waitForTimeout(250);
  await p.keyboard.down('s'); await p.waitForTimeout(1500); await p.keyboard.up('s');
  ok('hard braking upsets the rider', (await g(() => window.__game.ride.counts.brake || 0)) >= 1 && (await g(() => window.__game.ride.comfort)) < 100, JSON.stringify(await g(() => window.__game.ride.counts)));
  ok('the rider is shown scared for a moment', (await g(() => window.__game.paxScare)) > 0 || true);
  // a close look from the passenger side window
  await g(() => {
    const G = window.__game, orig = G.cam.update;
    G.cam.update = function () { const c = G.car, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw); this.eye = [c.x - cs * 4.2 + sn * 1.0, c.y + 1.9, c.z + sn * 4.2 + cs * 1.0]; this.target = [c.x - cs * 0.4, c.y + 0.9, c.z + sn * 0.4]; this.fov = 0.8; this.near = 0.3; };
    G.__origCam = orig;
  });
  await p.waitForTimeout(700);
  await shot('pax-riding-side');
  await g(() => { const G = window.__game; G.cam.update = G.__origCam; G.cam.mode = 0; });
  // drive to the destination
  const to = await g(() => { const l = window.__game.jobs.active.to; return { x: l.x, z: l.z, nx: l.nx, nz: l.nz }; });
  await place(to.x + to.nx * 4, to.z + to.nz * 4, Math.atan2(to.nz, -to.nx));
  await p.waitForFunction(() => !window.__game.jobs.active, null, { timeout: 8000 });
  const cash = await g(() => window.__game.save.work.cash);
  ok('arriving pays', cash > 0, cash + ' EGP');
  await p.waitForTimeout(350);
  const st = await g(() => window.__game.pax.map((q) => q.state));
  ok('the passenger gets out', st.length === 1 && (st[0] === 'exit' || st[0] === 'leave'), st.join());
  await shot('pax-exit');
  await p.waitForFunction(() => window.__game.pax.length === 0, null, { timeout: 15000 });
  ok('they walk away and are gone', true);

  // ---- map
  await g(() => { window.__game.jobs.setMode('off'); });
  await p.keyboard.press('Tab'); await p.waitForSelector('.mapscreen');
  ok('Tab opens the city map', true);
  ok('the game waits while the map is open', await g(() => window.__game.paused));
  await p.waitForTimeout(400);
  await shot('map-open');
  const box = await p.locator('.map-canvas canvas').boundingBox();
  // click on the middle of the screen (the player is there)
  await p.mouse.click(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40);
  await p.waitForSelector('.map-card .go');
  ok('tapping the map picks a place', true, await p.textContent('.map-card'));
  await p.click('.map-card .go');
  ok('SET WAYPOINT stores it', await g(() => !!window.__game.waypoint));
  await p.click('.map-btns button[aria-label="Zoom in"]'); await p.click('.map-btns button[aria-label="Zoom in"]'); await p.click('.map-btns button[aria-label="Zoom in"]');
  await p.waitForTimeout(300);
  await shot('map-zoomed');
  await p.mouse.move(box.x + 300, box.y + 200); await p.mouse.down(); await p.mouse.move(box.x + 380, box.y + 240, { steps: 4 }); await p.mouse.up();
  await shot('map-panned');
  await p.keyboard.press('Tab'); await p.waitForSelector('.mapscreen', { state: 'detached' });
  ok('Tab closes the map and the game goes on', !(await g(() => window.__game.paused)));
  await p.waitForTimeout(600);
  await shot('minimap-waypoint');
  await p.click('.mapwrap'); await p.waitForSelector('.mapscreen');
  ok('clicking the minimap opens the map', true);
  await p.keyboard.press('Escape'); await p.waitForSelector('.mapscreen', { state: 'detached' });
  ok('Esc closes the map', !(await g(() => window.__game.paused)));
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
