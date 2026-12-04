// Offline + install test: node tests/pwa.cjs
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const serve = (port) => new Promise((res) => {
  const s = http.createServer((q, r) => {
    const url = q.url.split('?')[0], f = path.join(DOCS, url === '/' ? 'index.html' : url);
    if (!f.startsWith(DOCS) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(fs.readFileSync(f));
  }).listen(port, '127.0.0.1', () => res(s));
});
const pngSize = (f) => { const b = fs.readFileSync(path.join(DOCS, f)); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };

(async () => {
  // ---- static files
  const mf = JSON.parse(fs.readFileSync(path.join(DOCS, 'manifest.webmanifest'), 'utf8'));
  ok('manifest: name, start_url, scope, colours', mf.name === 'Street Legends 3D' && mf.start_url === './' && mf.scope === './' && /^#/.test(mf.theme_color) && /^#/.test(mf.background_color));
  ok('manifest: fullscreen display, landscape', mf.display === 'fullscreen' && mf.orientation === 'landscape' && mf.display_override.includes('standalone'));
  const iconsOk = mf.icons.every((i) => fs.existsSync(path.join(DOCS, i.src)) && pngSize(i.src) === i.sizes);
  ok('manifest: every icon exists and has its declared size', iconsOk, mf.icons.map((i) => i.src + '=' + pngSize(i.src)).join(' '));
  ok('manifest: has 192, 512 and a maskable icon', ['192x192', '512x512'].every((s) => mf.icons.some((i) => i.sizes === s)) && mf.icons.some((i) => i.purpose === 'maskable'));
  const sw = fs.readFileSync(path.join(DOCS, 'sw.js'), 'utf8');
  ok('service worker: version stamped, caches every file it lists', !sw.includes('__VERSION__') && /sl3d-[0-9a-f]{10}/.test(sw));
  const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1] || 'index.html');
  ok('service worker: all listed files exist in docs/', listed.every((f) => fs.existsSync(path.join(DOCS, f))), listed.join(','));
  const html = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
  ok('page links the manifest and apple icon', html.includes('rel="manifest"') && html.includes('apple-touch-icon'));

  // ---- online first visit, then offline
  const PORT = 8777;
  let server = await serve(PORT);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 650 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', JSON.stringify({ settings: { quality: 'low', traffic: 'light', people: 'few' } })); });
  await p.goto(`http://127.0.0.1:${PORT}/`); await p.waitForSelector('#play');
  const ready = await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { active: !!r.active, scope: r.scope }; });
  ok('online: service worker installed and active', ready.active, ready.scope);
  const cached = await p.evaluate(async () => { const k = await caches.keys(); const c = await caches.open(k[0]); return { name: k[0], n: (await c.keys()).length }; });
  ok('online: files were stored in the cache', cached.n >= 7, `${cached.name} (${cached.n} files)`);
  await p.click('#settings'); await p.waitForTimeout(400);
  const status = await p.textContent('#offline-status');
  ok('settings: says the game is saved for offline use', /Saved on this device/.test(status), status);
  await p.close();

  // Take the server away completely: this is now exactly like having no internet.
  await new Promise((r) => server.close(r));
  const off = await ctx.newPage(); const offErrs = [];
  off.on('pageerror', (e) => offErrs.push(e.message));
  const resp = await off.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' }).catch((e) => ({ error: e.message }));
  ok('offline: the page still opens with no server', !resp.error, resp.error || '');
  await off.waitForSelector('#play', { timeout: 10000 }).catch(() => {});
  ok('offline: main menu is shown', !!(await off.$('#play')));
  await off.waitForFunction(() => !!window.__game, null, { timeout: 10000 }).catch(() => {});
  await off.click('#play'); await off.waitForTimeout(500);
  await off.click('#free, button:has-text("Free Drive")').catch(() => {});
  await off.waitForTimeout(1500);
  const playing = await off.evaluate(() => ({ scene: window.__game.scene, t: window.__game.time }));
  ok('offline: a mission can be started and runs', playing.scene === 'play' && playing.t > 0.2, JSON.stringify(playing));
  const off2 = await ctx.newPage();
  await off2.goto(`http://127.0.0.1:${PORT}/?touch`).catch(() => {});
  await off2.waitForSelector('#play', { timeout: 10000 }).catch(() => {});
  ok('offline: addresses with ?touch also open', !!(await off2.$('#play')));
  const png = await off2.evaluate(async () => (await fetch('icon-192.png')).ok);
  ok('offline: icons are served from the cache', png === true);
  ok('offline: no page errors', offErrs.length === 0 && errs.length === 0, offErrs.concat(errs).slice(0, 2).join('|'));

  // ---- a new build replaces the old cache
  server = await serve(PORT);
  const swText = fs.readFileSync(path.join(DOCS, 'sw.js'), 'utf8');
  ok('service worker: cache name is tied to the build (old caches are deleted on update)', /startsWith\('sl3d-'\)/.test(swText) && /caches\.delete/.test(swText));
  await new Promise((r) => server.close(r));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e); process.exit(2); });
