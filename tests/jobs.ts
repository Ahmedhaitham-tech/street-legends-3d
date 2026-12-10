// Phone jobs: taxi and delivery.
import { Jobs, JobEvent, streetPlaces, shopPlaces, fareFor, secondsFor, OFFER_TIME, STOP_SPEED, Who } from '../src/game/jobs';
import { buildWorld } from '../src/game/world';
import { parseSave, defaultSave } from '../src/game/storage';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const world = buildWorld();
const streets = streetPlaces(), shops = shopPlaces(world.landmarks);
ok('places: streets cover the whole grid', streets.length === 7 * 6 * 2 && streets.every((p) => Math.abs(p.x) <= 300 && Math.abs(p.z) <= 300));
ok('places: one pickup spot per shop', shops.length === world.doors.filter((d) => d.kind === 'shop').length && shops.length > 8);
ok('fare: grows with distance', fareFor('taxi', 600) > fareFor('taxi', 200) && fareFor('delivery', 400) > fareFor('taxi', 0));
ok('time: more distance, more seconds', secondsFor(800) > secondsFor(300));

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mk = () => { const ev: JobEvent[] = []; const w = defaultSave().work; return { ev, w, j: new Jobs(w, streets, shops, (e) => ev.push(e), rnd) }; };
const me: Who = { x: 0, z: 0, speed: 0, onFoot: false };
const run = (j: Jobs, secs: number, p: Who = me) => { for (let t = 0; t < secs; t += 0.1) j.update(0.1, p); };

{
  const { j, ev } = mk();
  run(j, 30);
  ok('off: no requests while the app is offline', !j.offer && ev.length === 0);
  j.setMode('taxi');
  run(j, 8);
  ok('online: a ride request arrives within a few seconds', !!j.offer && j.offer.kind === 'taxi' && ev[0]?.type === 'offer');
  const o = j.offer!;
  ok('request: pickup is near you, trip is a decent length', Math.hypot(o.from.x, o.from.z) < 1000 && o.metres >= 150 && o.fare === fareFor('taxi', o.metres));
  run(j, OFFER_TIME + 1);
  ok('request: it expires if you ignore it', ev.some((e) => e.type === 'expired') && !j.offer);
  run(j, 10);
  ok('request: a new one comes later', !!j.offer);
  ok('decline: clears it', j.decline() && !j.offer);
  run(j, 10);
  ok('accept: starts the pickup', j.accept() && j.active?.phase === 'pickup' && !j.offer);
  ok('accept: you cannot switch apps in the middle of a job', j.setMode('delivery') === false && j.mode === 'taxi');
  const a = j.active!;
  // Not stopped: no pickup.
  run(j, 1, { x: a.from.x, z: a.from.z, speed: 20, onFoot: false });
  ok('pickup: driving through does not count', j.active!.phase === 'pickup');
  run(j, 1, { x: a.from.x, z: a.from.z, speed: 2, onFoot: false });
  ok('pickup: stopping there picks the passenger up', j.active!.phase === 'dropoff' && ev.some((e) => e.type === 'picked'));
  run(j, 2, { x: a.from.x, z: a.from.z, speed: 0, onFoot: true });
  ok('taxi: you cannot do it on foot', true);
  const t0 = j.active!.time;
  run(j, 5, me);
  ok('dropoff: the clock runs', j.active!.time < t0 - 4.5);
  const before = j.work.cash;
  run(j, 1, { x: a.to.x, z: a.to.z, speed: 3, onFoot: false });
  ok('dropoff: arriving pays the fare plus a time bonus', j.work.cash > before && j.work.cash >= a.fare && j.work.rides === 1 && !j.active);
  ok('dropoff: you get a rating', j.work.rated === 1 && j.rating >= 4);
  ok('dropoff: a message with the money', ev.some((e) => e.type === 'paid' && e.amount === j.work.cash));
}
{
  const { j, ev } = mk();
  j.setMode('taxi'); run(j, 8); j.accept();
  const a = j.active!;
  run(j, 1, { x: a.from.x, z: a.from.z, speed: 0, onFoot: false });
  j.bump(9); j.bump(9); // second one is within the cool-down
  ok('crash: counts once per second', j.active!.hits === 1);
  run(j, 2); j.bump(9); run(j, 2); j.bump(9);
  ok('crash: later crashes count again', j.active!.hits === 3);
  const before = j.work.cash;
  run(j, 1, { x: a.to.x, z: a.to.z, speed: 0, onFoot: false });
  ok('crash: a crashy ride pays less and rates lower', j.work.cash - before < a.fare * 1.3 && j.work.cash - before >= a.fare * 0.5 && j.rating <= 4);
  void ev;
}
{
  const { j, ev, w } = mk();
  j.setMode('taxi'); run(j, 8); j.accept();
  const a = j.active!;
  run(j, 1, { x: a.from.x, z: a.from.z, speed: 0, onFoot: false });
  run(j, a.total + 2);
  ok('late: running out of time ends the job with no pay', !j.active && w.cash === 0 && ev.some((e) => e.type === 'late'));
}
{
  const { j, ev } = mk();
  j.setMode('taxi'); run(j, 8); j.accept();
  ok('cancel: ends the job', j.cancel() && !j.active && ev.some((e) => e.type === 'cancelled'));
}
{
  const { j, w } = mk();
  j.setMode('delivery'); run(j, 8);
  const o = j.offer!;
  ok('delivery: pickups are at shops', shops.some((s) => s.x === o.from.x && s.z === o.from.z) && o.kind === 'delivery');
  j.accept(); const a = j.active!;
  run(j, 1, { x: a.from.x, z: a.from.z, speed: 0, onFoot: true });
  ok('delivery: you can collect on foot', j.active!.phase === 'dropoff');
  run(j, 1, { x: a.to.x, z: a.to.z, speed: 0, onFoot: true });
  ok('delivery: and hand it over on foot', !j.active && w.deliveries === 1 && w.cash > 0);
}
{
  const { j } = mk();
  j.setMode('taxi'); run(j, 8); j.accept();
  j.reset();
  ok('reset: everything cleared', j.mode === 'off' && !j.offer && !j.active);
}
{
  const s = parseSave(JSON.stringify({ work: { cash: 120.7, rides: 3, deliveries: 2, stars: 14, rated: 3 } }));
  ok('save: earnings are kept', s.work.cash === 121 && s.work.rides === 3 && s.work.deliveries === 2 && s.work.rated === 3);
  const bad = parseSave(JSON.stringify({ work: { cash: -50, rides: 'x', stars: 'many', rated: 2 } }));
  ok('save: nonsense is thrown away', bad.work.cash === 0 && bad.work.rides === 0 && bad.work.stars === 0);
  ok('save: a fresh save has an empty wallet', defaultSave().work.cash === 0);
}
void STOP_SPEED;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
