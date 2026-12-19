import { Ride } from '../src/game/ride';
import { Jobs, JobEvent, streetPlaces, shopPlaces, Who } from '../src/game/jobs';
import { buildWorld } from '../src/game/world';
import { defaultSave } from '../src/game/storage';
let fails = 0;
const ok = (n: string, c: boolean, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const DT = 1 / 60;
const run = (r: Ride, secs: number, f: (t: number) => { speed: number; yawRate?: number; impact?: number; handbrake?: boolean }) => {
  const said: string[] = [];
  for (let t = 0; t < secs; t += DT) { const s = f(t); const o = r.update(DT, { speed: s.speed, yawRate: s.yawRate ?? 0, impact: s.impact ?? 0, handbrake: !!s.handbrake }); if (o) said.push(o.kind); }
  return said;
};

{ // Calm driving at 50 km/h: compliments, no complaints, comfort stays full.
  const r = new Ride(); const said = run(r, 60, () => ({ speed: 14 }));
  ok('calm driving gets a compliment', said.includes('smooth') && said.every((k) => k === 'smooth'), said.join());
  ok('calm driving keeps comfort at 100 and earns a tip', r.comfort === 100 && r.tip && r.starPenalty === 0 && r.fareFactor === 1);
}
{ // Hard braking from 20 m/s to 0 in 1 s.
  const r = new Ride(); run(r, 5, () => ({ speed: 20 }));
  const said = run(r, 2, (t) => ({ speed: Math.max(0, 20 - 20 * t) }));
  ok('hard braking is noticed', said.includes('brake'), said.join()); ok('comfort drops after hard braking', r.comfort < 100);
}
{ // Gentle braking: 14 m/s to 0 over 6 s = 2.3 m/s².
  const r = new Ride(); run(r, 3, () => ({ speed: 14 }));
  const said = run(r, 8, (t) => ({ speed: Math.max(0, 14 - 2.3 * t) }));
  ok('gentle braking is fine', !said.includes('brake') && r.comfort === 100, said.join());
}
{ // Speeding at 160 km/h for 10 s.
  const r = new Ride(); const said = run(r, 10, () => ({ speed: 44 }));
  ok('speeding makes the passenger complain', said.includes('speed'), said.join()); ok('speeding lowers comfort a lot', r.comfort < 85, String(r.comfort));
  const s2 = run(r, 10, () => ({ speed: 55 }));
  ok('extreme speed is scarier', s2.includes('speed2'), s2.join());
}
{ // Hard cornering: 60 km/h with yaw rate 0.6 rad/s -> lateral 10 m/s².
  const r = new Ride(); const said = run(r, 3, () => ({ speed: 17, yawRate: 0.6 }));
  ok('sharp corners are noticed', said.includes('corner'));
}
{ // Crash.
  const r = new Ride(); run(r, 2, () => ({ speed: 15 }));
  const said = run(r, 1, (t) => ({ speed: 15, impact: t < DT ? 12 : 0 }));
  ok('a crash scares the passenger', said.includes('crash') && r.comfort <= 85, said.join() + ' ' + r.comfort);
  ok('a crash removes the tip', !r.tip);
}
{ // Handbrake drifting.
  const r = new Ride(); const said = run(r, 3, () => ({ speed: 14, handbrake: true }));
  ok('handbrake turns are noticed', said.includes('drift'));
}
{ // Recovery: after one hard brake, 60 s of calm driving brings comfort back toward 100.
  const r = new Ride(); run(r, 3, () => ({ speed: 20 })); run(r, 2, (t) => ({ speed: Math.max(0, 20 - 20 * t) }));
  const low = r.comfort; run(r, 1, () => ({ speed: 0 })); run(r, 60, () => ({ speed: 14 }));
  ok('comfort recovers when you drive calmly', r.comfort > low && r.comfort >= 95, `${low} -> ${r.comfort}`);
}
{ // Fare and stars.
  const r = new Ride(); r.comfort = 20;
  ok('upset passenger pays less and gives fewer stars', r.fareFactor < 0.7 && r.starPenalty === 2);
  r.comfort = 50; ok('annoyed passenger loses one star', r.starPenalty === 1);
}
{ // Complaints are spaced out, not a flood.
  const r = new Ride(); const said = run(r, 6, (t) => ({ speed: 17, yawRate: 0.7 }));
  ok('complaints are rate limited', said.length <= 3, said.length + '');
}
{ // Pay: same trip, a happy rider tips and an upset one pays less and rates lower.
  const world = buildWorld(), streets = streetPlaces(), shops = shopPlaces(world.landmarks);
  const trip = (comfort: number | null) => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const ev: JobEvent[] = []; const j = new Jobs(defaultSave().work, streets, shops, (e) => ev.push(e), rnd);
    const me: Who = { x: 0, z: 0, speed: 0, onFoot: false };
    j.setMode('taxi'); for (let t = 0; t < 12; t += 0.1) j.update(0.1, me);
    j.accept(); const a = j.active!;
    for (let t = 0; t < 2; t += 0.1) j.update(0.1, { x: a.from.x, z: a.from.z, speed: 0, onFoot: false });
    for (let t = 0; t < 5 && j.active?.phase !== 'dropoff'; t += 0.1) j.update(0.1, { x: a.from.x, z: a.from.z, speed: 0, onFoot: false });
    if (comfort !== null) { const r = new Ride(); r.comfort = comfort; j.ride = r; }
    for (let t = 0; t < 2; t += 0.1) j.update(0.1, { x: a.to.x, z: a.to.z, speed: 0, onFoot: false });
    return ev.find((e) => e.type === 'paid');
  };
  const plain = trip(null), happy = trip(100), upset = trip(20);
  ok('jobs: a trip without a rider model pays as before', !!plain && !/tip/.test(plain.text));
  ok('jobs: a happy rider tips', !!happy && /tip/.test(happy.text) && happy.amount! > plain!.amount!, `${plain?.text} | ${happy?.text}`);
  ok('jobs: an upset rider pays less and gives fewer stars', !!upset && upset.amount! < plain!.amount! && upset.stars! < plain!.stars!, `${upset?.text}`);
}
console.log(`ride: ${fails ? 'FAILED' : 'passed'}`);
