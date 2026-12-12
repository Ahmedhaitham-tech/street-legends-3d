import { Fuel, TANK, PRICE, burnRate } from '../src/game/fuel';
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
const f = new Fuel();
ok(f.litres === TANK && !f.empty, 'starts full');
ok(burnRate(0, 0, false) > 0 && burnRate(0, 0, false) < 0.012, 'idle sips');
ok(burnRate(1, 27.8, false) > burnRate(0.3, 27.8, false), 'more throttle burns more');
ok(burnRate(1, 27.8, true) > burnRate(1, 27.8, false), 'nitro burns more');
// full throttle at 100 km/h: tank lasts 15 to 30 minutes
const mins = TANK / burnRate(1, 27.8, false) / 60;
ok(mins > 15 && mins < 30, 'tank life ' + mins.toFixed(1));
// 10 minutes of normal driving does not empty the tank
for (let i = 0; i < 600 * 10; i++) f.burn(0.1, 0.6, 15, false);
ok(f.litres > 0 && f.litres < TANK * 0.9, 'normal driving uses some, litres=' + f.litres.toFixed(1));
f.reset(0.1); f.burn(100, 1, 20, false);
ok(f.empty && f.litres === 0, 'empties and clamps at 0');
// refuel with plenty of money
f.reset(10);
let r = f.refuel(1, 1000);
ok(Math.abs(r.litres - 6) < 1e-9 && Math.abs(r.cost - 6 * PRICE) < 1e-9 && !r.full, 'one second adds 6 L');
for (let i = 0; i < 20; i++) r = f.refuel(1, 1000);
ok(f.litres === TANK && r.full, 'fills to the top and stops');
ok(f.refuel(1, 1000).litres === 0, 'full tank takes nothing');
// partial pay
f.reset(0);
r = f.refuel(1, 5);
ok(r.broke && Math.abs(r.litres - 5 / PRICE) < 1e-9 && Math.abs(r.cost - 5) < 1e-9, 'pays only what it can');
ok(f.refuel(1, 0).litres === 0, 'no money, no fuel');
console.log(`fuel: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
