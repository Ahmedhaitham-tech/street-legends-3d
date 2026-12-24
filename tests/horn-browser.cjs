// Horn (separate from the headlights): node tests/horn-browser.cjs <screenshot-dir>
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const seed = JSON.stringify({ settings: { quality: 'low', traffic: 'light', people: 'off', steering: 'buttons' } });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
  await p.click('#play'); await p.waitForSelector('.hud'); await p.waitForTimeout(1200);
  const fl = () => p.evaluate(() => window.__game.flashT);
  ok('no flash before pressing H', (await fl()) === 0);
  await p.keyboard.press('KeyH');
  ok('H does not flash the headlights', (await fl()) === 0);
  const hornCount = () => p.evaluate(() => window.__game.audio.played.horn || 0);
  ok('H still sounds the horn', (await hornCount()) === 1);
  await p.keyboard.press('KeyH'); await p.waitForTimeout(300); await p.keyboard.press('KeyH');
  ok('pressing H again honks again, still no flash', (await hornCount()) === 3 && (await fl()) === 0);
  ok('no page errors', errs.length === 0);
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
