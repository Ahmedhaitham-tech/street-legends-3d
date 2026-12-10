import { buildWorld } from '../src/game/world';
const w = buildWorld();
let bad = 0;
const names = new Map<string, number>();
for (const l of w.landmarks) {
  names.set(l.name, (names.get(l.name) ?? 0) + 1);
  if (w.colliders.blockedAt ? false : false) bad++;
}
const shops = w.landmarks.filter((l) => l.kind === 'shop').length, gar = w.landmarks.filter((l) => l.kind === 'garage').length, civ = w.landmarks.filter((l) => l.kind === 'civic').length;
console.log('landmarks', w.landmarks.length, 'shops', shops, 'garages', gar, 'civic', civ, 'doors', w.doors.length, 'dupNames', [...names.values()].filter((n) => n > 1).length);
// stand points should be outside every building and within 12 m of its building
let inside = 0, far = 0;
for (const l of w.landmarks) {
  for (const b of w.buildings) if (l.x > b.x0 && l.x < b.x1 && l.z > b.z0 && l.z < b.z1) inside++;
  const dx = Math.max(l.box.x0 - l.x, 0, l.x - l.box.x1), dz = Math.max(l.box.z0 - l.z, 0, l.z - l.box.z1);
  if (Math.hypot(dx, dz) > 12) far++;
}
console.log('standInsideBuilding', inside, 'farFromBuilding', far);
console.log(w.landmarks.slice(0, 6).map((l) => `${l.name}@${l.x.toFixed(0)},${l.z.toFixed(0)}`).join(' | '));
console.log('doors named', w.doors.every((d) => d.name && d.type));

const okc = (c: boolean, m: string) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('PASS', m); };
okc(w.landmarks.length >= 40, 'at least 40 named places');
okc(inside === 0, 'no pavement spot inside a building');
okc(far === 0, 'every pavement spot is close to its building');
okc([...names.values()].every((n) => n === 1), 'names are unique');
okc(w.doors.length === w.landmarks.filter((l) => l.doorId !== null).length, 'every door has a landmark');
