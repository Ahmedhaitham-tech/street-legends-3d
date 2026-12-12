// Can a car (about 2 m wide) get from the street to every pump? Grid search on the real colliders.
import { buildWorld, lineAt, HALF } from '../src/game/world';
const w = buildWorld(2024);
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
ok(w.stations.length >= 3, 'at least 3 stations');
const R = 1.1, CELL = 0.5;
const blocked = (x: number, z: number) =>
  w.colliders.boxes.some((b) => (b.y0 ?? 0) < 1.4 && b.h > 0.6 && x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R) ||
  w.colliders.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + R);
for (const s of w.stations) {
  // start on the road just outside the block, walk over the grid
  const sx = s.x, x0 = s.x - 45, x1 = s.x + 45, z0 = s.z - 50, z1 = s.z + 50;
  const key = (i: number, j: number) => i * 4096 + j;
  const start: [number, number] = [Math.round((s.x - 0) / CELL), Math.round((s.z - 48) / CELL)];
  // start point: the middle of the road north (low z) of the block
  const roadZ = s.z - 4 - 40 - 6;
  const seen = new Set<number>(); const q: [number, number][] = [];
  const st: [number, number] = [Math.round(sx / CELL), Math.round(roadZ / CELL)];
  ok(!blocked(sx, roadZ), `${s.name}: start on the road is free`);
  q.push(st); seen.add(key(st[0], st[1]));
  while (q.length) {
    const [i, j] = q.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, x = a * CELL, z = b * CELL;
      if (x < x0 || x > x1 || z < z0 || z > z1 || seen.has(key(a, b)) || blocked(x, z)) continue;
      seen.add(key(a, b)); q.push([a, b]);
    }
  }
  for (const p of s.pumps) {
    // a parking spot 2.6 m to the side of the pump
    const sp = [p.x - 2.6, p.z], sp2 = [p.x + 2.6, p.z];
    const reach = [sp, sp2].some(([x, z]) => seen.has(key(Math.round(x / CELL), Math.round(z / CELL))));
    ok(reach, `${s.name}: a car can reach the pump at ${p.x.toFixed(0)},${p.z.toFixed(0)}`);
  }
}
console.log(`stations: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
