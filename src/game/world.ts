// Procedural city: pure data (meshes + colliders), no DOM or WebGL.
import { PITCH, SLAB, Interior, Rect, Hole, Stair } from './interior';
import { rng, Vec3, clamp } from '../engine/math';
import { parkedMesh, TRAFFIC_COLORS } from './cars';
import { MeshBuilder, MeshData, MAT, hex } from '../engine/mesh';
import { Brand, Namer, PlaceKind, addSign } from './brands';
import { textPixels } from './font';
import { furnish, floorColor } from './furnish';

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

/** `y0` (when set) is the height the box starts at; things on upper floors only block people up there. */
export interface Box { x0: number; z0: number; x1: number; z1: number; h: number; y0?: number; prop?: Prop }
export interface Circle { x: number; z: number; r: number; prop?: Prop }

/** A piece of street furniture that can be knocked over (lamp posts, traffic lights, bins, benches...). */
export interface Prop {
  kind: string;
  x: number;
  z: number;
  /** Closing speed (m/s) at which a car breaks it. Heavier things need a harder hit. */
  hard: number;
  /** Taller things fall over like a tree; short ones get thrown. */
  tall: boolean;
  mesh: MeshData;
  circles: Circle[];
  boxes: Box[];
  alive: boolean;
  group: number;
}
/** Every breakable prop of a street or block is drawn from one shared mesh that is rebuilt when one breaks. */
export interface PropGroup { props: Prop[] }

/** Hits recorded by the physics; the game turns them into falling props, sound and sparks. */
export const breakQueue: { prop: Prop; hit: number; nx: number; nz: number }[] = [];

/** Build one breakable prop into its own mesh, remember the colliders it adds, and register it in its group. */
function addProp(world: World, grp: PropGroup, kind: string, hard: number, tall: boolean, build: (b: MeshBuilder, col: Colliders) => void) {
  const pb = new MeshBuilder(), col = world.colliders;
  const c0 = col.circles.length, b0 = col.boxes.length;
  build(pb, col);
  const circles = col.circles.slice(c0), boxes = col.boxes.slice(b0);
  const at = circles[0] ?? { x: (boxes[0].x0 + boxes[0].x1) / 2, z: (boxes[0].z0 + boxes[0].z1) / 2 };
  const p: Prop = { kind, x: at.x, z: at.z, hard, tall, mesh: pb.build(), circles, boxes, alive: true, group: world.propGroups.indexOf(grp) };
  for (const c of circles) c.prop = p;
  for (const b of boxes) b.prop = p;
  grp.props.push(p);
}

/** Take a prop out of the world: no more collision, and its mesh is dropped from the group on the next rebuild. */
export function breakProp(p: Prop) {
  if (!p.alive) return;
  p.alive = false;
  for (const c of p.circles) { c.r = 0; c.prop = undefined; }
  for (const b of p.boxes) { b.x0 = b.x1 = b.z0 = b.z1 = 1e6; b.prop = undefined; }
}

/** The mesh of everything still standing in a group. */
export function groupMesh(g: PropGroup): MeshData {
  const b = new MeshBuilder();
  for (const p of g.props) if (p.alive) b.addRaw(p.mesh.vertices);
  return b.build();
}

const CELL = 25;
export class Colliders {
  boxes: Box[] = [];
  circles: Circle[] = [];
  /** Floors and stairs inside the buildings you can enter. */
  interiors: Interior[] = [];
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

/** Low raised areas you can drive or walk over (pump islands and the like). */
export const raised: { x0: number; z0: number; x1: number; z1: number; y: number }[] = [];

/** Height of the drivable ground at a point (sidewalks and blocks are raised). */
export function groundHeight(x: number, z: number): number {
  for (const r of raised) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.y;
  return baseHeight(x, z);
}

function baseHeight(x: number, z: number): number {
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

/** A door you can open: a shop door (walk in) or a roll-up garage door (drive in). */
export interface DoorSpec {
  id: number;
  kind: 'shop' | 'garage';
  /** Centre of the doorway on the wall. */
  x: number; z: number;
  /** Unit vector pointing out of the building. */
  nx: number; nz: number;
  w: number; h: number;
  /** Blocks the doorway while the door is closed. */
  box: Box;
  /** The hollow ground floor behind the door. */
  room: Box;
  /** What the shop is called (Pizza House, Turbo Garage...) and its type id. */
  name: string;
  type: string;
  /** The person who works here, and where a customer stands to be served. */
  keeper: { x: number; z: number; yaw: number };
  serve: { x: number; z: number };
}

/** A named building you can drive or walk to. (x, z) is a spot on the pavement in front of it. */
export interface Landmark {
  id: number;
  name: string;
  type: string;
  kind: PlaceKind;
  x: number; z: number;
  /** Unit vector pointing from the building towards the street. */
  nx: number; nz: number;
  /** The building footprint. */
  box: Box;
  /** The door, when you can go inside. */
  doorId: number | null;
}

export interface Station {
  id: number;
  name: string;
  /** A spot in the lane between the pump islands. */
  x: number; z: number;
  pumps: { x: number; z: number }[];
  box: Box;
}

export interface World {
  stations: Station[];
  chunks: MeshData[];
  colliders: Colliders;
  buildings: Box[];
  parks: Box[];
  doors: DoorSpec[];
  interiors: Interior[];
  landmarks: Landmark[];
  propGroups: PropGroup[];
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

interface DoorOpt { face: number; kind: 'shop' | 'garage'; bx: number; bz: number; dr: () => number; brand: Brand; blk: Box }
interface SignCtx { namer: Namer; sr: () => number; outer: number[]; blk: Box }

const NORMALS = [[0, -1], [0, 1], [-1, 0], [1, 0]];

/** A spot on the pavement 1.3 m inside the kerb in front of a wall. */
function standPoint(box: Box, blk: Box, face: number, along: number): [number, number] {
  const gap = [box.z0 - blk.z0, blk.z1 - box.z1, box.x0 - blk.x0, blk.x1 - box.x1][face];
  const [nx, nz] = NORMALS[face], k = Math.max(2, gap - 1.3);
  return face < 2 ? [along, (face ? box.z1 : box.z0) + nz * k] : [(face === 2 ? box.x0 : box.x1) + nx * k, along];
}

/** Ground floor with real walls, a doorway, and, above it, floors joined by stairs. Returns the height where the solid part of the tower starts. */
function hollowGround(b: MeshBuilder, world: World, box: Box, wall: Vec3, o: DoorOpt): number {
  const { x0, z0, x1, z1, h } = box, T = 0.5;
  const Y = (k: number) => CURB + k * PITCH;
  const TOP = Y(1) - SLAB;
  const storeys = Math.max(2, Math.min(8, Math.floor((h - CURB - 1) / PITCH)));
  const col = world.colliders, dr = o.dr;
  const shop = o.kind === 'shop';
  const gw = shop ? 2.4 : 6, gh = shop ? 3.2 : 3.5;
  const skin: Vec3 = [wall[0] * 0.8, wall[1] * 0.8, wall[2] * 0.8];
  const inner: Vec3 = [0.8, 0.78, 0.74];
  const concrete: Vec3 = [0.62, 0.61, 0.6];
  const wy = (CURB + TOP) / 2, wh = TOP - CURB;
  const seg = (ax0: number, az0: number, ax1: number, az1: number) => {
    if (ax1 - ax0 < 0.01 || az1 - az0 < 0.01) return;
    b.box((ax0 + ax1) / 2, wy, (az0 + az1) / 2, ax1 - ax0, wh, az1 - az0, skin);
    col.addBox({ x0: ax0, z0: az0, x1: ax1, z1: az1, h: TOP });
  };
  const alongX = o.face < 2;
  const [nx, nz] = NORMALS[o.face];
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const w = x1 - x0, d = z1 - z0;
  // Doorway centre: halfway between the lamps and trees on the pavement so nothing is in the way.
  const lo = (alongX ? x0 : z0) + gw / 2 + 1.5, hi = (alongX ? x1 : z1) - gw / 2 - 1.5;
  const start = alongX ? o.bx : o.bz, mid = alongX ? cx : cz;
  let uc = mid, bd = Infinity;
  for (let j = -6; j <= 6; j++) {
    const m = start + 16 + 6.25 + 12.5 * j;
    if (m >= lo && m <= hi && Math.abs(m - mid) < bd) { bd = Math.abs(m - mid); uc = m; }
  }
  const face = [
    { p0: z0, p1: z0 + T }, { p0: z1 - T, p1: z1 }, { p0: x0, p1: x0 + T }, { p0: x1 - T, p1: x1 },
  ];
  for (let f = 0; f < 4; f++) {
    const { p0, p1 } = face[f];
    const ax = f < 2;
    const a0 = ax ? x0 : z0 + T, a1 = ax ? x1 : z1 - T;
    if (f === o.face) {
      const g0 = uc - gw / 2, g1 = uc + gw / 2;
      if (ax) { seg(a0, p0, g0, p1); seg(g1, p0, a1, p1); } else { seg(p0, a0, p1, g0); seg(p0, g1, p1, a1); }
    } else if (ax) seg(a0, p0, a1, p1); else seg(p0, a0, p1, a1);
  }
  const dp = face[o.face], pl = (dp.p0 + dp.p1) / 2;
  const glass = hex('#162236');
  if (alongX) b.box(uc, (gh + TOP) / 2, pl, gw, TOP - gh, T, skin); else b.box(pl, (gh + TOP) / 2, uc, T, TOP - gh, gw, skin);
  dr();
  const neon = o.brand.color;
  const out = pl + (nx + nz) * (T / 2 + 0.07);
  if (alongX) b.box(uc, (gh + TOP) / 2 + 0.05, out, gw + 0.6, 0.4, 0.14, neon, MAT.GLOW);
  else b.box(out, (gh + TOP) / 2 + 0.05, uc, 0.14, 0.4, gw + 0.6, neon, MAT.GLOW);
  for (let f = 0; f < 4; f++) {
    if (f === o.face) continue;
    if (f < 2) b.box(cx, 1.9, f ? z1 + 0.04 : z0 - 0.04, w * 0.7, 1.5, 0.1, glass, MAT.GLASS);
    else b.box(f === 2 ? x0 - 0.04 : x1 + 0.04, 1.9, cz, 0.1, 1.5, d * 0.7, glass, MAT.GLASS);
  }
  // Upper storeys: outer walls with windows.
  for (let k = 1; k < storeys; k++) {
    const ya = Y(k) - SLAB, yb = k === storeys - 1 ? Y(storeys) : Y(k + 1) - SLAB, ym = (ya + yb) / 2, hh = yb - ya;
    const wl = [
      { x0, z0, x1, z1: z0 + T }, { x0, z0: z1 - T, x1, z1 }, { x0, z0: z0 + T, x1: x0 + T, z1: z1 - T }, { x0: x1 - T, z0: z0 + T, x1, z1: z1 - T },
    ];
    for (const r of wl) {
      b.box((r.x0 + r.x1) / 2, ym, (r.z0 + r.z1) / 2, r.x1 - r.x0, hh, r.z1 - r.z0, wall, MAT.WINDOWS, C.roof);
      col.addBox({ ...r, y0: Y(k), h: Y(k) + PITCH });
    }
  }
  // Interior, in (u, v) terms: u along the wall from the room centre, v inward from the doorway wall.
  const Wu = (alongX ? w : d) - 2 * T, Dv = (alongX ? d : w) - 2 * T;
  const uc0 = alongX ? cx : cz;
  const innerFace = pl - (nx + nz) * (T / 2);
  const inward = -(nx + nz);
  const vw = (v: number) => innerFace + inward * v;
  const rectU = (uA: number, uB: number, vA: number, vB: number): Rect => {
    const a = uc0 + uA, c = uc0 + uB, p = vw(vA), q = vw(vB);
    const lo2 = Math.min(p, q), hi2 = Math.max(p, q);
    return alongX ? { x0: a, x1: c, z0: lo2, z1: hi2 } : { x0: lo2, x1: hi2, z0: a, z1: c };
  };
  const off = uc - uc0;
  const room: Rect = { x0: x0 + T, z0: z0 + T, x1: x1 - T, z1: z1 - T };

  // Stairs: two lanes side by side, up in one and back down the other, in the back left corner.
  const LW = 2.6, uS = -Wu / 2 + 1, vHi = Dv - 3.8, vLo = vHi - 7.2, NS = 24, rise = PITCH / NS, tread = (vHi - vLo) / NS;
  const holes: Hole[] = [], stairs: Stair[] = [];
  const box3 = (r: Rect, y0: number, y1: number, color: Vec3, solid = true) => {
    b.box((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, y1 - y0, r.z1 - r.z0, color, MAT.MATTE);
    if (solid) col.addBox({ ...r, y0, h: y1 });
  };
  for (let k = 0; k < storeys - 1; k++) {
    const even = k % 2 === 0;
    const ua = uS + (even ? 0 : LW), ub = ua + LW;
    const lane = rectU(ua, ub, vLo, vHi);
    const bottomV = even ? vLo : vHi, topV = even ? vHi : vLo;
    stairs.push({ ...lane, axis: alongX ? 'z' : 'x', a0: vw(bottomV), a1: vw(topV), yBottom: Y(k), yTop: Y(k + 1) });
    holes.push({ ...lane, k: k + 1 });
    for (let i = 0; i < NS; i++) {
      const va = even ? vLo + i * tread : vHi - (i + 1) * tread;
      box3(rectU(ua, ub, va, va + tread), Y(k), Y(k) + (i + 1) * rise, concrete, false);
    }
    // Side wall on the outside of this lane (it doubles as the railing round the hole above), and the rail across the lane's lower end.
    const sideU = even ? uS : uS + 2 * LW;
    box3(rectU(sideU - 0.075, sideU + 0.075, vLo - 0.075, vHi), Y(k), Y(k + 1) + 1.1, inner);
    box3(rectU(ua, ub, bottomV - 0.075, bottomV + 0.075), Y(k + 1), Y(k + 1) + 1.1, inner);
  }
  box3(rectU(uS + LW - 0.075, uS + LW + 0.075, vLo - 0.075, vHi), Y(0), Y(storeys - 1) + 1.1, inner);
  world.interiors.push({ room, baseY: CURB, storeys, holes, stairs });

  // Floors (the top one is the roof of the part you can walk in), with ceiling lights underneath.
  const slabs = (k: number) => {
    const hole = holes.find((q) => q.k === k);
    const pieces: Rect[] = [];
    if (!hole) pieces.push(room);
    else {
      pieces.push({ x0: room.x0, z0: room.z0, x1: hole.x0, z1: room.z1 }, { x0: hole.x1, z0: room.z0, x1: room.x1, z1: room.z1 },
        { x0: hole.x0, z0: room.z0, x1: hole.x1, z1: hole.z0 }, { x0: hole.x0, z0: hole.z1, x1: hole.x1, z1: room.z1 });
    }
    for (const r of pieces) if (r.x1 - r.x0 > 0.01 && r.z1 - r.z0 > 0.01) b.box((r.x0 + r.x1) / 2, Y(k) - SLAB / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, SLAB, r.z1 - r.z0, [0.84, 0.82, 0.78], MAT.MATTE);
    for (let u = -Wu / 2 + 5; u < Wu / 2 - 2; u += 9) for (let v = 5; v < Dv - 2; v += 9) {
      const q = rectU(u - 0.9, u + 0.9, v - 0.9, v + 0.9);
      if (hole && q.x1 > hole.x0 - 1 && q.x0 < hole.x1 + 1 && q.z1 > hole.z0 - 1 && q.z0 < hole.z1 + 1) continue;
      b.box((q.x0 + q.x1) / 2, Y(k) - SLAB - 0.03, (q.z0 + q.z1) / 2, 1.8, 0.06, 1.8, hex('#fff6dc'), MAT.GLOW);
    }
  };
  for (let k = 1; k <= storeys; k++) slabs(k);

  const prop = (uA: number, uB: number, vA: number, vB: number, hgt: number, color: Vec3, aisle = true, level = 0) => {
    if (aisle && uB > off - gw / 2 - 1 && uA < off + gw / 2 + 1 && vA < Dv - 3) return;
    const q = rectU(uA, uB, vA, vB);
    const yb = Y(level);
    b.box((q.x0 + q.x1) / 2, yb + hgt / 2, (q.z0 + q.z1) / 2, q.x1 - q.x0, hgt, q.z1 - q.z0, color, MAT.MATTE);
    col.addBox({ ...q, y0: level ? yb : undefined, h: yb + hgt });
  };
  const fl = rectU(-Wu / 2, Wu / 2, 0, Dv);
  b.floor(fl.x0, fl.z0, fl.x1, fl.z1, CURB + 0.015, floorColor(o.brand.type));
  // Desks on the upper floors.
  for (let k = 1; k < storeys; k++) for (const sv of [0.3, 0.5]) for (const su of [-6, 0, 6]) {
    prop(su - 0.9, su + 0.9, Dv * sv, Dv * sv + 0.9, 0.75, hex('#6b5440'), false, k);
  }
  if (!shop) {
    const yl = hex('#e9b634');
    for (const sgn of [-1, 1]) {
      const q = rectU(sgn * 3 - 0.07, sgn * 3 + 0.07, 1, Dv - 4);
      b.floor(q.x0, q.z0, q.x1, q.z1, CURB + 0.03, yl);
    }
  }
  const furn = furnish({
    b, col, type: o.brand.type, color: o.brand.color, name: o.brand.name, Wu, Dv,
    pt: (u, v) => (alongX ? [uc0 + u, vw(v)] : [vw(v), uc0 + u]),
    rect: rectU, floorY: CURB + 0.015, ceilY: TOP, nx, nz, off, gw,
    rnd: rng(7000 + world.doors.length),
  });
  const gx = alongX ? uc : pl, gz = alongX ? pl : uc;
  const gap = alongX ? { x0: uc - gw / 2, z0: dp.p0, x1: uc + gw / 2, z1: dp.p1, h: TOP } : { x0: dp.p0, z0: uc - gw / 2, x1: dp.p1, z1: uc + gw / 2, h: TOP };
  col.addBox(gap);
  world.doors.push({
    id: world.doors.length, kind: o.kind, x: gx, z: gz, nx, nz, w: gw, h: gh, box: gap,
    room: { ...room, h: TOP }, name: o.brand.name, type: o.brand.type, keeper: furn.keeper, serve: furn.serve,
  });
  // The shop name above the door, and a coloured awning over a shop door.
  const os = pl + (nx + nz) * (T / 2);
  const span = alongX ? w : d;
  const px = Math.max(0.08, Math.min(0.16, (Math.min(span, 11) - 1.5) / textPixels(o.brand.name)));
  addSign(b, { x: alongX ? uc : os, y: TOP + 1.25, z: alongX ? os : uc, nx, nz }, o.brand.name, px, o.brand.color);
  if (shop) {
    const aw = hex('#1b1d27');
    const ax = alongX ? uc : os + nx * 0.7, az = alongX ? os + nz * 0.7 : uc;
    b.box(ax, 3.55, az, alongX ? gw + 1 : 1.4, 0.1, alongX ? 1.4 : gw + 1, o.brand.color, MAT.MATTE, aw);
  }
  const [sx, sz] = standPoint(box, o.blk, o.face, uc);
  world.landmarks.push({ id: world.landmarks.length, name: o.brand.name, type: o.brand.type, kind: o.kind, x: sx, z: sz, nx, nz, box: { ...box }, doorId: world.doors.length - 1 });
  return Y(storeys);
}

function building(b: MeshBuilder, world: World, box: Box, r: () => number, door: DoorOpt | undefined, sc: SignCtx) {
  const { x0, z0, x1, z1, h } = box;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const wall = C.walls[Math.floor(r() * C.walls.length)];
  const trim: Vec3 = [wall[0] * 0.55, wall[1] * 0.55, wall[2] * 0.55];
  let solidFrom = CURB + 4.5;
  if (!door) {
    b.box(cx, CURB + 2.2, cz, w, 4.4, d, trim);
    // Shop front glass and neon sign band.
    b.box(cx, 1.7, cz, w + 0.12, 2.4, d * 0.78, hex('#162236'), MAT.GLASS);
    b.box(cx, 1.7, cz, w * 0.78, 2.4, d + 0.12, hex('#162236'), MAT.GLASS);
  } else solidFrom = hollowGround(b, world, box, wall, door);
  // Name board for the big buildings that are not shops: hotel, bank, hospital...
  let signed = false;
  if (!door && sc.outer.length && sc.sr() < 0.6) {
    const brand = sc.namer.next('civic');
    const face = sc.outer[Math.floor(sc.sr() * sc.outer.length)];
    const [nx, nz] = NORMALS[face];
    const alongX = face < 2, span = alongX ? w : d;
    const px = Math.max(0.08, Math.min(0.16, (Math.min(span, 11) - 1.5) / textPixels(brand.name)));
    const sxp = alongX ? cx : (face === 2 ? x0 : x1), szp = alongX ? (face === 0 ? z0 : z1) : cz;
    addSign(b, { x: sxp, y: 3.65, z: szp, nx, nz }, brand.name, px, brand.color);
    const [lx, lz] = standPoint(box, sc.blk, face, alongX ? cx : cz);
    world.landmarks.push({ id: world.landmarks.length, name: brand.name, type: brand.type, kind: 'civic', x: lx, z: lz, nx, nz, box: { ...box }, doorId: null });
    signed = true;
  }
  if (r() > 0.35) {
    const neon = C.neon[Math.floor(r() * C.neon.length)];
    const side = Math.floor(r() * 4);
    const k = r();
    if (!door && !signed) {
      if (side < 2) b.box(cx, 3.6, side ? z1 + 0.1 : z0 - 0.1, w * (0.3 + k * 0.4), 0.55, 0.16, neon, MAT.GLOW);
      else b.box(side === 2 ? x1 + 0.1 : x0 - 0.1, 3.6, cz, 0.16, 0.55, d * (0.3 + k * 0.4), neon, MAT.GLOW);
    }
  }
  if (!door) b.box(cx, 4.55, cz, w + 0.5, 0.3, d + 0.5, trim);
  else for (const r of [{ x: cx, z: z0 - 0.125, sx: w + 0.5, sz: 0.25 }, { x: cx, z: z1 + 0.125, sx: w + 0.5, sz: 0.25 }, { x: x0 - 0.125, z: cz, sx: 0.25, sz: d }, { x: x1 + 0.125, z: cz, sx: 0.25, sz: d }]) b.box(r.x, 4.55, r.z, r.sx, 0.3, r.sz, trim);
  b.box(cx, (solidFrom + h) / 2, cz, w, h - solidFrom, d, wall, MAT.WINDOWS, C.roof);
  b.box(cx, h + 0.45, cz, w + 0.3, 0.5, d + 0.3, trim, MAT.MATTE, C.roof);
  if (h > 38 && r() > 0.4) {
    const th = 5 + r() * 12;
    b.box(cx, h + th / 2, cz, w * 0.6, th, d * 0.6, wall, MAT.WINDOWS, C.roof);
    b.cylinder(cx, h + th, cz, 0.18, 0.05, 6, 5, C.pole, MAT.METAL);
    b.box(cx, h + th + 6.1, cz, 0.35, 0.35, 0.35, C.red, MAT.GLOW);
  } else {
    for (let i = 0; i < 3; i++) b.box(cx + (r() - 0.5) * w * 0.6, h + 1.1, cz + (r() - 0.5) * d * 0.6, 1 + r() * 2, 1.2, 1 + r() * 2, trim);
  }
  decorate(b, box, solidFrom, wall, trim, sc.outer, !!door);
  if (!door) world.colliders.addBox(box);
  world.buildings.push(box);
}

/**
 * Real-building details: corner columns, belt courses, a parapet, balconies and window air-conditioners on the
 * street faces, and equipment on the roof. Uses its own random stream so the city layout stays the same.
 */
function decorate(b: MeshBuilder, box: Box, solidFrom: number, wall: Vec3, trim: Vec3, outer: number[], hasDoor: boolean) {
  const { x0, z0, x1, z1, h } = box;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const er = rng(9000 + Math.abs(Math.floor(x0 * 31 + z0 * 57)) % 90000);
  const lite: Vec3 = [Math.min(1, wall[0] * 1.15 + 0.04), Math.min(1, wall[1] * 1.15 + 0.04), Math.min(1, wall[2] * 1.15 + 0.04)];
  const mid = (solidFrom + h) / 2, tall = h - solidFrom;
  // Corner columns and belt courses.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(cx + sx * w / 2, mid, cz + sz * d / 2, 0.8, tall, 0.8, lite);
  for (let y = solidFrom + 12; y < h - 3; y += 12.8) b.box(cx, y, cz, w + 0.3, 0.32, d + 0.3, lite);
  // Parapet around the roof edge.
  const py = h + 1.25, pc = trim;
  b.box(cx, py, z0 - 0.05, w + 0.3, 0.8, 0.3, pc); b.box(cx, py, z1 + 0.05, w + 0.3, 0.8, 0.3, pc);
  b.box(x0 - 0.05, py, cz, 0.3, 0.8, d + 0.3, pc); b.box(x1 + 0.05, py, cz, 0.3, 0.8, d + 0.3, pc);
  // Roof equipment.
  const grey: Vec3 = [0.55, 0.57, 0.6], dark: Vec3 = [0.13, 0.14, 0.16];
  const rx = () => cx + (er() - 0.5) * (w - 4), rz = () => cz + (er() - 0.5) * (d - 4);
  for (let i = 0, n = 2 + Math.floor(er() * 3); i < n; i++) {
    const ax = rx(), az = rz();
    b.box(ax, h + 1.75, az, 1.9, 1.1, 1.3, grey);
    b.box(ax, h + 2.33, az, 1.3, 0.08, 0.9, dark);
  }
  if (er() < 0.5) {
    const tx = rx(), tz = rz();
    for (const lx of [-0.9, 0.9]) for (const lz of [-0.9, 0.9]) b.box(tx + lx, h + 2.1, tz + lz, 0.12, 1.8, 0.12, dark);
    b.cylinder(tx, h + 3.0, tz, 1.5, 1.5, 2.6, 10, [0.52, 0.38, 0.27]);
    b.cylinder(tx, h + 5.6, tz, 1.55, 0.2, 0.7, 10, [0.34, 0.27, 0.22]);
  }
  if (er() < 0.55) { const sx = rx(), sz = rz(); b.box(sx, h + 2.3, sz, 3, 2.2, 3, trim); b.box(sx, h + 1.9, sz - 1.52, 0.9, 1.4, 0.06, dark); }
  if (er() < 0.4) { const sx = rx(), sz = rz(); b.box(sx, h + 2.2, sz, 1.5, 0.12, 1.5, [0.85, 0.86, 0.88]); b.box(sx, h + 1.6, sz, 0.12, 1.1, 0.12, dark); }
  // Balconies and air-conditioners on the street faces of low and mid buildings.
  if (h > 40) return;
  const faces = outer.slice(0, 1);
  let used = 0;
  for (const face of faces) {
    const [nx, nz] = NORMALS[face], alongX = face < 2;
    const lo = (alongX ? x0 : z0) + 1.6, hi = (alongX ? x1 : z1) - 1.6;
    const edge = alongX ? (nz > 0 ? z1 : z0) : (nx > 0 ? x1 : x0);
    const put = (u: number, y: number, out: number, along: number, hh: number, depth: number, color: Vec3, mat: number = MAT.MATTE) => {
      const o = edge + (alongX ? nz : nx) * out;
      if (alongX) b.box(u, y, o, along, hh, depth, color, mat); else b.box(o, y, u, depth, hh, along, color, mat);
    };
    for (let n = Math.ceil(lo / 2.6 - 0.5); (n + 0.5) * 2.6 < hi; n++) {
      const u = (n + 0.5) * 2.6;
      for (let k = 1; 4.6 + 3.2 * k + 0.7 < h - 3.5 && used < 14; k++) {
        const y = 4.6 + 3.2 * k + 0.7;
        if (n % 2 === 0 && k % 2 === 1) {
          used++;
          put(u, y - 0.06, 0.55, 2.2, 0.12, 1.1, [0.72, 0.7, 0.66]);
          put(u, y + 0.5, 1.07, 2.2, 0.9, 0.05, [0.16, 0.28, 0.4], MAT.GLASS);
          put(u, y + 0.97, 1.07, 2.25, 0.06, 0.09, dark);
          put(u - 1.07, y + 0.5, 0.55, 0.05, 0.9, 1.1, dark);
          put(u + 1.07, y + 0.5, 0.55, 0.05, 0.9, 1.1, dark);
        } else if (er() < 0.04) {
          used++;
          put(u, y - 0.4, 0.22, 0.85, 0.55, 0.45, [0.85, 0.86, 0.88]);
          put(u, y - 0.4, 0.46, 0.6, 0.38, 0.04, dark);
        }
      }
    }
  }
}

/** Blocks that hold a petrol station instead of buildings. */
const STATION_BLOCKS: [number, number][] = [[1, 4], [4, 1], [3, 3], [0, 2]];

/** Benches, bins, hydrants, post boxes and bus shelters on the pavement, so streets look lived in. */
function streetProps(b: MeshBuilder, world: World, grp: PropGroup, e: { x0: number; z0: number; x1: number; z1: number }, i: number, j: number) {
  const pr = rng(33000 + i * 10 + j);
  const col = world.colliders;
  const doorNear = (x: number, z: number, d: number) => world.landmarks.some((l) => l.kind !== 'station' && Math.hypot(l.x - x, l.z - z) < d);
  const sides = [
    { alongX: true, edge: e.z0, dir: 1, from: e.x0, to: e.x1 },
    { alongX: true, edge: e.z1, dir: -1, from: e.x0, to: e.x1 },
    { alongX: false, edge: e.x0, dir: 1, from: e.z0, to: e.z1 },
    { alongX: false, edge: e.x1, dir: -1, from: e.z0, to: e.z1 },
  ];
  const green = hex('#2f5a3e'), metal = hex('#3a3d46'), wood = hex('#9a6b3f'), red = hex('#c9352b'), blue = hex('#2a5db0');
  for (const sd of sides) {
    // One or two props per side.
    for (let n = 0; n < 2; n++) {
      if (pr() < 0.35) continue;
      const u = sd.from + 12 + pr() * (sd.to - sd.from - 24), v = 3.1;
      const kind = Math.floor(pr() * 5);
      const x = sd.alongX ? u : sd.edge + sd.dir * v, z = sd.alongX ? sd.edge + sd.dir * v : u;
      if (doorNear(x, z, 7)) continue;
      const names = ['bench', 'bin', 'hydrant', 'postbox', 'shelter'], hards = [6, 4, 6, 8, 12];
      addProp(world, grp, names[kind], hards[kind], kind === 3 || kind === 4, (b, col) => {
        // Box in the side's own frame: u runs along the pavement, v away from the kerb.
        const pb = (cu: number, cv: number, y: number, du: number, dv: number, h: number, c: Vec3, m: number = MAT.MATTE) => {
          const px = sd.alongX ? u + cu : sd.edge + sd.dir * (v + cv), pz = sd.alongX ? sd.edge + sd.dir * (v + cv) : u + cu;
          if (sd.alongX) b.box(px, y, pz, du, h, dv, c, m); else b.box(px, y, pz, dv, h, du, c, m);
        };
        if (kind === 0) {
          // Bench facing the road.
          pb(0, 0, CURB + 0.45, 1.8, 0.5, 0.07, wood);
          pb(0, 0.28, CURB + 0.75, 1.8, 0.07, 0.5, wood);
          for (const k of [-0.75, 0.75]) pb(k, 0, CURB + 0.22, 0.08, 0.45, 0.45, metal);
          col.addBox(sd.alongX ? { x0: x - 0.9, z0: z - 0.35, x1: x + 0.9, z1: z + 0.35, h: 0.9 } : { x0: x - 0.35, z0: z - 0.9, x1: x + 0.35, z1: z + 0.9, h: 0.9 });
        } else if (kind === 1) {
          // Litter bin.
          b.cylinder(x, CURB, z, 0.3, 0.27, 0.9, 8, green);
          b.cylinder(x, CURB + 0.9, z, 0.33, 0.33, 0.07, 8, metal);
          col.addCircle({ x, z, r: 0.35 });
        } else if (kind === 2) {
          // Fire hydrant.
          b.cylinder(x, CURB, z, 0.17, 0.15, 0.6, 8, red);
          b.cylinder(x, CURB + 0.6, z, 0.2, 0.1, 0.12, 8, red);
          pb(0, 0, CURB + 0.38, 0.5, 0.12, 0.12, red);
          col.addCircle({ x, z, r: 0.3 });
        } else if (kind === 3) {
          // Post box.
          pb(0, 0, CURB + 0.7, 0.6, 0.5, 1.4, blue);
          pb(0, 0, CURB + 1.42, 0.64, 0.54, 0.08, hex('#1d3f7a'));
          pb(0, 0.26, CURB + 1.1, 0.34, 0.02, 0.06, hex('#0b0c10'));
          col.addCircle({ x, z, r: 0.4 });
        } else {
          // Bus shelter with a bench and a stop sign.
          for (const k of [-1.7, 1.7]) pb(k, -0.7, CURB + 1.2, 0.08, 0.08, 2.4, metal, MAT.METAL);
          for (const k of [-1.7, 1.7]) pb(k, 0.7, CURB + 1.2, 0.08, 0.08, 2.4, metal, MAT.METAL);
          pb(0, 0, CURB + 2.45, 3.7, 1.7, 0.1, metal, MAT.METAL);
          pb(0, 0.72, CURB + 1.3, 3.4, 0.04, 2.0, hex('#8fb6cf'), MAT.GLASS);
          pb(0, 0.4, CURB + 0.45, 2.2, 0.45, 0.07, wood);
          pb(2.2, -0.7, CURB + 1.7, 0.06, 0.06, 3.4, metal, MAT.METAL);
          pb(2.2, -0.7, CURB + 3.2, 0.7, 0.05, 0.5, hex('#1f6fd6'));
          col.addBox(sd.alongX ? { x0: x - 1.9, z0: z - 0.9, x1: x + 1.9, z1: z + 0.9, h: 2.5 } : { x0: x - 0.9, z0: z - 1.9, x1: x + 0.9, z1: z + 1.9, h: 2.5 });
        }
      });
    }
  }
}

/** Cars parked along the kerb on each side of a block, leaving the corners, doors and garage entrances free. */
function parkedCars(b: MeshBuilder, world: World, e: { x0: number; z0: number; x1: number; z1: number }, i: number, j: number) {
  const pr = rng(31000 + i * 10 + j);
  const doorsNear = (x: number, z: number) => world.landmarks.some((l) => l.kind !== 'station' && Math.hypot(l.x - x, l.z - z) < 10);
  const sides: { alongX: boolean; fixed: number; from: number; to: number; yaw: number }[] = [
    { alongX: true, fixed: e.z0 - 1.3, from: e.x0, to: e.x1, yaw: Math.PI / 2 },
    { alongX: true, fixed: e.z1 + 1.3, from: e.x0, to: e.x1, yaw: -Math.PI / 2 },
    { alongX: false, fixed: e.x0 - 1.3, from: e.z0, to: e.z1, yaw: 0 },
    { alongX: false, fixed: e.x1 + 1.3, from: e.z0, to: e.z1, yaw: Math.PI },
  ];
  for (const sd of sides) {
    for (let a = sd.from + 16; a < sd.to - 14; a += 11.5) {
      if (pr() > 0.32) continue;
      const x = sd.alongX ? a : sd.fixed, z = sd.alongX ? sd.fixed : a;
      if (doorsNear(x, z)) continue;
      const kind = Math.floor(pr() * 6) % 6;
      const col = TRAFFIC_COLORS[Math.floor(pr() * 8)];
      b.addMesh(parkedMesh(kind), x, CURB * 0, z, sd.yaw + (pr() - 0.5) * 0.04, col);
      const hl = sd.alongX ? 2.3 : 1.05, hw = sd.alongX ? 1.05 : 2.3;
      world.colliders.addBox({ x0: x - hl, z0: z - hw, x1: x + hl, z1: z + hw, h: 1.6 });
    }
  }
}

/** A forecourt with a canopy, two pump islands, a small shop and a price sign. */
function petrolStation(b: MeshBuilder, world: World, area: Box, brand: Brand, _sr: () => number) {
  const col = world.colliders;
  const { x0, z0, x1, z1 } = area;
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const green = brand.color;
  const slab = hex('#4b4e57'), paint = hex('#e8e4dc'), body = hex('#e6e6ea');
  b.floor(x0, z0, x1, z1, CURB + 0.02, slab);
  // Painted edge and lane arrows' stripes so it reads as a forecourt.
  b.floor(x0 + 1, z0 + 1, x1 - 1, z0 + 1.25, CURB + 0.03, paint);
  b.floor(x0 + 1, z1 - 1, x1 - 1, z1 - 0.75, CURB + 0.03, paint);
  // Shop at the back.
  const sh: Box = { x0: mx - 14, z0: z1 - 11, x1: mx + 14, z1: z1 - 2, h: 4.5 };
  b.box(mx, CURB + 2.25, (sh.z0 + sh.z1) / 2, 28, 4.5, 9, body);
  b.box(mx, 4.7, (sh.z0 + sh.z1) / 2, 28.8, 0.3, 9.8, hex('#2a2d36'));
  b.box(mx, 3.5, sh.z0 - 0.02, 28.1, 0.5, 0.06, green, MAT.GLOW);
  b.box(mx, 1.6, sh.z0 - 0.03, 24, 2.2, 0.08, hex('#162236'), MAT.GLASS);
  col.addBox(sh);
  world.buildings.push(sh);
  const px = Math.max(0.08, Math.min(0.16, 22 / textPixels(brand.name)));
  addSign(b, { x: mx, y: 3.95, z: sh.z0, nx: 0, nz: -1 }, brand.name, px, green);
  // Canopy.
  const cy = 5.6, cx0 = mx - 13, cx1 = mx + 13, cz0 = mz - 13, cz1 = mz + 5;
  b.box(mx, cy, (cz0 + cz1) / 2, cx1 - cx0, 0.5, cz1 - cz0, hex('#d8dae0'));
  for (const zz of [cz0, cz1]) b.box(mx, cy, zz, cx1 - cx0 + 0.1, 0.55, 0.12, green, MAT.GLOW);
  for (const xx of [cx0, cx1]) b.box(xx, cy, (cz0 + cz1) / 2, 0.12, 0.55, cz1 - cz0 + 0.1, green, MAT.GLOW);
  for (const sx of [-7, 7]) b.box(mx + sx, cy - 0.3, mz - 4, 3, 0.08, 14, hex('#fff6d8'), MAT.GLOW);
  // Two pump islands with a column at each end and two pumps each.
  const pumps: { x: number; z: number }[] = [];
  for (const sx of [-7, 7]) {
    const ix = mx + sx;
    b.box(ix, CURB + 0.08, mz - 4, 1.4, 0.12, 12, hex('#b9b5ae'));
    raised.push({ x0: ix - 0.7, z0: mz - 10, x1: ix + 0.7, z1: mz + 2, y: CURB + 0.14 });
    for (const zz of [mz - 10, mz + 2]) {
      b.cylinder(ix, CURB, zz, 0.42, 0.42, cy - CURB, 8, hex('#e8e8ee'));
      b.box(ix, 1.2, zz, 0.9, 2, 0.9, green, MAT.MATTE);
      col.addCircle({ x: ix, z: zz, r: 0.6 });
    }
    for (const zz of [mz - 7, mz - 1]) {
      b.box(ix, CURB + 0.85, zz, 0.8, 1.55, 0.9, hex('#d93a3a'));
      b.box(ix, CURB + 1.3, zz, 0.84, 0.5, 0.94, hex('#10131a'));
      b.box(ix, CURB + 1.3, zz, 0.86, 0.3, 0.96, green, MAT.GLOW);
      b.box(ix + (sx < 0 ? 0.5 : -0.5), CURB + 0.8, zz + 0.3, 0.12, 0.9, 0.12, hex('#16181e'));
      col.addBox({ x0: ix - 0.45, z0: zz - 0.5, x1: ix + 0.45, z1: zz + 0.5, h: 1.7 });
      pumps.push({ x: ix, z: zz });
    }
  }
  // Price pylon near the street corner.
  const py = x1 - 9, pz = z0 + 4;
  b.cylinder(py, CURB, pz, 0.3, 0.25, 10, 6, hex('#2a2d36'), MAT.METAL);
  col.addCircle({ x: py, z: pz, r: 0.5 });
  for (const nz of [-1, 1]) addSign(b, { x: py, y: 10.4, z: pz + nz * 0.25, nx: 0, nz }, 'PETROL', 0.2, green);
  const stand: Box = { x0: cx0, z0: cz0, x1: cx1, z1: cz1, h: cy };
  world.stations.push({ id: world.stations.length, name: brand.name, x: mx, z: mz - 4, pumps, box: stand });
  world.landmarks.push({ id: world.landmarks.length, name: brand.name, type: brand.type, kind: 'station', x: mx, z: mz - 4, nx: 0, nz: -1, box: { ...stand }, doorId: null });
}

export function buildWorld(seed = 2024): World {
  const r = rng(seed);
  const world: World = { chunks: [], colliders: new Colliders(), buildings: [], parks: [], doors: [], interiors: [], landmarks: [], stations: [], propGroups: [] };
  world.interiors = world.colliders.interiors;
  raised.length = 0;
  // Separate random stream for doors so the look of the city stays the same.
  const dr = rng(seed + 991);
  // Another separate stream for the names and name boards.
  const sr = rng(seed + 4242), namer = new Namer(sr);
  const col = world.colliders;

  // Roads and markings, split into tiles so off-screen parts can be skipped.
  for (let i = 0; i < LINES; i++) {
    for (let j = 0; j < LINES; j++) {
      const b = new MeshBuilder();
      const grp: PropGroup = { props: [] };
      world.propGroups.push(grp);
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
        // Speed bumps: a firm trapezoid hump (3 m long, 12 cm high, short steep ramps) with painted stripes,
        // a white warning run-up and a warning sign on each side. Only about one segment in four has one.
        for (const at of [(i * 3 + j * 5 + (axis === 'x' ? 0 : 2)) % 4 === 0 ? 27 : 0]) {
          if (!at) continue;
          if (axis === 'z' && Math.abs(x) < 1) continue; // the central avenue is the speed-challenge straight: keep it clear
          const N = 5, LEN = 3.0, H = 0.12, hump = (t: number) => H * Math.min(1, Math.max(0, t) / 0.2, Math.max(0, 1 - t) / 0.2);
          const c0 = start + at - LEN / 2;
          for (let n = 0; n < N; n++) {
            const t0 = n / N, t1 = (n + 1) / N, a0 = c0 + t0 * LEN, a1 = c0 + t1 * LEN;
            const hm = hump((t0 + t1) / 2);
            raised.push(axis === 'x'
              ? { x0: x + a0, z0: z - ROAD_HW, x1: x + a1, z1: z + ROAD_HW, y: hm }
              : { x0: x - ROAD_HW, z0: z + a0, x1: x + ROAD_HW, z1: z + a1, y: hm });
            for (let k = -ROAD_HW; k < ROAD_HW; k += 1.2) {
              const k1 = Math.min(k + 1.2, ROAD_HW);
              const col2 = Math.round((k + ROAD_HW) / 1.2) % 2 === 0 ? C.yellow : ([0.07, 0.07, 0.07] as Vec3);
              const y0 = hump(t0) + 0.006, y1 = hump(t1) + 0.006;
              // Slightly slanted stripes: shift each stripe along the road with the lane position.
              if (axis === 'x') b.quad([x + a0, y0, z + k], [x + a0, y0, z + k1], [x + a1, y1, z + k1], [x + a1, y1, z + k], col2);
              else b.quad([x + k, y0, z + a0], [x + k1, y0, z + a0], [x + k1, y1, z + a1], [x + k, y1, z + a1], col2);
            }
          }
          // White painted run-up chevrons on both approaches.
          for (const sgn of [-1, 1]) {
            for (let q = 0; q < 3; q++) {
              const a0 = start + at + sgn * (2.6 + q * 1.3), a1 = a0 + sgn * 0.5;
              for (const side of [-1, 1]) rect(Math.min(a0, a1), side * 4.5 - 1.6, Math.max(a0, a1), side * 4.5 + 1.6, 0.036, C.line);
            }
          }
          // Warning sign (yellow plate with a black hump symbol) on the kerb side of each approach.
          for (const sgn of [-1, 1]) for (const side of [-1, 1]) {
            if (side !== sgn) continue; // one sign per approach, on its right-hand side
            const sa = start + at - sgn * 16, sc = side * (ROAD_HW + 0.9);
            const px = axis === 'x' ? x + sa : x + sc, pz = axis === 'x' ? z + sc : z + sa;
            addProp(world, grp, 'sign', 3.5, true, (b, col) => {
              b.cylinder(px, CURB, pz, 0.05, 0.05, 2.2, 6, C.pole, MAT.METAL);
              const w = axis === 'x' ? 0.06 : 0.8, d = axis === 'x' ? 0.8 : 0.06;
              b.box(px, CURB + 2.15, pz, w, 0.8, d, C.yellow);
              const fx = axis === 'x' ? -sgn * 0.035 : 0, fz = axis === 'x' ? 0 : -sgn * 0.035;
              b.box(px + fx, CURB + 2.05, pz + fz, axis === 'x' ? 0.03 : 0.5, 0.1, axis === 'x' ? 0.5 : 0.03, [0.07, 0.07, 0.07] as Vec3);
              b.box(px + fx, CURB + 2.17, pz + fz, axis === 'x' ? 0.03 : 0.28, 0.1, axis === 'x' ? 0.28 : 0.03, [0.07, 0.07, 0.07] as Vec3);
              col.addCircle({ x: px, z: pz, r: 0.15 });
            });
          }
        }
      }
      if (lights) {
        if (j > 0) addProp(world, grp, 'signal', 10, true, (b, col) => signal(b, col, x, z, 'z', 1));
        if (j < LINES - 1) addProp(world, grp, 'signal', 10, true, (b, col) => signal(b, col, x, z, 'z', -1));
        if (i > 0) addProp(world, grp, 'signal', 10, true, (b, col) => signal(b, col, x, z, 'x', 1));
        if (i < LINES - 1) addProp(world, grp, 'signal', 10, true, (b, col) => signal(b, col, x, z, 'x', -1));
      }
      world.chunks.push(b.build());
    }
  }

  // City blocks.
  for (let i = 0; i < LINES - 1; i++) {
    for (let j = 0; j < LINES - 1; j++) {
      const b = new MeshBuilder();
      const grp: PropGroup = { props: [] };
      world.propGroups.push(grp);
      const x0 = lineAt(i) + ROAD_HW, x1 = lineAt(i + 1) - ROAD_HW;
      const z0 = lineAt(j) + ROAD_HW, z1 = lineAt(j + 1) - ROAD_HW;
      const station = STATION_BLOCKS.some(([si, sj]) => si === i && sj === j);
      const isPark = (i === 1 && j === 1) || (i === 4 && j === 3) || (i === 2 && j === 4) || (i === 3 && j === 2);
      b.box((x0 + x1) / 2, CURB / 2, (z0 + z1) / 2, x1 - x0, CURB, z1 - z0, C.curb, MAT.MATTE, C.walk);
      const ix0 = x0 + SIDEWALK, ix1 = x1 - SIDEWALK, iz0 = z0 + SIDEWALK, iz1 = z1 - SIDEWALK;
      const mx = (ix0 + ix1) / 2, mz = (iz0 + iz1) / 2;
      for (let k = 16; k < x1 - x0 - 8; k += 25) {
        addProp(world, grp, 'lamp', 9, true, (b, col) => lamp(b, col, x0 + k, z0 + 0.8, 0, -1));
        addProp(world, grp, 'lamp', 9, true, (b, col) => lamp(b, col, x0 + k, z1 - 0.8, 0, 1));
        addProp(world, grp, 'lamp', 9, true, (b, col) => lamp(b, col, x0 + 0.8, z0 + k, -1, 0));
        addProp(world, grp, 'lamp', 9, true, (b, col) => lamp(b, col, x1 - 0.8, z0 + k, 1, 0));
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
      } else if (STATION_BLOCKS.some(([si, sj]) => si === i && sj === j)) {
        petrolStation(b, world, { x0: ix0, z0: iz0, x1: ix1, z1: iz1, h: 0 }, namer.next('station'), sr);
      } else {
        const downtown = 1 - Math.min(1, Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) / (HALF * 1.1));
        const split = r() < 0.2 ? 1 : 2;
        const w = (ix1 - ix0) / split, d = (iz1 - iz0) / split;
        for (let a = 0; a < split; a++) for (let c = 0; c < split; c++) {
          const m = 1.2 + r() * 2.5;
          const h = (split === 1 ? 20 : 11) + r() * 20 + downtown * downtown * 55 * r();
          // Some buildings on the street side get a door: shops you walk into, garages you drive into.
          const roll = dr(), pick = dr();
          let door: DoorOpt | undefined;
          const outer = split === 1 ? [0, 1, 2, 3] : [a === 0 ? 2 : 3, c === 0 ? 0 : 1];
          const blk: Box = { x0, z0, x1, z1, h: 0 };
          if (roll < 0.4) {
            const kind = roll < 0.15 ? 'garage' : 'shop';
            door = { face: outer[Math.floor(pick * outer.length)], kind, bx: x0, bz: z0, dr, brand: namer.next(kind), blk };
          }
          building(b, world, { x0: ix0 + a * w + m, z0: iz0 + c * d + m, x1: ix0 + (a + 1) * w - m, z1: iz0 + (c + 1) * d - m, h }, r, door, { namer, sr, outer, blk });
        }
      }
      if (!station) { parkedCars(b, world, { x0, z0, x1, z1 }, i, j); streetProps(b, world, grp, { x0, z0, x1, z1 }, i, j); }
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
