import { buildWorld, groundHeight, raised } from '../src/game/world';
buildWorld(2024);
let fail = 0; const ok = (n: string, c: boolean) => { if (!c) { fail++; console.log('FAIL', n); } };
ok('bumps registered', raised.length > 100 && raised.length < 400);
// first x-axis road segment at i=0,j=0: x=-300, bump centre at -300+9+27 = -264
ok('bump top', Math.abs(groundHeight(-264, -300) - 0.12) < 0.003);
const e = groundHeight(-265.3, -300);
ok('ramp is a clear step', e > 0.04 && e < 0.08);
ok('abrupt edge', Math.abs(groundHeight(-265.7, -300) - groundHeight(-265.3, -300)) > 0.04);
ok('flat road beside', groundHeight(-250, -300) === 0);
console.log(`bumps: ${fail ? 'FAILED' : 'passed'} (${raised.length} strips)`);
