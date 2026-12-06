// Police in the real game: node tests/police-browser.cjs <screenshot-dir>
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
const FILE = 'file://' + path.join(__dirname, '..', 'dist', 'street-legends-3d.html');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const seed = JSON.stringify({ settings: { quality: 'low', traffic: 'light', people: 'off', steering: 'buttons' } });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((s) => { if (!localStorage.getItem('street-legends-3d.v1')) localStorage.setItem('street-legends-3d.v1', s); }, seed);
  await p.goto(FILE); await p.waitForSelector('#play'); await p.waitForFunction(() => !!window.__game);
  const g = (f, a) => p.evaluate(f, a);
  const T = 60000;

  // --- menus
  await p.click('#modes'); await p.waitForSelector('#tab-getaway');
  await p.click('#tab-getaway'); await p.waitForTimeout(200);
  ok('menu: a Getaway tab with two missions', (await p.$$('.cards > *')).length === 2 && /Hot Pursuit|Most Wanted/.test(await p.textContent('.cards')));
  await p.click('#back'); await p.click('#settings'); await p.waitForTimeout(200);
  ok('settings: has a Police On/Off switch', /Police/.test(await p.textContent('body')));
  await p.click('#back');

  // --- free drive: crimes bring police
  await p.click('#play'); await p.waitForSelector('.hud'); await p.waitForTimeout(1200);
  ok('free drive: no police and no stars to begin with', (await g(() => window.__game.police.stars)) === 0 && (await g(() => getComputedStyle(document.querySelector('.wanted')).display)) === 'none');
  await g(() => window.__game.police.crime(35)); await p.waitForTimeout(400);
  ok('crime: one star, HUD shows it and says POLICE CHASE', (await g(() => window.__game.police.stars)) === 1 && (await g(() => document.querySelectorAll('.wanted i.on').length)) === 1 && (await g(() => window.__game.hud.objective)) === 'POLICE CHASE');
  await p.waitForFunction(() => window.__game.police.cops.length >= 2, null, { timeout: T });
  ok('chase: police cars turn up', (await g(() => window.__game.police.cops.length)) >= 2);
  await p.keyboard.press('f'); await p.waitForTimeout(250);
  ok('chase: you cannot get out of the car while wanted', (await g(() => window.__game.onFoot)) === null && /Lose the police/.test(await g(() => window.__game.hud.message)));
  await g(() => { window.__game.police.setHeat(95); });
  await p.waitForFunction(() => window.__game.police.cops.length >= 4, null, { timeout: T });
  // put the player near a cop so we get a nice picture
  await g(() => { const G = window.__game, c = G.police.cops[0].car; G.car.x = c.x - Math.sin(c.yaw) * 14; G.car.z = c.z - Math.cos(c.yaw) * 14; G.car.yaw = c.yaw; });
  await p.waitForTimeout(700);
  await g(() => { window.__game.paused = true; });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${out}/police-chase.png` });
  await g(() => { window.__game.paused = false; });
  ok('free drive: stars are 3 at high heat', (await g(() => document.querySelectorAll('.wanted i.on').length)) === 3);
  await g(() => { const G = window.__game; G.police.setHeat(0); G.police.cops.length = 0; });
  await p.waitForTimeout(300);
  ok('losing the stars hides the wanted bar', (await g(() => getComputedStyle(document.querySelector('.wanted')).display)) === 'none');
  // police switched off
  await g(() => { const G = window.__game; G.save.settings.police = false; G.applySettings(); G.police.crime(100); });
  await p.waitForTimeout(300);
  ok('police off: crimes do nothing', (await g(() => window.__game.police.stars)) === 0);
  await g(() => { const G = window.__game; G.save.settings.police = true; G.applySettings(); });

  // --- getaway: busted when you stand still
  await g(() => window.__game.start('getaway-1'));
  await p.waitForTimeout(500);
  ok('getaway: starts with two stars', (await g(() => window.__game.police.stars)) === 2);
  ok('getaway: the HUD says to escape', /ESCAPE/.test(await g(() => window.__game.hud.objective)));
  await p.waitForSelector('.dialog.result', { timeout: 120000 });
  const title = await p.textContent('.dialog.result h2');
  ok('getaway: sitting still gets you busted', /BUSTED/i.test(title), title);
  await p.screenshot({ path: `${out}/police-busted.png` });
  await p.click('#retry'); await p.waitForTimeout(800);
  ok('busted: Try Again starts the mission again', (await g(() => window.__game.mission.id)) === 'getaway-1' && (await g(() => window.__game.police.busted)) === false);

  // --- getaway: escape wins with three stars
  await p.waitForFunction(() => window.__game.countdown <= 0, null, { timeout: T });
  await g(() => window.__game.police.setHeat(0));
  await p.waitForSelector('.dialog.result', { timeout: 30000 });
  ok('getaway: losing the police wins ("You Got Away", 3 stars)', /Got Away/.test(await p.textContent('.dialog.result h2')) && (await p.$$('.dialog.result .stars i.on')).length === 3);
  await p.click('#retry'); await p.waitForTimeout(800);
  // --- getaway: surviving the time wins with two stars
  await p.waitForFunction(() => window.__game.countdown <= 0, null, { timeout: T });
  await g(() => { const G = window.__game; G.progress.timeLeft = 0.2; G.car.vx = 0; G.car.vz = 20; });
  await p.waitForSelector('.dialog.result', { timeout: 30000 });
  ok('getaway: surviving the 60 seconds wins ("You Survived", 2 stars)', /Survived/.test(await p.textContent('.dialog.result h2')) && (await p.$$('.dialog.result .stars i.on')).length === 2, await p.textContent('.dialog.result h2'));
  await p.click('#quit'); await p.waitForTimeout(500);
  await g(() => window.__game.start('free')); await p.waitForTimeout(600);
  ok('after a mission, the police are gone', (await g(() => window.__game.police.stars === 0 && window.__game.police.cops.length === 0)));
  ok('no page errors', errs.length === 0, errs.slice(0, 2).join('|'));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.stack || e.message); process.exit(2); });
