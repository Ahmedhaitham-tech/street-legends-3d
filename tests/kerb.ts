// Kerbs and steps: the car tilts, loses speed, never gets stuck, and pump islands are bumps.
import { buildWorld, groundHeight, CURB, lineAt, ROAD_HW } from '../src/game/world';
import { createCar, stepCar, NO_CONTROLS } from '../src/game/physics';
import { CARS } from '../src/game/cars';
const w = buildWorld(2024);
const spec = CARS[0];
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
// Drive across the kerb into a sidewalk gap-free area at a given speed and approach angle (yaw 0 = +z).
function cross(v: number, yaw: number) {
  const zRoad = lineAt(2) + ROAD_HW - 6; // on the road just before block edge
  const c = createCar(-56, zRoad, yaw);
  c.vx = Math.sin(yaw) * v; c.vz = Math.cos(yaw) * v;
  let maxPitch = 0, maxRoll = 0, maxImp = 0, minV = v;
  for (let i = 0; i < 120 * 8; i++) {
    stepCar(c, spec, { ...NO_CONTROLS, throttle: 0.5 }, w.colliders, 1 / 120);
    maxPitch = Math.max(maxPitch, Math.abs(c.pitch)); maxRoll = Math.max(maxRoll, Math.abs(c.roll)); maxImp = Math.max(maxImp, c.impact);
    minV = Math.min(minV, Math.hypot(c.vx, c.vz));
  }
  return { c, maxPitch, maxRoll, maxImp, minV, z: c.z };
}
const fast = cross(16, 0), slow = cross(3, 0), diag = cross(8, 0.5);
ok(fast.minV < 16 * 0.8, 'a fast square hit loses speed ' + fast.minV.toFixed(1));
ok(fast.maxImp > 0.8, 'a fast hit thumps ' + fast.maxImp.toFixed(2));
ok(slow.maxImp < fast.maxImp, 'a slow climb is gentler');
ok(slow.z > lineAt(2) + ROAD_HW, 'a slow climb still gets up onto the pavement ' + slow.z.toFixed(1));
ok(fast.maxPitch > 0.01 && fast.maxPitch < 0.2, 'body tilts but stays sane ' + fast.maxPitch.toFixed(3));
ok(diag.maxRoll > 0.005, 'an angled climb rolls the body ' + diag.maxRoll.toFixed(3));
ok(Math.abs(fast.c.y - CURB) < 0.1, 'settles at kerb height ' + fast.c.y.toFixed(3));
// pump islands
const s = w.stations[0], px = s.pumps[0].x;
ok(groundHeight(px, s.z) > CURB + 0.1, 'island is raised');
ok(groundHeight(px + 3, s.z) === CURB, 'forecourt is at kerb height');
// all-finite
ok([fast, slow, diag].every((r) => Number.isFinite(r.c.x) && Number.isFinite(r.c.y)), 'no NaN');
console.log(`kerb: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
