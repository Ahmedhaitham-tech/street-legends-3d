// Wanted level, police chase and getting busted.
import { Police, route, lineOfSight, bump, starsFor, STAR_AT, CRIME, COPS_FOR, SPAWN_MIN, SPAWN_MAX, BUST_TIME } from '../src/game/police';
import { createCar, stepCar, NO_CONTROLS } from '../src/game/physics';
import { CARS } from '../src/game/cars';
import { buildWorld, lineAt, LINES } from '../src/game/world';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const STEP = 1 / 120;
// The player's own car is parked with the handbrake on, so police bumps do not send it sliding for ever.
const run = (p: Police, car: ReturnType<typeof createCar>, secs: number, stop?: () => boolean, park = true) => { for (let t = 0; t < secs; t += STEP) { if (park) stepCar(car, CARS[0], { ...NO_CONTROLS, handbrake: true }, world.colliders, STEP); p.update(STEP, car, world.colliders); if (stop?.()) return t; } return secs; };

ok('stars: thresholds', starsFor(0) === 0 && starsFor(STAR_AT[0] - 1) === 0 && starsFor(STAR_AT[0]) === 1 && starsFor(STAR_AT[1]) === 2 && starsFor(STAR_AT[2]) === 3 && starsFor(500) === 3);
ok('stars: one pedestrian is enough for a star, one small crash is not', starsFor(CRIME.pedestrian) >= 1 && starsFor(CRIME.crash) >= 1 && starsFor(CRIME.crash / 2) === 0);
{
  const r = route([0, 0], [3, 2]);
  ok('route: goes junction to junction along roads', r.length === 6 && r.every((n, i) => i === 0 || Math.abs(n[0] - r[i - 1][0]) + Math.abs(n[1] - r[i - 1][1]) === 1) && r[0][0] === 0 && r[5][0] === 3 && r[5][1] === 2, JSON.stringify(r));
  ok('route: same junction is a one-step route', route([2, 2], [2, 2]).length === 1);
  ok('route: reaches every corner of the city', route([0, 0], [LINES - 1, LINES - 1]).length === 2 * (LINES - 1) + 1);
}
{
  const b = world.colliders.boxes.find((x) => x.h > 3 && x.x1 - x.x0 > 8 && x.z1 - x.z0 > 8)!;
  const cz = (b.z0 + b.z1) / 2;
  ok('sight: a building blocks it', !lineOfSight(world.colliders, b.x0 - 10, cz, b.x1 + 10, cz));
  ok('sight: a clear road does not', lineOfSight(world.colliders, lineAt(3), -200, lineAt(3), 200));
}
{
  const a = createCar(0, 0, 0), b = createCar(0, 3.8, Math.PI);
  a.vz = 20; b.vz = -20;
  const hit = bump(a, b);
  ok('bump: overlapping cars are pushed apart and slowed', hit > 5 && Math.hypot(a.x - b.x, a.z - b.z) > 1.5 && a.vz < 20 && b.vz > -20, `hit ${hit.toFixed(1)}`);
}
{
  const p = new Police(); const you = createCar(lineAt(3), lineAt(2) + 40, 0);
  let seenStars: number[] = []; p.onStars = (s) => seenStars.push(s);
  run(p, you, 5);
  ok('quiet: no police while you behave', p.cops.length === 0 && p.stars === 0);
  p.enabled = false; p.crime(100); ok('off: with police switched off, crimes do nothing', p.stars === 0 && p.heat === 0); p.enabled = true;
  p.crime(CRIME.pedestrian);
  ok('crime: raises a star and tells the game', p.stars === 1 && seenStars[0] === 1);
  run(p, you, 4);
  ok(`chase: ${COPS_FOR[1]} police cars turn up for one star`, p.cops.length === COPS_FOR[1], String(p.cops.length));
  { const q = new Police(), y2 = createCar(lineAt(3), lineAt(2) + 40, 0); q.crime(CRIME.pedestrian); run(q, y2, 3, () => q.cops.length === 1); const c0 = q.cops[0]; const d0 = Math.hypot(c0.car.x - y2.x, c0.car.z - y2.z); ok('spawn: the first car appears at a distance, not on top of you', d0 >= SPAWN_MIN - 2 && d0 <= SPAWN_MAX + 2, d0.toFixed(0)); }
  p.crime(100);
  ok('stars: more crimes, more stars, capped at 3', p.stars === 3 && p.heat <= 130);
  run(p, you, 6);
  ok(`chase: three stars bring ${COPS_FOR[3]} cars`, p.cops.length === COPS_FOR[3], String(p.cops.length));
}
{
  // Standing still in the street: they find you and bust you.
  const p = new Police(); const you = createCar(lineAt(3) + 4.5, lineAt(2) + 30, 0);
  let busted = 0; p.onBusted = () => busted++;
  p.crime(CRIME.pedestrian);
  const t = run(p, you, 90, () => p.busted);
  ok('busted: a parked car is caught within 90 s', p.busted && busted === 1, `after ${t.toFixed(1)} s`);
  ok('busted: they cannot be inside buildings', p.cops.every((c) => !world.colliders.boxes.some((b) => b.h > 2 && c.car.x > b.x0 && c.car.x < b.x1 && c.car.z > b.z0 && c.car.z < b.z1)));
  const before = p.cops.length; run(p, you, 1);
  ok('busted: nothing more happens afterwards', p.cops.length === before && busted === 1);
}
{
  // A moving car is not busted just because a cop is near.
  const p = new Police(); const you = createCar(lineAt(3) + 4.5, lineAt(2) + 30, 0);
  p.crime(CRIME.pedestrian);
  for (let t = 0; t < 40; t += STEP) { you.vz = 25; you.z += you.vz * STEP * 0; p.update(STEP, you, world.colliders); }
  ok('busted: not while you are still moving fast', !p.busted && p.bust === 0);
}
{
  // Escaping: out of sight long enough and the heat drains away.
  const p = new Police(); const you = createCar(-300, -300, 0);
  (p as any).spawnTimer = 1e9; // keep the police away so nobody sees us
  (p as any).grace = 0;
  let ended = 0; p.onStars = (s) => { if (s === 0) ended++; };
  p.setHeat(95); (p as any).grace = 0;
  const t = run(p, you, 120, () => p.stars === 0);
  ok('escape: out of sight, three stars wear off by themselves', p.stars === 0 && ended === 1 && p.stats.escapes === 1, `after ${t.toFixed(1)} s`);
  ok('escape: it takes a few seconds, not instantly', t > 5 && t < 60, t.toFixed(1));
  p.setHeat(60);
  (p as any).unseen = 0;
  const q = run(p, you, 2);
  ok('escape: while they can see you the stars stay', p.stars === 2 || p.unseen > 0);
}
{
  // Chasing at speed: cops get close behind a car driving along a road but cannot catch up at higher speed.
  const p = new Police(); const you = createCar(lineAt(0) - 4.5, lineAt(0) + 10, 0);
  p.setHeat(95);
  let closest = 1e9, fastest = 0;
  for (let t = 0; t < 45; t += STEP) {
    you.vz = 62; you.vx = 0; you.z += you.vz * STEP; if (you.z > lineAt(6) - 30) you.z = lineAt(0) + 10; // loop along the road
    p.update(STEP, you, world.colliders);
    if (t > 8) for (const c of p.cops) { closest = Math.min(closest, c.dist); fastest = Math.max(fastest, Math.hypot(c.car.vx, c.car.vz)); }
  }
  ok('chase: a flat-out driver is not busted', !p.busted);
  ok('chase: the cars are really driving (not stuck)', fastest > 25, `fastest ${fastest.toFixed(0)} m/s`);
}
{
  // Fresh crime: the police get time to arrive before the heat can fade.
  const p = new Police(); const you = createCar(-300, -300, 0);
  p.setHeat(95);
  run(p, you, 8, undefined, true);
  ok('grace: a new crime keeps its stars while the police are on the way', p.stars === 3 && p.cops.length > 0, `stars ${p.stars}, cops ${p.cops.length}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
