// Console error sweep: plays through menus and features, reports every console error/warning and page error.
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const bad = [];
  for (const [name, ctxOpts] of [['desktop', { viewport: { width: 1000, height: 560 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
    const p = await (await b.newContext(ctxOpts)).newPage();
    p.on('pageerror', (e) => bad.push(`${name} pageerror: ${e.message}`));
    p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.push(`${name} console.${m.type()}: ${m.text()}`); });
    p.on('requestfailed', (r) => bad.push(`${name} requestfailed: ${r.url()}`));
    await p.addInitScript(() => localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'normal', people: 'few', police: true } })));
    await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
    await p.click('#play'); await p.waitForSelector('.hud'); await p.waitForTimeout(1500);
    await p.evaluate(() => { const G = window.__game; G.cam.mode = 2; G.save.settings.mirrors = 'all'; });
    for (const k of ['KeyW', 'KeyH', 'KeyC', 'KeyM', 'KeyF', 'KeyR']) { await p.keyboard.press(k); await p.waitForTimeout(250); }
    await p.keyboard.press('KeyP'); await p.waitForTimeout(300); await p.keyboard.press('KeyP');
    await p.evaluate(() => { const G = window.__game, d = G.doors.list[0]; G.car.x = d.x + d.nx * 6; G.car.z = d.z + d.nz * 6; G.cam.mode = 0; });
    await p.keyboard.press('KeyF'); await p.waitForTimeout(3000);
    await p.evaluate(() => { const G = window.__game; G.jobs.setMode('taxi'); });
    await p.waitForTimeout(8000);
    await p.keyboard.press('KeyY'); await p.waitForTimeout(500);
    await p.evaluate(() => { const G = window.__game; G.police.crime?.(60); });
    await p.waitForTimeout(3000);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.keyboard.press('Escape');
    console.log(name, 'ok, frames running:', await p.evaluate(() => typeof window.__game.time === 'number' && window.__game.time > 3));
  }
  console.log(bad.length ? 'PROBLEMS:\n' + [...new Set(bad)].join('\n') : 'NO console errors, warnings, failed requests or page errors');
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
