import { buildWorld, groundHeight, raised } from '../src/game/world';
buildWorld(2024);
let fail = 0; const ok = (n: string, c: boolean) => { if (!c) { fail++; console.log('FAIL', n); } };
ok('bumps registered', raised.length > 100 && raised.length < 400);
// first x-axis road segment at i=0,j=0: x=-300, bump centre at -300+9+27 = -264
ok('bump top', Math.abs(groundHeight(-264, -300) - 0.09) < 0.003);
const e = groundHeight(-265.7, -300);
ok('bump slopes down to the edge', e > 0.005 && e < 0.03);
ok('smooth profile', Math.abs(groundHeight(-264.7, -300) - groundHeight(-264.3, -300)) < 0.035);
ok('flat road beside', groundHeight(-250, -300) === 0);
console.log(`bumps: ${fail ? 'FAILED' : 'passed'} (${raised.length} strips)`);
