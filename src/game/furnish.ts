// Furniture for the shops and garages you can walk into: every kind of place has its own look and props.
// Everything is boxes and cylinders. Positions are (u, v): u along the walls from the room centre, v inward from the door wall.
import { MeshBuilder, MAT, hex } from '../engine/mesh';
import { Vec3 } from '../engine/math';
import { addSign } from './brands';
import type { Colliders } from './world';

interface Rect { x0: number; z0: number; x1: number; z1: number }

export interface FurnishCtx {
  b: MeshBuilder;
  col: Colliders;
  type: string;
  color: Vec3;
  name: string;
  Wu: number;
  Dv: number;
  /** Plan position of (u, v). */
  pt: (u: number, v: number) => [number, number];
  rect: (uA: number, uB: number, vA: number, vB: number) => Rect;
  floorY: number;
  ceilY: number;
  /** Direction from the back wall towards the door (a unit axis vector). */
  nx: number;
  nz: number;
  /** Where the door is (u of its centre) and how wide it is. */
  off: number;
  gw: number;
  rnd: () => number;
}

export interface Furnished {
  /** The person behind the counter, in plan, facing the door. */
  keeper: { x: number; z: number; yaw: number };
  /** Where the customer stands to be served. */
  serve: { x: number; z: number };
}

const h = hex;
const mix = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

export const floorColor = (type: string): Vec3 => hex((FLOORS[type] ?? FLOORS.market)[0]);

const FLOORS: { [t: string]: [string, string] } = {
  pizza: ['#d9d2c3', '#a8332a'], burger: ['#2d3038', '#e8e2d4'], coffee: ['#6b4a34', '#8a6446'], bakery: ['#f1e4c8', '#e1c58f'],
  pharmacy: ['#e8efec', '#bfd8cd'], market: ['#cfcfca', '#a9aca6'], kebab: ['#b98a58', '#8d6137'], flowers: ['#d8e5cf', '#b6cfa8'],
  books: ['#5b4333', '#7a5a43'], tech: ['#1d2230', '#2c3347'], garage: ['#6f6e70', '#5d5c5f'],
};
const GOODS: { [t: string]: string[] } = {
  pizza: ['#d94b3d', '#f2c230', '#f5f1e8'], burger: ['#e9833a', '#d94b3d', '#f2c230'], coffee: ['#3d2a1d', '#c98a4b', '#f5f1e8'],
  bakery: ['#e0a458', '#c98a4b', '#f2d49b'], pharmacy: ['#f5f5f2', '#2e9b62', '#43b5c9'], market: ['#d94b3d', '#2e9b62', '#f2c230', '#2f6fd6', '#f5f1e8'],
  kebab: ['#8a4a2a', '#d94b3d', '#f2c230'], flowers: ['#d96a9a', '#f2c230', '#8a4fd1', '#f5f1e8'], books: ['#a33b4f', '#2f6fd6', '#2e9b62', '#f2c230', '#8a4fd1', '#e9833a'],
  tech: ['#27e0ff', '#f5f1e8', '#2b2f3a'], garage: ['#d94b3d', '#2b2f3a', '#f2c230'],
};

export function furnish(c: FurnishCtx): Furnished {
  const { b, col, Wu, Dv, pt, rect, floorY, ceilY } = c;
  const W2 = Wu / 2;
  const goods = (GOODS[c.type] ?? GOODS.market).map(h);
  const pick = <T,>(a: T[]) => a[Math.floor(c.rnd() * a.length)];
  const yaw = Math.atan2(c.nx, c.nz);

  // The stairs sit in the back left corner; the doorway needs a clear path in.
  const onStairs = (uA: number, uB: number, vA: number, vB: number) => uA < -W2 + 6.7 && vB > Dv - 11.5;
  const onDoor = (uA: number, uB: number, vA: number) => uB > c.off - c.gw / 2 - 1 && uA < c.off + c.gw / 2 + 1 && vA < 5.5;

  const deco = (uA: number, uB: number, vA: number, vB: number, y0: number, y1: number, color: Vec3, mat: number = MAT.MATTE) => {
    if (onStairs(uA, uB, vA, vB)) return false;
    const q = rect(uA, uB, vA, vB);
    b.box((q.x0 + q.x1) / 2, (y0 + y1) / 2, (q.z0 + q.z1) / 2, q.x1 - q.x0, y1 - y0, q.z1 - q.z0, color, mat);
    return true;
  };
  const solid = (uA: number, uB: number, vA: number, vB: number, y1: number, color: Vec3, mat: number = MAT.MATTE) => {
    if (onStairs(uA, uB, vA, vB) || onDoor(uA, uB, vA)) return false;
    const q = rect(uA, uB, vA, vB);
    b.box((q.x0 + q.x1) / 2, floorY + y1 / 2, (q.z0 + q.z1) / 2, q.x1 - q.x0, y1, q.z1 - q.z0, color, mat);
    col.addBox({ ...q, h: floorY + y1 });
    return true;
  };
  const post = (u: number, v: number, r: number, y1: number, color: Vec3, solidCircle = true, mat: number = MAT.MATTE) => {
    if (onStairs(u - r, u + r, v - r, v + r) || onDoor(u - r, u + r, v - r)) return;
    const [x, z] = pt(u, v);
    b.cylinder(x, floorY, z, r, r, y1, 10, color, mat);
    if (solidCircle) col.addCircle({ x, z, r: r + 0.05 });
  };
  /** A shelf unit with goods on its aisle side: rows of coloured boxes. */
  const shelf = (uA: number, uB: number, vA: number, vB: number, hgt: number, rows = 3, palette: Vec3[] = goods, front = -1) => {
    if (!solid(uA, uB, vA, vB, hgt, h('#4a4f5c'))) return;
    const face = front < 0 ? vA - 0.12 : vB + 0.02;
    for (let r = 0; r < rows; r++) {
      const y0 = 0.25 + r * ((hgt - 0.4) / rows);
      for (let u = uA + 0.1; u < uB - 0.5; ) {
        const len = Math.min(0.6 + c.rnd() * 1.2, uB - 0.1 - u);
        deco(u, u + len, face, face + 0.1, y0, y0 + (hgt - 0.4) / rows - 0.12, pick(palette));
        u += len + 0.1;
      }
    }
  };
  const table = (u: number, v: number, top: Vec3, stools = 3, seat: Vec3 = mix(c.color, 0.7)) => {
    post(u, v, 0.1, 0.72, h('#2b2f3a'), false);
    if (onStairs(u - 0.7, u + 0.7, v - 0.7, v + 0.7) || onDoor(u - 0.7, u + 0.7, v - 0.7)) return;
    const [x, z] = pt(u, v);
    b.cylinder(x, floorY + 0.72, z, 0.62, 0.62, 0.07, 12, top, MAT.MATTE);
    col.addCircle({ x, z, r: 0.65 });
    for (let i = 0; i < stools; i++) {
      const a = (i / stools) * Math.PI * 2 + 0.4;
      b.cylinder(x + Math.cos(a) * 1.0, floorY, z + Math.sin(a) * 1.0, 0.2, 0.2, 0.5, 8, seat, MAT.MATTE);
    }
  };
  const glowBox = (uA: number, uB: number, vA: number, vB: number, y0: number, y1: number, color: Vec3) => deco(uA, uB, vA, vB, y0, y1, color, MAT.GLOW);
  const sign = (u: number, y: number, v: number, text: string, px: number, color: Vec3, face = 1) => {
    const [x, z] = pt(u, v);
    // face = 1: facing the door (we are on the back wall); the side walls are handled by the caller.
    addSign(b, { x, y, z, nx: c.nx * face, nz: c.nz * face }, text, px, color);
  };

  // ---- the look every place shares ------------------------------------------------------------
  const [f1, f2] = FLOORS[c.type] ?? FLOORS.market;
  const T = 2.5, col2 = h(f2);
  for (let i = 0; i * T < Wu; i++) for (let j = 0; j * T < Dv; j++) {
    if ((i + j) & 1) continue;
    const uA = -W2 + i * T, uB = Math.min(uA + T, W2), vA = j * T, vB = Math.min(vA + T, Dv);
    const q = rect(uA, uB, vA, vB);
    b.floor(q.x0, q.z0, q.x1, q.z1, floorY + 0.015, col2);
  }
  void f1;
  // Painted band round the walls: a dark panel below, a stripe in the shop colour on top.
  const bands: [number, number, number, number][] = [[-W2, W2, Dv - 0.05, Dv], [-W2, -W2 + 0.05, 0, Dv], [W2 - 0.05, W2, 0, Dv]];
  for (const [uA, uB, vA, vB] of bands) {
    deco(uA, uB, vA, vB, floorY, floorY + 0.9, mix(c.color, 0.28));
    deco(uA, uB, vA, vB, floorY + 0.9, floorY + 1.1, c.color);
  }
  // The name over the back wall, and a menu or poster board on each side wall.
  sign(0, 3.1, Dv - 0.02, c.name, Math.max(0.1, Math.min(0.2, (Wu - 8) / (c.name.length * 6))), c.color);
  for (const sgn of [-1, 1]) for (let v = 5; v < Dv - 2; v += 7) {
    const u = sgn * (W2 - 0.1);
    if (onStairs(u - 0.1, u + 0.1, v - 1, v + 1)) continue;
    const pc = pick([...goods, c.color]);
    deco(u - 0.03, u + 0.03, v - 0.7, v + 0.7, 1.9, 3.3, h('#15171f'));
    deco(u - 0.05, u + 0.05, v - 0.55, v + 0.55, 2.05, 3.15, pc);
    deco(u - 0.06, u + 0.06, v - 0.4, v + 0.4, 2.4, 2.6, h('#f5f1e8'));
  }
  // Hanging lamps in the shop colour.
  for (let u = -W2 + 4; u < W2 - 2; u += 7) for (let v = 4; v < Dv - 2; v += 7) {
    if (onStairs(u - 0.5, u + 0.5, v - 0.5, v + 0.5)) continue;
    deco(u - 0.03, u + 0.03, v - 0.03, v + 0.03, ceilY - 0.9, ceilY, h('#222530'));
    glowBox(u - 0.5, u + 0.5, v - 0.5, v + 0.5, ceilY - 1.1, ceilY - 0.9, mix(c.color, 0.6 + c.rnd() * 0.2).map((x) => Math.min(1, x + 0.35)) as Vec3);
  }

  // ---- counter, till and the person who works here ----------------------------------------------
  let cu = Math.min(W2 - 4.2, 3), cv = Math.max(8.5, Math.min(Dv - 8, Dv * 0.55));
  let keeper: [number, number], serve: [number, number];

  if (c.type === 'garage') {
    // Bays: two yellow lanes are drawn by the caller. A car lift, tyres, a tool wall, drums and a bench.
    const lu = W2 * 0.45, lv = Dv * 0.5;
    solid(lu - 2.2, lu - 1.9, lv - 1.5, lv - 1.2, 3.0, h('#c9a227'));
    solid(lu + 1.9, lu + 2.2, lv - 1.5, lv - 1.2, 3.0, h('#c9a227'));
    solid(lu - 2.2, lu + 2.2, lv + 1.2, lv + 1.5, 0.12, h('#2b2f3a'));
    deco(lu - 2.2, lu + 2.2, lv - 1.5, lv - 1.2, 3.0, 3.3, h('#c9a227'));
    for (let i = 0; i < 4; i++) post(-W2 + 7.5 + (i % 2) * 0.1, 3 + Math.floor(i / 2) * 0.1 + i * 0.35, 0.45, 0.28, h('#17181c'), false);
    for (let i = 0; i < 4; i++) post(W2 - 1.4, 4 + i * 1.15, 0.42, 0.34 + (i % 2) * 0.34, h('#17181c'), true);
    // pegboard tool wall on the right wall, with tool shapes
    deco(W2 - 0.07, W2 - 0.02, 6, 12, 1.2, 3.1, h('#383c48'));
    for (let v = 6.4; v < 11.8; v += 0.7) deco(W2 - 0.12, W2 - 0.07, v, v + 0.12, 1.5 + (v * 7 % 1.2), 2.3 + (v * 5 % 0.7), pick([h('#cfd3dc'), h('#d94b3d'), h('#f2c230')]));
    solid(W2 - 1.1, W2 - 0.1, 13, 15.5, 0.95, h('#d94b3d'));
    deco(W2 - 1.15, W2 - 0.05, 13, 15.5, 0.95, 1.02, h('#2b2f3a'));
    for (let i = 0; i < 3; i++) post(-W2 + 7.4 + i * 1.1, Dv - 0.9, 0.45, 0.95, pick([h('#2d5f9a'), h('#c9382d'), h('#3a3d46')]), true);
    glowBox(lu - 1.2, lu + 1.2, lv - 0.1, lv + 0.1, ceilY - 0.4, ceilY - 0.3, h('#fff3d0'));
    glowBox(0, 2.4, Dv * 0.3 - 0.1, Dv * 0.3 + 0.1, ceilY - 0.4, ceilY - 0.3, h('#fff3d0'));
    const bu = W2 * 0.2 + 2.5;
    keeper = pt(bu, Dv - 2.3); serve = pt(bu, Dv - 4.8);
  } else {
    // counter
    const cw = c.type === 'market' ? 7 : 5.5;
    cu = Math.max(-W2 + 8, Math.min(W2 - cw / 2 - 1, cu));
    solid(cu - cw / 2, cu + cw / 2, cv, cv + 1.1, 1.05, h('#5b4332'));
    deco(cu - cw / 2 - 0.1, cu + cw / 2 + 0.1, cv - 0.1, cv + 1.2, 1.05, 1.12, h('#e6dccb'));
    deco(cu - cw / 2, cu + cw / 2, cv - 0.03, cv, floorY, floorY + 1.05, mix(c.color, 0.7));
    glowBox(cu + 0.4, cu + 0.9, cv + 0.5, cv + 0.7, 1.12, 1.45, h('#7dffb0'));
    deco(cu + 0.45, cu + 0.85, cv + 0.4, cv + 0.7, 1.12, 1.2, h('#1b1d27'));
    keeper = pt(cu, cv + 1.9); serve = pt(cu, cv - 1.1);
    shelf(cu - 4, cu + 4, Dv - 1.1, Dv, 2.3, 3, goods, 1);
  }

  // ---- what makes each kind of place itself -----------------------------------------------------
  switch (c.type) {
    case 'pizza': {
      // brick oven with a fire, wooden tables with red cloths, pizza boxes on the counter
      solid(W2 - 3.6, W2 - 0.4, Dv - 2.6, Dv - 0.4, 2.1, h('#a14b34'));
      deco(W2 - 3.0, W2 - 1.0, Dv - 2.65, Dv - 2.6, 0.5, 1.3, h('#16100e'));
      glowBox(W2 - 2.8, W2 - 1.2, Dv - 2.66, Dv - 2.62, 0.55, 1.0, h('#ff6a1a'));
      deco(W2 - 3.2, W2 - 0.8, Dv - 2.0, Dv - 1.2, 2.1, 3.6, h('#7a3a28'));
      for (let i = 0; i < 4; i++) table(-W2 + 8.5 + (i % 2) * 5.5, 7 + Math.floor(i / 2) * 5, h('#d94b3d'));
      for (let i = 0; i < 3; i++) deco(cu - 2 + i * 0.25, cu - 1.4 + i * 0.25, cv + 0.3, cv + 0.9, 1.12 + i * 0.07, 1.19 + i * 0.07, h('#c9a56a'));
      break;
    }
    case 'burger': {
      // booths along the left wall, a grill behind the counter and a neon jukebox
      for (let i = 0; i < 3; i++) {
        const v = 7 + i * 4.2;
        solid(W2 - 2.4, W2 - 0.2, v, v + 2.4, 0.5, h('#c9382d'));
        deco(W2 - 0.4, W2 - 0.2, v, v + 2.4, 0.5, 1.2, h('#c9382d'));
        solid(W2 - 3.4, W2 - 2.6, v + 0.3, v + 2.1, 0.78, h('#e8e2d4'));
      }
      solid(cu - 2.5, cu + 2.5, cv + 2.0, cv + 3.0, 0.95, h('#2b2f3a'), MAT.METAL);
      glowBox(cu - 2.4, cu + 2.4, cv + 2.0, cv + 2.12, 0.96, 1.0, h('#ff5a2a'));
      solid(-W2 + 7.6, -W2 + 9.0, 3, 4, 1.7, h('#4a1f6e'));
      glowBox(-W2 + 7.7, -W2 + 8.9, 2.94, 3.0, 0.9, 1.6, h('#ff3df2'));
      for (let i = 0; i < 3; i++) table(-W2 + 12 + i * 4.5, 5.5, h('#e8e2d4'), 3, h('#c9382d'));
      break;
    }
    case 'coffee': {
      // espresso machine, sofa corner, small round tables and plants
      solid(cu - 1.2, cu + 0.2, cv + 0.25, cv + 0.95, 1.55, h('#9aa0ad'), MAT.METAL);
      glowBox(cu - 1.0, cu - 0.6, cv + 0.2, cv + 0.24, 1.2, 1.4, h('#ffb020'));
      for (let i = 0; i < 4; i++) table(-W2 + 8.5 + i * 4.2, 6.5 + (i % 2) * 3.5, h('#e6dccb'), 2, h('#8a5a3b'));
      solid(W2 - 3.2, W2 - 0.3, 6, 9, 0.5, h('#7a4a38'));
      deco(W2 - 0.7, W2 - 0.3, 6, 9, 0.5, 1.2, h('#7a4a38'));
      for (let i = 0; i < 3; i++) post(W2 - 0.9, 11 + i * 1.6, 0.35, 0.5, h('#c9a56a'), false);
      for (const pu of [W2 - 0.9, -W2 + 8]) { post(pu, 2, 0.28, 0.5, h('#b5714a'), false); deco(pu - 0.4, pu + 0.4, 1.6, 2.4, floorY + 0.5, floorY + 1.4, h('#2e8b57')); }
      break;
    }
    case 'bakery': {
      // glass cases full of bread and cakes, a wooden bread rack and a bakery oven
      for (let i = 0; i < 2; i++) {
        const u = -W2 + 9 + i * 6;
        solid(u, u + 4, 7, 8.2, 1.0, h('#f1e4c8'));
        deco(u + 0.1, u + 3.9, 7.1, 8.1, 1.0, 1.6, h('#aee3f0'), MAT.GLASS);
        for (let k = 0; k < 6; k++) deco(u + 0.25 + k * 0.6, u + 0.65 + k * 0.6, 7.3, 7.9, 1.0, 1.2 + (k % 3) * 0.08, pick(goods));
      }
      shelf(W2 - 1.2, W2 - 0.2, 5, 11, 2.2, 4, goods, 1);
      solid(W2 - 3.8, W2 - 0.5, Dv - 2.6, Dv - 0.5, 1.9, h('#4a4f5c'), MAT.METAL);
      glowBox(W2 - 3.2, W2 - 1.2, Dv - 2.65, Dv - 2.6, 0.5, 1.2, h('#ff8a1a'));
      table(-W2 + 8, Dv - 6, h('#f5f1e8'), 2);
      break;
    }
    case 'pharmacy': {
      // white shelves with medicine boxes, a big green cross, a fridge and waiting chairs
      for (let i = 0; i < 3; i++) shelf(-W2 + 8 + i * 6, -W2 + 12.5 + i * 6, 6 + (i % 2) * 2, 6.6 + (i % 2) * 2, 2.0, 3, goods);
      glowBox(W2 - 0.12, W2 - 0.06, 8.2, 8.8, 2.0, 3.6, h('#2be08a'));
      glowBox(W2 - 0.12, W2 - 0.06, 7.6, 9.4, 2.6, 3.0, h('#2be08a'));
      solid(W2 - 1.6, W2 - 0.2, 5, 7.5, 2.0, h('#dfe9ef'));
      deco(W2 - 1.62, W2 - 1.58, 5.1, 7.4, 0.3, 1.9, h('#9fe3ff'), MAT.GLASS);
      for (let i = 0; i < 3; i++) solid(-W2 + 8 + i * 0.9, -W2 + 8.6 + i * 0.9, 2.2, 2.8, 0.5, h('#2f6fd6'));
      break;
    }
    case 'market': {
      // aisles of shelves, produce crates, fridges and a checkout lane
      for (let i = 0; i < 3; i++) shelf(-W2 + 8, W2 - 3, 6 + i * 3.6, 6.7 + i * 3.6, 1.9, 3, goods);
      for (let i = 0; i < 5; i++) { solid(-W2 + 8 + i * 1.5, -W2 + 9.3 + i * 1.5, 2.2, 3.2, 0.6, h('#8a6a3d')); deco(-W2 + 8.1 + i * 1.5, -W2 + 9.2 + i * 1.5, 2.3, 3.1, 0.6, 0.78, pick([h('#d94b3d'), h('#2e9b62'), h('#f2c230'), h('#e9833a')])); }
      solid(W2 - 1.4, W2 - 0.2, 4.5, 12, 2.1, h('#dfe9ef'));
      glowBox(W2 - 1.45, W2 - 1.4, 4.7, 11.8, 0.4, 1.9, h('#7fdcff'));
      deco(W2 - 1.5, W2 - 1.45, 4.6, 11.9, 0.3, 2.0, h('#9fe3ff'), MAT.GLASS);
      for (let i = 0; i < 3; i++) post(-W2 + 7.4 + i * 0.75, 10.5, 0.28, 0.95, h('#c9382d'), false);
      break;
    }
    case 'kebab': {
      // a spinning shawarma spit with a red-hot grill behind it, low tables
      const [x, z] = pt(cu - 3.5, cv + 1.8);
      b.cylinder(x, floorY + 0.95, z, 0.28, 0.42, 1.3, 10, h('#8a4a2a'), MAT.MATTE);
      b.cylinder(x, floorY + 0.95, z, 0.04, 0.04, 1.6, 6, h('#cfd3dc'), MAT.METAL);
      col.addCircle({ x, z, r: 0.5 });
      glowBox(cu - 4.1, cu - 2.9, cv + 2.45, cv + 2.55, 1.0, 2.2, h('#ff4a1a'));
      for (let i = 0; i < 4; i++) table(-W2 + 8.5 + (i % 2) * 5, 6.5 + Math.floor(i / 2) * 4.5, h('#b98a58'), 3, h('#6b3b22'));
      for (let i = 0; i < 6; i++) deco(-W2 + 8 + i * 0.5, -W2 + 8.3 + i * 0.5, Dv - 1.2, Dv - 0.9, 1.6, 1.9, pick([h('#d94b3d'), h('#f2c230'), h('#8a4a2a')]));
      break;
    }
    case 'flowers': {
      // buckets of flowers on the floor and a central display table, plants hanging from the ceiling
      for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
        const u = -W2 + 8 + i * 1.25, v = 5 + r * 1.3;
        post(u, v, 0.32, 0.55, h('#d8dde6'), false);
        deco(u - 0.3, u + 0.3, v - 0.3, v + 0.3, floorY + 0.55, floorY + 1.0, pick(goods));
      }
      solid(-3, 3, cv - 5, cv - 3.5, 0.85, h('#8a6a3d'));
      for (let i = 0; i < 6; i++) deco(-2.8 + i, -2.1 + i, cv - 4.9, cv - 3.6, 0.85, 1.25, pick(goods));
      for (let i = 0; i < 5; i++) { const u = -W2 + 6 + i * 5; deco(u - 0.4, u + 0.4, 9 - 0.4, 9 + 0.4, ceilY - 1.2, ceilY - 0.9, h('#2e8b57')); deco(u - 0.02, u + 0.02, 9 - 0.02, 9 + 0.02, ceilY - 0.9, ceilY, h('#222530')); }
      break;
    }
    case 'books': {
      // tall shelves in rows packed with coloured books, armchairs and reading lamps
      for (let i = 0; i < 4; i++) shelf(-W2 + 8 + (i % 2) * 8, -W2 + 14 + (i % 2) * 8, 5.5 + Math.floor(i / 2) * 5, 6.2 + Math.floor(i / 2) * 5, 2.6, 5, goods);
      for (const u of [W2 - 3, W2 - 6.5]) { solid(u - 0.6, u + 0.6, 4, 5.2, 0.5, h('#7a3a2c')); deco(u - 0.6, u + 0.6, 5.0, 5.2, 0.5, 1.1, h('#7a3a2c')); post(u + 1.6, 4.2, 0.05, 1.5, h('#222530'), false); glowBox(u + 1.35, u + 1.85, 3.95, 4.45, floorY + 1.5, floorY + 1.8, h('#ffd9a0')); }
      break;
    }
    case 'tech': {
      // demo tables with glowing screens, a wall of TVs and a help desk
      for (let i = 0; i < 3; i++) {
        const u = -W2 + 8.5 + i * 5.2;
        solid(u, u + 3.4, 5.5, 6.6, 0.9, h('#d9dde6'));
        for (let k = 0; k < 3; k++) { deco(u + 0.3 + k * 1.0, u + 1.0 + k * 1.0, 5.7, 5.78, 0.9, 1.35, h('#101319')); glowBox(u + 0.34 + k * 1.0, u + 0.96 + k * 1.0, 5.66, 5.7, 0.95, 1.3, pick([h('#27e0ff'), h('#8fb3ff'), h('#ff6fb5')])); }
      }
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const u = -W2 + 8.5 + i * 3.4; deco(u, u + 3.0, Dv - 0.1, Dv - 0.06, 1.4 + j * 1.0, 2.3 + j * 1.0, h('#0e1016')); glowBox(u + 0.1, u + 2.9, Dv - 0.13, Dv - 0.09, 1.5 + j * 1.0, 2.2 + j * 1.0, pick([h('#27e0ff'), h('#6a5cff'), h('#ff3df2'), h('#3dff8a')])); }
      break;
    }
    default:
      break;
  }

  return {
    keeper: { x: keeper[0], z: keeper[1], yaw },
    serve: { x: serve[0], z: serve[1] },
  };
}
