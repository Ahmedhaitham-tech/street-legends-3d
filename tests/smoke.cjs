// Browser smoke test: node tests/smoke.cjs <out-dir>
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text()));
  await p.goto('file:///home/claude/street-legends-3d/dist/street-legends-3d.html');
  await p.waitForSelector('#play');
  await p.waitForTimeout(2500);
  const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
  await shot('01-menu');
  await p.click('#modes'); await p.waitForTimeout(700); await shot('02-select');
  await p.click('#tab-race'); await p.waitForTimeout(300); await shot('03-select-race');
  await p.click('#back'); await p.click('#garage'); await p.waitForTimeout(1200); await shot('04-garage');
  await p.click('#car-apex'); await p.click('.swatch:nth-child(5)'); await p.waitForTimeout(600); await shot('05-garage-apex');
  await p.click('#save'); await p.waitForTimeout(800);
  await p.click('#settings'); await p.waitForTimeout(600); await shot('06-settings');
  await p.click('#back');
  await p.click('#play'); await p.waitForTimeout(1500);
  await p.keyboard.down('w'); await p.waitForTimeout(5000); await shot('07-driving');
  await p.keyboard.press('Escape'); await p.waitForTimeout(500); await shot('08-paused');
  console.log('errors', errs);
  await b.close();
})();
