// A crude autopilot drives each race to check the checkpoint routes and time limits are fair.
import { createCar, stepCar, speedKmh, Controls } from '../src/game/physics';
import { CARS } from '../src/game/cars';
import { buildWorld } from '../src/game/world';
import { MISSIONS, startMission, stepMission, stars } from '../src/game/missions';
import { wrapAngle, clamp } from '../src/engine/math';

const world = buildWorld(), STEP = 1 / 120;
let fail = 0;
for (const m of MISSIONS.filter((q) => q.mode === 'race')) for (const spec of CARS) {
  const c = createCar(m.start.x, m.start.z, m.start.yaw), p = startMission(m);
  const route = m.route!;
  let t = 0, hits = 0;
  while (p.status === 'running' && t < 240) {
    const cp = route[p.index], next = route[p.index + 1];
    const dx = cp[0] - c.x, dz = cp[1] - c.z, d = Math.hypot(dx, dz);
    const err = wrapAngle(Math.atan2(dx, dz) - c.yaw);
    // Slow for sharp turns at the upcoming checkpoint.
    let limit = 80;
    if (next) {
      const turn = Math.abs(wrapAngle(Math.atan2(next[0] - cp[0], next[1] - cp[1]) - Math.atan2(dx, dz)));
      if (turn > 0.5) limit = Math.max(16, Math.min(80, 9 + d * 0.55));
    }
    const v = Math.hypot(c.vx, c.vz);
    const ctl: Controls = {
      throttle: Math.abs(err) < 0.6 && v < limit ? 1 : 0,
      brake: v > limit + 3 || (Math.abs(err) > 0.9 && v > 12) ? 1 : 0,
      steer: clamp(err * 3, -1, 1), handbrake: false, nitro: Math.abs(err) < 0.1 && d > 80 && v < limit,
    };
    const before = c.impact;
    stepCar(c, spec, ctl, world.colliders, STEP); t += STEP;
    if (c.impact > before + 3) hits++;
    c.impact = 0;
    stepMission(p, c, speedKmh(c), STEP);
  }
  const win = p.status === 'won';
  if (!win) fail++;
  console.log(`${win ? 'PASS' : 'FAIL'} ${m.name} [${m.difficulty}] ${spec.name}: ${p.status} in ${t.toFixed(1)}s, checkpoints ${p.index}/${route.length}, time left ${p.timeLeft.toFixed(1)}s, stars ${stars(p)}, crashes ${hits}`);
}
process.exit(fail ? 1 : 0);
