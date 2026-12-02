// Procedural city: pure data (meshes + colliders), no DOM or WebGL.
import { rng, Vec3, clamp } from '../engine/math';
import { MeshBuilder, MeshData, MAT, hex } from '../engine/mesh';

export const SPACING = 100;
export const LINES = 7;
export const HALF = (SPACING * (LINES - 1)) / 2;
export const ROAD_HW = 9;
export const SIDEWALK = 4;
export const LANE = 4.5;
export const CURB = 0.18;
/** Inner face of the wall that surrounds the city. */
export const BOUND = HALF + ROAD_HW + SIDEWALK;

export const lineAt = (i: number) => -HALF + i * SPACING;

export interface Box { x0: number; z0: number; x1: number; z1: number; h: number }
export interface Circle { x: number; z: number; r: number }

const CELL = 25;
export class Colliders {
  boxes: Box[] = [];
  circles: Circle[] = [];
  private grid = new Map<number, { boxes: Box[]; circles: Circle[] }>();

  private cell(ix: number, iz: number) {
    const key = (ix + 512) * 1024 + (iz + 512);
    let c = this.grid.get(key);
    if (!c) this.grid.set(key, (c = { boxes: [], circles: [] }));
    return c;
  }
  private each(x0: number, z0: number, x1: number, z1: number, fn: (c: { boxes: Box[]; circles: Circle[] }) => void) {
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++)
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) fn(this.cell(ix, iz));
  }
  addBox(b: Box) {
    this.boxes.push(b);
    this.each(b.x0, b.z0, b.x1, b.z1, (c) => c.boxes.push(b));
  }
  addCircle(o: Circle) {
    this.circles.push(o);
    this.each(o.x - o.r, o.z - o.r, o.x + o.r, o.z + o.r, (c) => c.circles.push(o));
  }
  /** Objects whose grid cells touch a square around (x,z). May contain duplicates. */
  near(x: number, z: number, r: number) {
    const boxes: Box[] = [], circles: Circle[] = [];
    this.each(x - r, z - r, x + r, z + r, (c) => {
      boxes.push(...c.boxes);
      circles.push(...c.circles);
    });
    return { boxes, circles };
  }
}

/** Height of the drivable ground at a point (sidewalks and blocks are raised). */
export function groundHeight(x: number, z: number): number {
  if (Math.abs(x) > HALF + ROAD_HW || Math.abs(z) > HALF + ROAD_HW) return CURB;
  const off = (v: number) => {
    const t = (((v + HALF) % SPACING) + SPACING) % SPACING;
    return Math.min(t, SPACING - t);
  };
  return off(x) > ROAD_HW && off(z) > ROAD_HW ? CURB : 0;
}

/** Nearest point on a road lane, used to recover a stuck car. */
export function nearestLane(x: number, z: number, yaw: number): { x: number; z: number; yaw: number } {
  const snap = (v: number) => lineAt(clamp(Math.round((v + HALF) / SPACING), 0, LINES - 1));
  const lim = HALF - 4;
  const lx = snap(x), lz = snap(z);
  if (Math.abs(x - lx) < Math.abs(z - lz)) {
    const dir = Math.cos(yaw) >= 0 ? 1 : -1;
    return { x: lx - dir * LANE, z: clamp(z, -lim, lim), yaw: dir > 0 ? 0 : Math.PI };
  }
  const dir = Math.sin(yaw) >= 0 ? 1 : -1;
  return { x: clamp(x, -lim, lim), z: lz + dir * LANE, yaw: (dir * Math.PI) / 2 };
}

export interface World {
  chunks: MeshData[];
  colliders: Colliders;
  buildings: Box[];
  parks: Box[];
}

const C = {
  asphalt: hex('#34363e'),
  line: hex('#d8d8d0'),
  yellow: hex('#e9b634'),
  walk: hex('#8d8a8c'),
  curb: hex('#b4b0ac'),
  grass: hex('#41683a'),
  path: hex('#a99a82'),
  trunk: hex('#5a3d2b'),
  leaf: [hex('#2f6b3c'), hex('#4a7f36'), hex('#2c5d46'), hex('#7a8a32')],
  pole: hex('#2a2d36'),
  lamp: hex('#ffd9a0'),
  walls: ['#b9a28c', '#8a93a8', '#c7bfb2', '#7d6a72', '#5d7488', '#a9746a', '#d2c4a8', '#6c7a78', '#9a9fb5'].map(hex),
  roof: hex('#4b4a52'),
  neon: ['#ff3d7f', '#27e0ff', '#c8ff2e', '#ff8a1f', '#9d6bff'].map(hex),
  concrete: hex('#9c9894'),
  red: hex('#d8372f'),
  white: hex('#e8e4dc'),
};

function tree(b: MeshBuilder, col: Colliders, x: number, z: number, r: () => number) {
  const h = 2 + r() * 1.2;
  const leaf = C.leaf[Math.floor(r() * C.leaf.length)];
  b.cylinder(x, CURB, z, 0.26, 0.18, h, 5, C.trunk, MAT.MATTE, false);
  const s = 1.5 + r() * 0.8;
  b.cylinder(x, CURB + h - 0.4, z, s * 0.55, s, s * 0.7, 7, leaf, MAT.MATTE, false);
  b.cylinder(x, CURB + h - 0.4 + s * 0.7, z, s, s * 0.7, s * 0.65, 7, leaf, MAT.MATTE, false);
  b.cylinder(x, CURB + h - 0.4 + s * 1.35, z, s * 0.7, 0, s * 0.8, 7, leaf);
  col.addCircle({ x, z, r: 0.45 });
}

/** Streetlight whose arm reaches toward (dx,dz). */
function lamp(b: MeshBuilder, col: Colliders, x: number, z: number, dx: number, dz: number) {
  b.cylinder(x, CURB, z, 0.17, 0.11, 7.2, 5, C.pole, MAT.METAL);
  b.box(x + dx * 1.1, 7.3, z + dz * 1.1, dx ? 2.2 : 0.14, 0.14, dz ? 2.2 : 0.14, C.pole, MAT.METAL);
  b.box(x + dx * 2.1, 7.18, z + dz * 2.1, 0.7, 0.18, 0.7, C.lamp, MAT.GLOW);
  col.addCircle({ x, z, r: 0.3 });
}

/** Traffic light facing vehicles that travel along `axis` in direction `dir`. */
function signal(b: MeshBuilder, col: Colliders, cx: number, cz: number, axis: 'x' | 'z', dir: number) {
  // Far-right corner as seen by the approaching driver; the arm hangs over their lane.
  const fx = axis === 'x' ? dir : 0, fz = axis === 'z' ? dir : 0;
  const rx = -fz, rz = fx;
  const off = ROAD_HW + 1.1;
  const px = cx + fx * off + rx * off, pz = cz + fz * off + rz * off;
  b.cylinder(px, CURB, pz, 0.2, 0.15, 6.3, 6, C.pole, MAT.METAL);
  const arm = off - LANE;
  b.box(px - (rx * arm) / 2, 6.35, pz - (rz * arm) / 2, rx ? arm : 0.16, 0.16, rz ? arm : 0.16, C.pole, MAT.METAL);
  const hx = px - rx * arm, hz = pz - rz * arm;
  b.box(hx, 5.65, hz, axis === 'z' ? 0.75 : 0.4, 1.95, axis === 'z' ? 0.4 : 0.75, C.pole);
  const base = axis === 'z' ? MAT.SIG_NS_R : MAT.SIG_EW_R;
  const lamps = [hex('#ff3322'), hex('#ffbf22'), hex('#2dff77')];
  lamps.forEach((color, i) => {
    b.box(hx - fx * 0.24, 6.27 - i * 0.62, hz - fz * 0.24, axis === 'z' ? 0.46 : 0.1, 0.46, axis === 'z' ? 0.1 : 0.46, color, base + i);
  });
  col.addCircle({ x: px, z: pz, r: 0.35 });
}

function building(b: MeshBuilder, world: World, box: Box, r: () => number) {
  const { x0, z0, x1, z1, h } = box;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const wall = C.walls[Math.floor(r() * C.walls.length)];
  const trim: Vec3 = [wall[0] * 0.55, wall[1] * 0.55, wall[2] * 0.55];
  b.box(cx, CURB + 2.2, cz, w, 4.4, d, trim);
  // Shop front glass and neon sign band.
  b.box(cx, 1.7, cz, w + 0.12, 2.4, d * 0.78, hex('#162236'), MAT.GLASS);
  b.box(cx, 1.7, cz, w * 0.78, 2.4, d + 0.12, hex('#162236'), MAT.GLASS);
  if (r() > 0.35) {
    const neon = C.neon[Math.floor(r() * C.neon.length)];
    const side = Math.floor(r() * 4);
    if (side < 2) b.box(cx, 3.6, side ? z1 + 0.1 : z0 - 0.1, w * (0.3 + r() * 0.4), 0.55, 0.16, neon, MAT.GLOW);
    else b.box(side === 2 ? x1 + 0.1 : x0 - 0.1, 3.6, cz, 0.16, 0.55, d * (0.3 + r() * 0.4), neon, MAT.GLOW);
  }
  b.box(cx, 4.55, cz, w + 0.5, 0.3, d + 0.5, trim);
  b.box(cx, CURB + (4.5 + h) / 2, cz, w, h - 4.5, d, wall, MAT.WINDOWS, C.roof);
  b.box(cx, h + 0.45, cz, w + 0.3, 0.5, d + 0.3, trim, MAT.MATTE, C.roof);
  if (h > 38 && r() > 0.4) {
    const th = 5 + r() * 12;
    b.box(cx, h + th / 2, cz, w * 0.6, th, d * 0.6, wall, MAT.WINDOWS, C.roof);
    b.cylinder(cx, h + th, cz, 0.18, 0.05, 6, 5, C.pole, MAT.METAL);
    b.box(cx, h + th + 6.1, cz, 0.35, 0.35, 0.35, C.red, MAT.GLOW);
  } else {
    for (let i = 0; i < 3; i++) b.box(cx + (r() - 0.5) * w * 0.6, h + 1.1, cz + (r() - 0.5) * d * 0.6, 1 + r() * 2, 1.2, 1 + r() * 2, trim);
  }
  world.colliders.addBox(box);
  world.buildings.push(box);
}

export function buildWorld(seed = 2024): World {
  const r = rng(seed);
  const world: World = { chunks: [], colliders: new Colliders(), buildings: [], parks: [] };
  const col = world.colliders;

  // Roads and markings, split into tiles so off-screen parts can be skipped.
  for (let i = 0; i < LINES; i++) {
    for (let j = 0; j < LINES; j++) {
      const b = new MeshBuilder();
      const x = lineAt(i), z = lineAt(j);
      b.floor(x - ROAD_HW, z - ROAD_HW, x + ROAD_HW, z + ROAD_HW, 0, C.asphalt, MAT.ASPHALT);
      const lights = (i > 0 && i < LINES - 1) || (j > 0 && j < LINES - 1);
      for (const axis of ['x', 'z'] as const) {
        if ((axis === 'x' ? i : j) >= LINES - 1) continue;
        // Draw in local (along, across) coordinates for either axis.
        const rect = (a0: number, c0: number, a1: number, c1: number, y: number, color: Vec3, mat: number = MAT.MATTE) => {
          if (axis === 'x') b.floor(x + a0, z + c0, x + a1, z + c1, y, color, mat);
          else b.floor(x + c0, z + a0, x + c1, z + a1, y, color, mat);
        };
        const start = ROAD_HW, end = SPACING - ROAD_HW;
        rect(start, -ROAD_HW, end, ROAD_HW, 0, C.asphalt, MAT.ASPHALT);
        rect(start + 6, -0.32, end - 6, -0.12, 0.035, C.yellow);
        rect(start + 6, 0.12, end - 6, 0.32, 0.035, C.yellow);
        for (const side of [-1, 1]) rect(start, side * (ROAD_HW - 0.65) - 0.09, end, side * (ROAD_HW - 0.65) + 0.09, 0.035, C.line);
        for (let k = -7.5; k <= 7.5; k += 1.9) {
          rect(start + 0.6, k - 0.45, start + 3.6, k + 0.45, 0.035, C.line);
          rect(end - 3.6, k - 0.45, end - 0.6, k + 0.45, 0.035, C.line);
        }
        // Stop lines on the lane that approaches each junction.
        const s = axis === 'x' ? 1 : -1;
        rect(start + 4.4, -s * 8.2 - (s < 0 ? 7.8 : 0), start + 5, -s * 8.2 + (s > 0 ? 7.8 : 0), 0.036, C.line);
        rect(end - 5, s * 0.4 - (s < 0 ? 7.8 : 0), end - 4.4, s * 0.4 + (s > 0 ? 7.8 : 0), 0.036, C.line);
      }
      if (lights) {
        if (j > 0) signal(b, col, x, z, 'z', 1);
        if (j < LINES - 1) signal(b, col, x, z, 'z', -1);
        if (i > 0) signal(b, col, x, z, 'x', 1);
        if (i < LINES - 1) signal(b, col, x, z, 'x', -1);
      }
      world.chunks.push(b.build());
    }
  }

  // City blocks.
  for (let i = 0; i < LINES - 1; i++) {
    for (let j = 0; j < LINES - 1; j++) {
      const b = new MeshBuilder();
      const x0 = lineAt(i) + ROAD_HW, x1 = lineAt(i + 1) - ROAD_HW;
      const z0 = lineAt(j) + ROAD_HW, z1 = lineAt(j + 1) - ROAD_HW;
      const isPark = (i === 1 && j === 1) || (i === 4 && j === 3) || (i === 2 && j === 4) || (i === 3 && j === 2);
      b.box((x0 + x1) / 2, CURB / 2, (z0 + z1) / 2, x1 - x0, CURB, z1 - z0, C.curb, MAT.MATTE, C.walk);
      const ix0 = x0 + SIDEWALK, ix1 = x1 - SIDEWALK, iz0 = z0 + SIDEWALK, iz1 = z1 - SIDEWALK;
      const mx = (ix0 + ix1) / 2, mz = (iz0 + iz1) / 2;
      for (let k = 16; k < x1 - x0 - 8; k += 25) {
        lamp(b, col, x0 + k, z0 + 0.8, 0, -1);
        lamp(b, col, x0 + k, z1 - 0.8, 0, 1);
        lamp(b, col, x0 + 0.8, z0 + k, -1, 0);
        lamp(b, col, x1 - 0.8, z0 + k, 1, 0);
        if (k + 12.5 < x1 - x0 - 6) {
          tree(b, col, x0 + k + 12.5, z0 + 2, r);
          tree(b, col, x0 + k + 12.5, z1 - 2, r);
          tree(b, col, x0 + 2, z0 + k + 12.5, r);
          tree(b, col, x1 - 2, z0 + k + 12.5, r);
        }
      }
      if (isPark) {
        world.parks.push({ x0: ix0, z0: iz0, x1: ix1, z1: iz1, h: 0 });
        b.floor(ix0, iz0, ix1, iz1, CURB + 0.03, C.grass);
        b.floor(mx - 4, iz0, mx + 4, iz1, CURB + 0.06, C.path);
        b.floor(ix0, mz - 4, ix1, mz + 4, CURB + 0.06, C.path);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 5; k++) {
          tree(b, col, mx + sx * (10 + r() * 18), mz + sz * (10 + r() * 18), r);
        }
        b.cylinder(mx, CURB, mz, 3.2, 3, 0.8, 12, C.concrete);
        b.cylinder(mx, CURB + 0.8, mz, 0.7, 0.4, 3.4, 8, C.white);
        b.cylinder(mx, CURB + 4.2, mz, 0.8, 0, 1.2, 8, C.neon[1], MAT.GLOW);
        col.addCircle({ x: mx, z: mz, r: 3.2 });
      } else {
        const downtown = 1 - Math.min(1, Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) / (HALF * 1.1));
        const split = r() < 0.2 ? 1 : 2;
        const w = (ix1 - ix0) / split, d = (iz1 - iz0) / split;
        for (let a = 0; a < split; a++) for (let c = 0; c < split; c++) {
          const m = 1.2 + r() * 2.5;
          const h = (split === 1 ? 20 : 11) + r() * 20 + downtown * downtown * 55 * r();
          building(b, world, { x0: ix0 + a * w + m, z0: iz0 + c * d + m, x1: ix0 + (a + 1) * w - m, z1: iz0 + (c + 1) * d - m, h }, r);
        }
      }
      world.chunks.push(b.build());
    }
  }

  // Boundary: sidewalk, striped barrier wall and a distant skyline on each side.
  const edge = HALF + ROAD_HW;
  for (let side = 0; side < 4; side++) {
    const b = new MeshBuilder();
    const horizontal = side < 2;
    const s = side % 2 ? -1 : 1;
    const put = (along: number, out: number, y: number, len: number, h: number, thick: number, color: Vec3, mat: number = MAT.MATTE) => {
      if (horizontal) b.box(along, y, s * out, len, h, thick, color, mat);
      else b.box(s * out, y, along, thick, h, len, color, mat);
    };
    put(0, edge + SIDEWALK / 2, CURB / 2, (BOUND + 2) * 2, CURB, SIDEWALK, C.walk);
    for (let a = -BOUND; a < BOUND; a += 6) {
      const w = Math.min(6, BOUND - a);
      put(a + w / 2, BOUND + 0.6, 0.75, w, 1.5, 1.2, Math.round(a / 6) % 2 ? C.red : C.white);
    }
    put(0, BOUND + 0.6, 1.62, BOUND * 2, 0.18, 0.5, C.neon[side % 2 ? 1 : 0], MAT.GLOW);
    for (let a = -HALF - 60; a < HALF + 60; a += 34) {
      const h = 14 + r() * 48;
      put(a + r() * 8, BOUND + 24 + r() * 26, h / 2, 18 + r() * 12, h, 16 + r() * 12, C.walls[Math.floor(r() * C.walls.length)], MAT.WINDOWS);
    }
    world.chunks.push(b.build());
  }
  col.addBox({ x0: -BOUND - 20, z0: BOUND, x1: BOUND + 20, z1: BOUND + 20, h: 1.6 });
  col.addBox({ x0: -BOUND - 20, z0: -BOUND - 20, x1: BOUND + 20, z1: -BOUND, h: 1.6 });
  col.addBox({ x0: BOUND, z0: -BOUND, x1: BOUND + 20, z1: BOUND, h: 1.6 });
  col.addBox({ x0: -BOUND - 20, z0: -BOUND, x1: -BOUND, z1: BOUND, h: 1.6 });

  const ground = new MeshBuilder();
  ground.floor(-1600, -1600, 1600, 1600, -0.25, hex('#2d3036'));
  world.chunks.push(ground.build());
  return world;
}
