// Layout check across phone, tablet and desktop sizes: node tests/responsive.cjs <screenshot-dir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2] || '.';
const FILE = path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(fs.readFileSync(FILE)); });
const PHONES = [[320, 568], [360, 640], [390, 844], [412, 915], [430, 932], [568, 320], [640, 360], [740, 360], [844, 390], [915, 412], [932, 430]];
const TABLETS = [[768, 1024], [1024, 768], [820, 1180], [1180, 820]];
const DESKTOPS = [[1366, 768], [1920, 1080], [1280, 600], [2560, 1440]].filter(([w, h]) => !process.env.ONLY || process.env.ONLY === w + 'x' + h);
const SHOT = new Set(['360x640', '640x360', '844x390', '390x844', '768x1024', '1366x768']);
let problems = [], checks = 0;
const bad = (vp, screen, msg) => { problems.push(`${vp} ${screen}: ${msg}`); };

// Runs in the page: reports layout problems for the current screen.
const audit = () => {
  const vw = innerWidth, vh = innerHeight, res = [];
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  if (document.documentElement.scrollWidth > vw + 1) res.push(`sideways scroll (${document.documentElement.scrollWidth} > ${vw})`);
  const touch = matchMedia('(pointer: coarse)').matches;
  for (const e of document.querySelectorAll('button, input, select')) {
    if (!vis(e)) continue;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect(), name = (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName).trim().slice(0, 24);
    if (r.left < -1 || r.right > vw + 1) res.push(`"${name}" is cut off sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    if (r.top < -1 || r.bottom > vh + 1) res.push(`"${name}" cannot be scrolled into view (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    if (touch && e.tagName === 'BUTTON' && Math.min(r.width, r.height) < 30) res.push(`"${name}" is too small to tap (${Math.round(r.width)}x${Math.round(r.height)})`);
  }
  return res;
};
// Runs in the page: controls overlapping each other or the speedo, map and timer while driving.
const overlaps = () => {
  const items = [];
  const add = (sel, kind) => document.querySelectorAll(sel).forEach((e) => { const r = e.getBoundingClientRect(); if (r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden') items.push({ kind, name: sel + (e.getAttribute('aria-label') ? `[${e.getAttribute('aria-label')}]` : ''), r }); });
  add('.tbtn', 'btn'); add('.tiltwheel', 'btn'); add('.wheelbox', 'btn');
  for (const s of ['.speedo', '.mapwrap', '.hud-top', '.timer', '.objective', '.progress', '.nitro', '.gearbox', '.wanted']) add(s, 'hud');
  const res = [], seen = new Set();
  const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    if (items[i].kind === 'hud' && items[j].kind === 'hud') continue;
    const a = inter(items[i].r, items[j].r), min = Math.min(items[i].r.width * items[i].r.height, items[j].r.width * items[j].r.height);
    const key = items[i].name + '|' + items[j].name;
    if (a > Math.max(60, min * 0.04) && !seen.has(key)) { seen.add(key); res.push(`${items[i].name} overlaps ${items[j].name} (${Math.round(a)}px²)`); }
  }
  // Nothing may sit outside the screen.
  for (const it of items) if (it.r.left < -1 || it.r.right > innerWidth + 1 || it.r.top < -1 || it.r.bottom > innerHeight + 1) res.push(`${it.name} is partly off screen`);
  return res;
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = 'http://127.0.0.1:' + server.address().port + '/';
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const jsErrors = [];
  const run = async (list, touch) => {
    const ctx = await b.newContext({ viewport: { width: list[0][0], height: list[0][1] }, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => jsErrors.push(e.message));
    await p.addInitScript(() => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'off', people: 'few', transmission: 'manual' } })); Element.prototype.requestFullscreen = () => Promise.resolve(); });
    await p.goto(URL); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
    for (const [w, h] of list) {
      const vp = `${w}x${h}${touch ? (w > 700 && h > 700 ? ' tablet' : ' phone') : ' desktop'}`;
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      const shot = async (name) => { if (SHOT.has(`${w}x${h}`)) await p.screenshot({ path: `${out}/r-${w}x${h}-${name}.png` }); };
      const check = async (screen) => { checks++; for (const m of await p.evaluate(audit)) bad(vp, screen, m); };
      const tap = async (sel) => { await p.click(sel, { timeout: 20000 }).catch(() => bad(vp, 'nav', `could not click ${sel}`)); await p.waitForTimeout(350); };
      await check('main'); await shot('main');
      await tap('#modes'); await check('mode select'); await shot('select');
      await tap('#back');
      await tap('#garage'); await check('garage'); await shot('garage');
      await tap('#back');
      await tap('#settings'); await check('settings'); await shot('settings');
      await tap('#back');
      await tap('#play');
      await p.waitForFunction(() => window.__game.scene === 'play').catch(() => bad(vp, 'drive', 'free drive did not start'));
      await p.evaluate(() => document.querySelector('.rotate-hint button')?.click());
      await p.waitForTimeout(600);
      await check('driving'); await shot('driving');
      checks++; for (const m of await p.evaluate(overlaps)) bad(vp, 'driving', m);
      await p.evaluate(() => window.__game.police.setHeat(95)); await p.waitForTimeout(500);
      await check('wanted'); await shot('wanted');
      checks++; for (const m of await p.evaluate(overlaps)) bad(vp, 'wanted', m);
      await p.evaluate(() => window.__game.police.setHeat(0)); await p.waitForTimeout(200);
      await p.evaluate(() => window.__game.hooks.pauseToggle()); await p.waitForTimeout(300);
      await check('paused'); await shot('paused');
      await tap('#quit'); await p.waitForTimeout(300);
      // Result screen with a made-up result.
      await tap('#play');
      await p.waitForFunction(() => window.__game.scene === 'play').catch(() => {});
      await p.evaluate(() => { const g = window.__game; g.hooks.result({ mission: g.mission, won: true, stars: 3, time: 83.4, topSpeed: 212, distance: 2310, newBest: true, best: 83.4, hits: 2, busted: false }); });
      await p.waitForTimeout(400); await check('result'); await shot('result');
      await p.evaluate(() => document.querySelector('#quit')?.click()); await p.waitForTimeout(400);
    }
    await ctx.close();
  };
  if (!process.env.ONLY) { await run(PHONES, true); await run(TABLETS, true); }
  await run(DESKTOPS, false);
  const real = jsErrors.filter((e) => !/GPU stall|ReadPixels/.test(e));
  console.log(`${checks} screen checks across ${PHONES.length + TABLETS.length + DESKTOPS.length} sizes`);
  if (real.length) problems.push('page errors: ' + real.slice(0, 3).join(' | '));
  const uniq = [...new Set(problems)];
  uniq.forEach((m) => console.log('PROBLEM ' + m));
  console.log(uniq.length ? `\n${uniq.length} problems` : '\nno layout problems');
  await b.close(); server.close();
  process.exit(uniq.length ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e); server.close(); process.exit(2); });
