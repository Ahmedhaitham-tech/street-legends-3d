import { Passenger, toWorld, DOOR, SEAT } from '../src/game/passenger';
import { Jobs, JobEvent, Place, BOARD_TIMEOUT } from '../src/game/jobs';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

const car = { x: 10, z: 0, yaw: 0.7, speed: 0 };
// Walk, enter, ride
const p = new Passenger(18, 3, 1, 1, 1);
for (let i = 0; i < 60; i++) p.update(1 / 60, car);
ok(p.state === 'wait' && p.waving, 'waits and waves at a near car');
p.call();
let t = 0;
while (p.state !== 'ride' && t < 15) { p.update(1 / 60, car); t += 1 / 60; }
ok(p.state === 'ride', 'reaches the car and gets in');
ok(t > 1 && t < 8, 'takes a believable time to walk: ' + t.toFixed(1));
car.x += 5; car.z += 5;
p.update(1 / 60, car);
const [sx, sz] = toWorld(car, SEAT.x, SEAT.z);
ok(Math.hypot(p.x - sx, p.z - sz) < 0.01, 'rider stays on the seat while the car moves');
// Exit and leave
p.getOut(car);
for (let i = 0; i < 40; i++) p.update(1 / 60, car);
const [dx, dz] = toWorld(car, DOOR.x, DOOR.z);
ok(p.state === 'leave' || Math.hypot(p.x - dx, p.z - dz) < 0.2, 'steps out at the door');
let g = 0;
while (!p.done && g < 20) { p.update(1 / 60, car); g += 1 / 60; }
ok(p.done, 'walks away and is removed');
// Car drives away before they arrive
const q = new Passenger(18, 3, 1, 1, 1);
q.call(); q.update(0.1, car); q.recall();
for (let i = 0; i < 600; i++) q.update(1 / 60, car);
ok(q.state === 'wait' && Math.hypot(q.x - 18, q.z - 3) < 0.2, 'goes back to the pavement');

// Jobs: boarding phase
const A: Place = { x: 0, z: 0, name: 'A' }, B: Place = { x: 300, z: 0, name: 'B' }, C: Place = { x: 0, z: 300, name: 'C' };
const ev: JobEvent[] = [];
const j = new Jobs({ cash: 0, rides: 0, deliveries: 0, stars: 0, rated: 0 }, [A, B, C], [], (e) => ev.push(e), () => 0.3);
j.walkIn = true;
j.setMode('taxi');
for (let i = 0; i < 400 && !j.offer; i++) j.update(0.05, { x: 500, z: 500, speed: 0, onFoot: false });
ok(!!j.offer, 'offer comes');
j.accept();
const from = j.active!.from;
j.update(0.1, { x: from.x, z: from.z, speed: 1, onFoot: false });
ok(j.active!.phase === 'boarding', 'stopping at the pickup starts boarding');
ok(ev.some((e) => e.type === 'boarding'), 'boarding event');
j.update(0.1, { x: from.x, z: from.z, speed: 1, onFoot: false });
ok(j.active!.phase === 'boarding', 'boarding stays while the car is stopped');
j.update(0.1, { x: from.x, z: from.z, speed: 15, onFoot: false });
ok(j.active!.phase === 'pickup' && ev.some((e) => e.type === 'boardfail'), 'driving off cancels boarding');
j.update(0.1, { x: from.x, z: from.z, speed: 1, onFoot: false });
ok(j.active!.phase === 'boarding', 'back to boarding');
ok(j.board() && j.active!.phase === 'dropoff', 'board() puts them in the car');
ok(ev.some((e) => e.type === 'picked'), 'picked event');
ok(j.target()!.x === j.active!.to.x, 'target is the drop-off');
// timeout
const j2 = new Jobs({ cash: 0, rides: 0, deliveries: 0, stars: 0, rated: 0 }, [A, B, C], [], () => {}, () => 0.3);
j2.walkIn = true; j2.setMode('taxi');
for (let i = 0; i < 400 && !j2.offer; i++) j2.update(0.05, { x: 500, z: 500, speed: 0, onFoot: false });
j2.accept();
const f2 = j2.active!.from;
let t2 = 0;
for (let i = 0; i < (BOARD_TIMEOUT + 2) * 20; i++) { j2.update(0.05, { x: f2.x, z: f2.z, speed: 0, onFoot: false }); t2 += 0.05; if (j2.active && j2.active.phase === 'dropoff') break; }
ok(!!j2.active && j2.active.phase === 'dropoff' && t2 > BOARD_TIMEOUT - 1, 'a stuck boarding gives up waiting and starts the ride');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
