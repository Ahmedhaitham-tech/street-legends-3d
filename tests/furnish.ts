// Interiors: every shop is furnished, the keeper and the service spot are in the room and can be reached on foot.
import { buildWorld } from '../src/game/world';
import { floorColor } from '../src/game/furnish';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; if (!c || x) console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const w = buildWorld();
const types = new Set(w.doors.map((d) => d.type));
ok('many kinds of place exist', types.size >= 8, [...types].join(','));
let inRoom = 0, free = 0, reach = 0, wall = 0;
for (const d of w.doors) {
  const r = d.room, inside = (p: { x: number; z: number }) => p.x > r.x0 + 0.3 && p.x < r.x1 - 0.3 && p.z > r.z0 + 0.3 && p.z < r.z1 - 0.3;
  if (inside(d.keeper) && inside(d.serve)) inRoom++;
  // grid search on the ground floor: obstacles are anything solid within walking height
  const G = 0.4, nxC = Math.ceil((r.x1 - r.x0) / G), nzC = Math.ceil((r.z1 - r.z0) / G);
  const boxes = w.colliders.boxes.filter((b) => b.x1 > r.x0 && b.x0 < r.x1 && b.z1 > r.z0 && b.z0 < r.z1 && (b.y0 ?? 0) < 1.4 && b.h > 0.6 && b !== d.box);
  const circles = w.colliders.circles.filter((c) => c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1);
  const stairs = w.colliders.interiors.find((i) => i.room.x0 === r.x0 && i.room.z0 === r.z0);
  const blocked = (x: number, z: number) => {
    const m = 0.3;
    for (const b of boxes) if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return true;
    for (const c of circles) if (Math.hypot(x - c.x, z - c.z) < c.r + m) return true;
    return false;
  };
  const cell = (x: number, z: number) => [Math.floor((x - r.x0) / G), Math.floor((z - r.z0) / G)];
  const [sx0, sz0] = cell(d.serve.x, d.serve.z);
  if (!blocked(d.serve.x, d.serve.z)) free++;
  // start just inside the door
  const sx = d.x - d.nx * 1.6, sz = d.z - d.nz * 1.6;
  const seen = new Uint8Array(nxC * nzC), q: number[] = [];
  const [a, bq] = cell(sx, sz);
  q.push(a, bq); seen[a + bq * nxC] = 1;
  let found = false;
  while (q.length && !found) {
    const cx = q.shift()!, cz = q.shift()!;
    if (Math.abs(cx - sx0) <= 1 && Math.abs(cz - sz0) <= 1) { found = true; break; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= nxC || nz >= nzC || seen[nx + nz * nxC]) continue;
      const x = r.x0 + (nx + 0.5) * G, z = r.z0 + (nz + 0.5) * G;
      if (blocked(x, z)) continue;
      seen[nx + nz * nxC] = 1; q.push(nx, nz);
    }
  }
  if (found) reach++; else console.log('unreachable service spot:', d.name, d.type);
  if (stairs) wall++;
}
const N = w.doors.length;
ok('keepers and service spots are inside the rooms', inRoom === N, `${inRoom}/${N}`);
ok('service spots are not inside furniture', free === N, `${free}/${N}`);
ok('you can walk from the door to the service spot', reach === N, `${reach}/${N}`);
ok('floor colours exist', floorColor('pizza').length === 3);
let verts = 0; for (const m of w.meshes ?? []) verts += (m as { count?: number }).count ?? 0;
console.log('world vertices', verts, 'boxes', w.colliders.boxes.length);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
