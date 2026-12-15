import { buildWorld, groundHeight, raised } from '../src/game/world';
buildWorld(2024);
let fail = 0; const ok = (n: string, c: boolean) => { if (!c) { fail++; console.log('FAIL', n); } };
ok('bumps registered', raised.length > 20 && raised.length < 200);
// first x-axis road segment at i=0,j=0: x=-300, bump centre at -300+9+27 = -264
ok('bump top', Math.abs(groundHeight(-264, -300) - 0.1) < 1e-9);
ok('bump slope', Math.abs(groundHeight(-264.7, -300) - 0.05) < 1e-9);
ok('flat road beside', groundHeight(-250, -300) === 0);
console.log(`bumps: ${fail ? 'FAILED' : 'passed'} (${raised.length} strips)`);
