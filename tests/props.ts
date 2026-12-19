import { buildWorld, breakQueue, groupMesh } from '../src/game/world';
import { createCar, stepCar, NO_CONTROLS } from '../src/game/physics';
import { CARS } from '../src/game/cars';

const world = buildWorld();
let fails = 0;
const ok = (n: string, c: boolean, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const props = world.propGroups.flatMap((g) => g.props);
const kinds = new Map<string, number>();
for (const p of props) kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
ok('props registered', props.length > 500 && ['lamp', 'signal', 'bench', 'bin', 'hydrant', 'postbox', 'shelter'].every((k) => kinds.has(k)), JSON.stringify([...kinds]));

const spec = CARS[0];
// Drive straight at a lamp post along its row of lamps, from 20 m away, at the given speed.
function ram(kind: string, speed: number, which = 0) {
  const p = props.filter((q) => q.kind === kind && q.alive && Math.abs(q.x) < 250 && Math.abs(q.z) < 250)[which];
  // approach from the road side: pick the direction away from the nearest building = toward the road centre line
  const road = (v: number) => Math.round((v + 300) / 100) * 100 - 300;
  const dx = Math.abs(p.x - road(p.x)), dz = Math.abs(p.z - road(p.z));
  const alongX = dx < dz; // near a north-south road line: approach along x
  const sign = alongX ? Math.sign(road(p.x) - p.x) : Math.sign(road(p.z) - p.z);
  const c = alongX ? createCar(p.x + sign * 12, p.z, -sign * Math.PI / 2) : createCar(p.x, p.z + sign * 12, sign > 0 ? Math.PI : 0);
  const v = speed / 3.6;
  c.vx = Math.sin(c.yaw) * v; c.vz = Math.cos(c.yaw) * v;
  breakQueue.length = 0;
  let gone = p.alive;
  for (let i = 0; i < 480 && p.alive; i++) stepCar(c, spec, { ...NO_CONTROLS, throttle: speed > 20 ? 0.4 : 0.0 }, world.colliders, 1 / 120);
  void gone; if (process.env.DBG) console.log(kind, 'end', c.x.toFixed(1), c.z.toFixed(1), 'prop', p.x.toFixed(1), p.z.toFixed(1), 'v', Math.hypot(c.vx, c.vz).toFixed(1));
  return { p, broke: !p.alive, queued: breakQueue.length, c };
}
for (const [kind, fast, slow] of [['lamp', 70, 12], ['signal', 80, 12], ['bin', 40, 5], ['hydrant', 40, 5]] as const) {
  // A parked car can be in the way of a given prop, so try a few.
  let a = ram(kind, fast, 0);
  for (let w = 1; w < 8 && !a.broke; w++) a = ram(kind, fast, w);
  ok(`${kind} breaks when hit at ${fast} km/h`, a.broke && a.queued >= 1);
  const b = ram(kind, slow);
  ok(`${kind} survives a gentle bump at ${slow} km/h`, !b.broke);
}
// After a break there is nothing solid left, and the group mesh got smaller.
const g = world.propGroups.find((q) => q.props.some((p) => !p.alive))!;
const before = g.props.reduce((s, p) => s + p.mesh.vertices.length, 0), after = groupMesh(g).vertices.length;
ok('group mesh shrinks after a break', after < before);
const dead = g.props.find((p) => !p.alive)!;
ok('broken prop has no collider left', dead.circles.every((c) => c.r === 0) && dead.boxes.every((b) => b.x0 > 1e5));
console.log(`props: ${fails ? 'FAILED' : 'passed'}`);
