import { MeshBuilder, MeshData, MAT, hex } from '../engine/mesh';
import { Vec3 } from '../engine/math';
import { textRuns, textPixels } from './font';

export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  /** m/s without nitro */
  top: number;
  accel: number;
  grip: number;
  steer: number;
  brake: number;
  wheelR: number;
  track: number;
  axleF: number;
  axleR: number;
  stats: { speed: number; accel: number; handling: number };
}

export const CARS: CarSpec[] = [
  { id: 'vortex', name: 'VORTEX GT', tagline: 'Balanced sport coupe', top: 62, accel: 17, grip: 10, steer: 0.6, brake: 30, wheelR: 0.42, track: 0.93, axleF: 1.45, axleR: -1.4, stats: { speed: 75, accel: 75, handling: 80 } },
  { id: 'apex', name: 'APEX R', tagline: 'Low, wide and very fast', top: 74, accel: 18.5, grip: 11, steer: 0.55, brake: 33, wheelR: 0.43, track: 0.98, axleF: 1.5, axleR: -1.38, stats: { speed: 96, accel: 86, handling: 90 } },
  { id: 'brute', name: 'BRUTE V8', tagline: 'Muscle power, loves to drift', top: 58, accel: 20, grip: 7.5, steer: 0.62, brake: 27, wheelR: 0.47, track: 0.96, axleF: 1.55, axleR: -1.45, stats: { speed: 66, accel: 94, handling: 58 } },
  { id: 'storm', name: 'STORM S', tagline: 'Executive sport sedan, smooth and fast', top: 66, accel: 17.5, grip: 10.5, steer: 0.58, brake: 31, wheelR: 0.44, track: 0.95, axleF: 1.55, axleR: -1.5, stats: { speed: 84, accel: 80, handling: 84 } },
];

export const PAINTS = ['#e5232e', '#ff7a00', '#ffcc00', '#3ddc52', '#00c2d1', '#1657ff', '#7b2dff', '#ff2f92', '#f2f4f8', '#171a22'];

/** Cross section of a lofted body: z, bottom, top, half width at bottom and top. */
type Sec = [z: number, y0: number, y1: number, w0: number, w1: number];

function loft(b: MeshBuilder, secs: Sec[], side: Vec3, sideMat: number, top: Vec3 = side, topMat: number = sideMat, caps = true) {
  for (let i = 0; i < secs.length - 1; i++) {
    const [za, a0, a1, aw0, aw1] = secs[i], [zb, b0, b1, bw0, bw1] = secs[i + 1];
    // +X side, -X side, top, bottom (sections ordered rear to front).
    b.quad([bw0, b0, zb], [aw0, a0, za], [aw1, a1, za], [bw1, b1, zb], side, sideMat);
    b.quad([-aw0, a0, za], [-bw0, b0, zb], [-bw1, b1, zb], [-aw1, a1, za], side, sideMat);
    b.quad([-aw1, a1, za], [-bw1, b1, zb], [bw1, b1, zb], [aw1, a1, za], top, topMat);
    b.quad([-aw0, a0, za], [aw0, a0, za], [bw0, b0, zb], [-bw0, b0, zb], hex('#101116'), MAT.MATTE);
  }
  if (!caps) return;
  const [za, a0, a1, aw0, aw1] = secs[0];
  b.quad([aw0, a0, za], [-aw0, a0, za], [-aw1, a1, za], [aw1, a1, za], side, sideMat);
  const [zb, b0, b1, bw0, bw1] = secs[secs.length - 1];
  b.quad([-bw0, b0, zb], [bw0, b0, zb], [bw1, b1, zb], [-bw1, b1, zb], side, sideMat);
}

/** Catmull-Rom smoothing of the cross sections so the silhouette flows instead of showing joints. */
function smoothSecs(secs: Sec[], sub: number): Sec[] {
  const out: Sec[] = [];
  const at = (i: number) => secs[Math.max(0, Math.min(secs.length - 1, i))];
  for (let i = 0; i < secs.length - 1; i++) {
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const sec = [0, 0, 0, 0, 0] as number[];
      for (let c = 0; c < 5; c++) {
        const p0 = at(i - 1)[c], p1 = at(i)[c], p2 = at(i + 1)[c], p3 = at(i + 2)[c];
        sec[c] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      }
      out.push(sec as unknown as Sec);
    }
  }
  out.push(secs[secs.length - 1]);
  return out;
}

/**
 * A smooth shaded body: rounded cross sections (a super-ellipse) lofted along the car with a normal at every
 * vertex, so paint and glass catch the light like a real curved panel.
 */
let lowDetail = false;
function skin(b: MeshBuilder, secs: Sec[], color: Vec3, mat: number, round = 3.2, steps = 22, sub = 5) {
  if (lowDetail) { steps = 12; sub = 2; }
  const S = smoothSecs(secs, sub);
  const grid: Vec3[][] = S.map(([z, y0, y1, w0, w1]) => {
    const row: Vec3[] = [];
    const cy = (y0 + y1) / 2, hh = (y1 - y0) / 2, e = 2 / round;
    for (let j = 0; j < steps; j++) {
      const a = (j / steps) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const ex = Math.sign(c) * Math.pow(Math.abs(c), e), ey = Math.sign(sn) * Math.pow(Math.abs(sn), e);
      const w = w0 + (w1 - w0) * (ey + 1) / 2;
      row.push([w * ex, cy + hh * ey, z]);
    }
    return row;
  });
  const n = grid.length;
  const nor: Vec3[][] = grid.map((row, i) => row.map((p, j) => {
    const a = grid[Math.min(n - 1, i + 1)][j], c = grid[Math.max(0, i - 1)][j];
    const d = row[(j + 1) % steps], e = row[(j + steps - 1) % steps];
    const tz = [a[0] - c[0], a[1] - c[1], a[2] - c[2]], tp = [d[0] - e[0], d[1] - e[1], d[2] - e[2]];
    let nx = tz[1] * tp[2] - tz[2] * tp[1], ny = tz[2] * tp[0] - tz[0] * tp[2], nz = tz[0] * tp[1] - tz[1] * tp[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const [z, y0, y1] = S[i];
    // Point the normal away from the middle of the section.
    if (nx * p[0] + ny * (p[1] - (y0 + y1) / 2) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return [nx, ny, nz] as Vec3;
  }));
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < steps; j++) {
      const j2 = (j + 1) % steps;
      // Wind the triangles so they face outwards.
      const A = grid[i][j], B = grid[i + 1][j], C = grid[i + 1][j2], D = grid[i][j2];
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const nn = nor[i][j];
      if (fx * nn[0] + fy * nn[1] + fz * nn[2] >= 0) b.smoothQuad(A, B, C, D, nor[i][j], nor[i + 1][j], nor[i + 1][j2], nor[i][j2], color, mat);
      else b.smoothQuad(D, C, B, A, nor[i][j2], nor[i + 1][j2], nor[i + 1][j], nor[i][j], color, mat);
    }
  }
  // Flat end caps.
  for (const [i, dir] of [[0, -1], [n - 1, 1]] as [number, number][]) {
    const [z, y0, y1] = S[i], c: Vec3 = [0, (y0 + y1) / 2, z];
    for (let j = 0; j < steps; j++) {
      const a = grid[i][j], d = grid[i][(j + 1) % steps];
      const nz = ((a[0] - c[0]) * (d[1] - c[1]) - (a[1] - c[1]) * (d[0] - c[0]));
      if (nz * dir > 0) b.tri(c, a, d, color, mat); else b.tri(c, d, a, color, mat);
    }
  }
}

const WHITE: Vec3 = [1, 1, 1];
const GLASS = hex('#14233a');
const TRIM = hex('#15161b');
const CHROME = hex('#c9ced8');
const HEAD = hex('#fff4d6');
const TAIL = hex('#ff1a22');

/** Player car body. Paint is white so the shader can tint it with any color. */
export function carBody(id: string): MeshData {
  const b = new MeshBuilder();
  const mirror = (fn: (s: number) => void) => { fn(1); fn(-1); };
  if (id === 'apex') {
    skin(b, [[-2.3, 0.42, 0.86, 0.9, 0.84], [-1.9, 0.3, 0.98, 1.08, 0.96], [-0.9, 0.26, 0.92, 1.06, 0.9], [0.2, 0.26, 0.76, 0.98, 0.84], [1.35, 0.26, 0.74, 1.06, 0.88], [2.05, 0.28, 0.54, 0.98, 0.76], [2.42, 0.28, 0.4, 0.78, 0.62]], WHITE, MAT.PAINT, 3.4);
    skin(b, [[-1.5, 0.9, 0.98, 0.66, 0.56], [-0.55, 0.86, 1.28, 0.78, 0.54], [0.25, 0.76, 1.27, 0.8, 0.54], [1.15, 0.7, 0.76, 0.74, 0.68]], GLASS, MAT.GLASS, 2.6, 16, 4);
    loft(b, [[-0.65, 1.27, 1.31, 0.56, 0.52], [0.25, 1.265, 1.305, 0.56, 0.52]], WHITE, MAT.PAINT);
    mirror((s) => {
      b.box(s * 1.04, 0.62, -0.75, 0.1, 0.34, 0.8, TRIM);
      b.box(s * 0.7, 1.12, -2.05, 0.1, 0.34, 0.22, TRIM);
      b.box(s * 0.64, 0.5, 2.28, 0.34, 0.07, 0.24, HEAD, MAT.GLOW);
      b.box(s * 0.55, 0.74, -2.32, 0.55, 0.08, 0.08, TAIL, MAT.BRAKE);
    });
    b.box(0, 1.31, -2.08, 2.1, 0.08, 0.48, TRIM, MAT.METAL);
  } else if (id === 'storm') {
    // Original sport-sedan design: long bonnet, set-back cabin, three-box profile, slim light strips.
    skin(b, [[-2.45, 0.46, 0.95, 0.86, 0.8], [-2.1, 0.32, 1.0, 1.0, 0.92], [-0.9, 0.3, 0.98, 1.0, 0.9], [0.9, 0.3, 0.92, 0.99, 0.88], [1.9, 0.3, 0.84, 1.0, 0.86], [2.35, 0.32, 0.66, 0.94, 0.76], [2.52, 0.36, 0.52, 0.78, 0.64]], WHITE, MAT.PAINT, 3.4);
    skin(b, [[-1.5, 0.98, 1.02, 0.82, 0.74], [-0.8, 0.96, 1.4, 0.82, 0.62], [0.2, 0.94, 1.42, 0.82, 0.62], [0.95, 0.88, 0.94, 0.8, 0.74]], GLASS, MAT.GLASS, 2.8, 16, 4);
    loft(b, [[-0.8, 1.4, 1.45, 0.62, 0.57], [0.2, 1.415, 1.465, 0.62, 0.57]], WHITE, MAT.PAINT);
    mirror((s) => {
      b.box(s * 0.66, 0.7, 2.5, 0.5, 0.09, 0.06, HEAD, MAT.GLOW);
      b.box(s * 0.5, 0.8, -2.44, 0.62, 0.1, 0.06, TAIL, MAT.BRAKE);
    });
    b.box(0, 1.01, -2.18, 1.7, 0.05, 0.3, WHITE, MAT.PAINT);
    // Sporty details: black bonnet vents, wide lower intake and splitter, side gills, gloss-black mirrors, boot lip.
    const matte = hex('#0d0e12');
    mirror((s) => {
      b.box(s * 0.4, 0.93, 1.45, 0.34, 0.03, 0.85, matte);
      b.box(s * 0.4, 0.915, 1.0, 0.34, 0.03, 0.05, matte);
      b.box(s * 0.6, 0.4, 2.5, 0.5, 0.18, 0.06, matte);
      b.box(s * 1.01, 0.52, 1.15, 0.04, 0.3, 0.34, matte);
    });
    b.box(0, 0.33, 2.5, 1.9, 0.04, 0.14, matte);
    b.box(0, 0.4, 2.52, 0.5, 0.2, 0.05, matte);
  } else if (id === 'brute') {
    skin(b, [[-2.4, 0.5, 1.02, 0.96, 0.9], [-2.0, 0.36, 1.08, 1.04, 0.96], [0.7, 0.36, 1.0, 1.03, 0.95], [1.9, 0.36, 0.95, 1.05, 0.95], [2.42, 0.42, 0.82, 0.98, 0.9]], WHITE, MAT.PAINT, 3.6, 22, 6);
    skin(b, [[-1.55, 1.04, 1.1, 0.88, 0.8], [-1.0, 1.04, 1.58, 0.88, 0.68], [0.25, 1.0, 1.58, 0.88, 0.68], [0.85, 0.98, 1.02, 0.86, 0.82]], GLASS, MAT.GLASS, 3.0, 16, 4);
    loft(b, [[-1.05, 1.575, 1.63, 0.7, 0.66], [0.3, 1.575, 1.63, 0.7, 0.66]], WHITE, MAT.PAINT);
    loft(b, [[0.9, 0.99, 1.14, 0.42, 0.34], [1.75, 0.95, 1.1, 0.42, 0.34]], TRIM, MAT.METAL);
    mirror((s) => {
      b.floor(s * 0.52 - 0.13, -2.38, s * 0.52 + 0.13, -1.62, 1.095, TRIM);
      b.box(s * 0.62, 0.7, 2.43, 0.36, 0.2, 0.06, HEAD, MAT.GLOW);
      b.box(s * 0.6, 0.84, -2.42, 0.6, 0.18, 0.06, TAIL, MAT.BRAKE);
      b.box(s * 1.07, 0.38, 0.05, 0.14, 0.16, 2.0, CHROME, MAT.METAL);
    });
    b.box(0, 0.66, 2.44, 0.82, 0.22, 0.05, TRIM, MAT.METAL);
    b.box(0, 1.17, -2.3, 1.9, 0.12, 0.26, WHITE, MAT.PAINT);
  } else {
    skin(b, [[-2.25, 0.46, 0.9, 0.86, 0.8], [-1.85, 0.32, 1.02, 1.02, 0.9], [-0.8, 0.3, 0.94, 0.99, 0.88], [0.75, 0.3, 0.88, 0.97, 0.86], [1.55, 0.3, 0.82, 1.01, 0.86], [2.1, 0.32, 0.68, 0.94, 0.76], [2.32, 0.36, 0.55, 0.76, 0.62]], WHITE, MAT.PAINT, 3.4);
    skin(b, [[-1.55, 0.94, 1.0, 0.78, 0.72], [-0.75, 0.92, 1.43, 0.82, 0.6], [0.2, 0.9, 1.45, 0.82, 0.6], [1.05, 0.84, 0.9, 0.8, 0.74]], GLASS, MAT.GLASS, 2.8, 16, 4);
    loft(b, [[-0.82, 1.43, 1.48, 0.62, 0.57], [0.22, 1.445, 1.495, 0.62, 0.57]], WHITE, MAT.PAINT);
    mirror((s) => {
      b.box(s * 0.62, 0.66, 2.22, 0.34, 0.12, 0.14, HEAD, MAT.GLOW);
      b.box(s * 0.52, 0.76, -2.26, 0.56, 0.13, 0.06, TAIL, MAT.BRAKE);
      b.box(s * 0.62, 1.1, -2.0, 0.09, 0.22, 0.18, TRIM);
    });
    b.box(0, 1.23, -2.02, 1.8, 0.09, 0.42, WHITE, MAT.PAINT);
    b.box(0, 0.45, 2.31, 0.9, 0.14, 0.06, TRIM);
  }
  // Shared details: mirrors, skirts, diffuser, exhausts, plate.
  mirror((s) => {
    b.box(s * 1.06, id === 'apex' ? 0.9 : 1.08, 0.75, 0.24, 0.13, 0.18, id === 'storm' ? hex('#0d0e12') : WHITE, id === 'storm' ? MAT.MATTE : MAT.PAINT);
    b.box(s * 0.98, 0.34, 0, 0.12, 0.14, 1.85, TRIM);
    b.box(s * 0.5, 0.45, id === 'brute' ? -2.42 : id === 'storm' ? -2.45 : -2.3, 0.22, 0.14, 0.14, CHROME, MAT.METAL);
  });
  b.box(0, 0.34, -2.12, 1.55, 0.16, 0.4, TRIM);
  b.box(0, 0.32, 2.2, 1.65, 0.08, 0.36, TRIM);
  details(b, id);
  return b.build();
}

interface Detail { front: number; rear: number; w: number; wf: number; arch: number; belt: number; door: [number, number]; plateY: number }
const DETAIL: { [id: string]: Detail } = {
  vortex: { front: 2.33, rear: -2.27, w: 1.0, wf: 0.9, arch: 0.55, belt: 0.92, door: [-0.95, 0.55], plateY: 0.62 },
  apex: { front: 2.43, rear: -2.34, w: 1.07, wf: 0.95, arch: 0.56, belt: 0.88, door: [-1.0, 0.45], plateY: 0.6 },
  storm: { front: 2.52, rear: -2.45, w: 1.0, wf: 0.9, arch: 0.56, belt: 0.96, door: [-1.2, 0.8], plateY: 0.62 },
  brute: { front: 2.43, rear: -2.43, w: 1.04, wf: 0.97, arch: 0.6, belt: 1.02, door: [-1.0, 0.75], plateY: 0.66 },
};

/** Fine details that make the body read as a real car: wheel arches, door seams and handles, grille, lights, plates. */
function details(b: MeshBuilder, id: string) {
  const axles = id === 'apex' ? [1.5, -1.38] : id === 'brute' ? [1.55, -1.45] : id === 'storm' ? [1.55, -1.5] : [1.45, -1.4];
  addDetails(b, DETAIL[id], axles);
}

function addDetails(b: MeshBuilder, d: Detail, axles: number[], handles = true) {
  const dark = hex('#0b0c10'), chrome = CHROME;
  const both = (fn: (s: number) => void) => { fn(1); fn(-1); };
  const front = d.front, rear = d.rear;
  both((s) => {
    // Wheel arches: a dark disc on the side of the body behind each wheel.
    for (const z of axles) b.discAt(s * (d.w - 0.015), 0.42, z, d.arch, 0.05, lowDetail ? 8 : 18, dark);
    // Door seams (front, rear and the sill) and handle.
    const [dz0, dz1] = d.door;
    if (!lowDetail) for (const z of [dz0, dz1]) b.box(s * (d.w - 0.005), d.belt - 0.22, z, 0.015, 0.5, 0.018, dark);
    if (!lowDetail) b.box(s * (d.w - 0.005), 0.5, (dz0 + dz1) / 2, 0.015, 0.02, dz1 - dz0, dark);
    if (handles) b.box(s * (d.w + 0.01), d.belt - 0.02, dz0 + 0.18, 0.03, 0.04, 0.2, chrome, MAT.METAL);
    // Side marker light and a chrome beltline strip under the windows.
    if (!lowDetail) b.box(s * (d.w - 0.005), d.belt - 0.12, (dz0 + dz1) / 2 + 0.05, 0.012, 0.025, (dz1 - dz0) * 0.95, chrome, MAT.METAL);
    // Headlight: a dark housing, a bright lens and a daytime light strip; tail light with a dark surround.
    b.box(s * d.wf * 0.62, 0.62, front + 0.005, 0.5, 0.2, 0.025, dark);
    b.box(s * d.wf * 0.62, 0.62, front + 0.02, 0.4, 0.1, 0.02, hex('#fff6dc'), MAT.GLOW);
    if (!lowDetail) b.box(s * d.wf * 0.62, 0.5, front + 0.02, 0.38, 0.028, 0.02, hex('#bfe4ff'), MAT.GLOW);
    b.box(s * d.wf * 0.58, 0.62, rear - 0.005, 0.62, 0.22, 0.025, dark);
  });
  // Grille with slats and a lower air intake.
  b.box(0, 0.45, front + 0.003, 0.95, 0.2, 0.025, dark);
  if (!lowDetail) for (let i = 0; i < 4; i++) b.box(0, 0.4 + i * 0.045, front + 0.018, 0.9, 0.012, 0.02, hex('#2a2d36'), MAT.METAL);
  b.box(0, 0.33, front - 0.02, 1.3, 0.1, 0.03, dark);
  // Number plates with letters: "EGYPT" on top and the number below, front and rear.
  for (const [z, dir] of [[rear - 0.012, -1], [front + 0.03, 1]] as [number, number][]) {
    const pw = 0.7, ph = 0.2, y = d.plateY;
    b.box(0, y, z, pw, ph, 0.012, hex('#f2f0e6'));
    b.box(0, y + ph / 2 - 0.018, z + dir * 0.007, pw, 0.03, 0.006, hex('#1b4fbf'));
    const text = lowDetail ? '' : '123 SL';
    const px = 0.0185, runs = textRuns(text), w = textPixels(text) * px;
    for (const r of runs) b.box(dir * (-w / 2 + (r.u + r.len / 2) * px), y - 0.02 - r.v * px + 0.04, z + dir * 0.008, r.len * px, px * 0.9, 0.004, hex('#121318'));
  }
}

function addWheel(b: MeshBuilder, spokes: boolean, rim: Vec3 = CHROME, nSpokes = 5) {
  b.wheelDisc(0, 1, 0.76, lowDetail ? 8 : 18, hex('#0d0e12'));
  b.wheelDisc(0, 0.66, 0.8, lowDetail ? 8 : 14, hex('#23262e'), MAT.METAL);
  if (spokes) {
    // Brake disc and a coloured caliper seen between the spokes.
    b.wheelDisc(0, 0.5, 0.5, 16, hex('#8a8f99'), MAT.METAL);
    b.box(0, 0.4, 0.28, 0.24, 0.22, 0.3, hex('#d4202a'), MAT.METAL);
  }
  if (spokes) {
    for (const x of [-0.42, 0.42]) {
      for (let i = 0; i < nSpokes; i++) {
        const a = (i / nSpokes) * Math.PI * 2, da = 0.85 / nSpokes;
        const p = (r: number, t: number): Vec3 => [x, Math.sin(t) * r, Math.cos(t) * r];
        if (x > 0) b.quad(p(0.1, a - da * 3), p(0.64, a - da * 0.6), p(0.64, a + da * 0.6), p(0.1, a + da * 3), rim, MAT.METAL);
        else b.quad(p(0.1, a + da * 3), p(0.64, a + da * 0.6), p(0.64, a - da * 0.6), p(0.1, a - da * 3), rim, MAT.METAL);
      }
    }
    b.wheelDisc(0, 0.16, 0.9, 8, hex('#ffb020'), MAT.METAL);
  }
}

/** Unit-radius wheel with spokes so rotation is visible; scaled per car. */
export function wheelMesh(id = ''): MeshData {
  const b = new MeshBuilder();
  // STORM S gets bronze multi-spoke alloys; the others keep their chrome five-spokes.
  if (id === 'storm') addWheel(b, true, hex('#a07a45'), 10); else addWheel(b, true);
  return b.build();
}

/** Civilian vehicles: sedan, microbus, hatchback, taxi, SUV and pickup. Wheels are baked in to keep draw calls low. */
export function trafficMesh(kind: number, police = false): MeshData {
  const b = new MeshBuilder();
  const dark = hex('#0b0c10'), mirror = (fn: (s: number) => void) => { fn(1); fn(-1); };
  let long = 2.15, wr = 0.4, wb = 0.64, det: Detail;
  if (kind === 1) {
    // Microbus: tall box body with a window band.
    long = 2.35; wb = 0.62;
    skin(b, [[-2.35, 0.4, 1.3, 0.9, 0.9], [-1.0, 0.36, 1.3, 0.96, 0.96], [1.2, 0.36, 1.3, 0.96, 0.96], [2.0, 0.4, 1.0, 0.92, 0.88], [2.35, 0.46, 0.8, 0.84, 0.8]], WHITE, MAT.PAINT, 4.6, 20, 3);
    skin(b, [[-2.28, 1.28, 2.18, 0.9, 0.84], [-1.0, 1.26, 2.2, 0.95, 0.9], [1.2, 1.26, 2.2, 0.95, 0.9], [1.75, 1.24, 2.0, 0.9, 0.82]], WHITE, MAT.PAINT, 4.4, 20, 3);
    skin(b, [[-2.0, 1.48, 2.0, 0.92, 0.88], [-1.0, 1.46, 2.02, 0.972, 0.92], [1.15, 1.46, 2.02, 0.972, 0.92], [1.7, 1.45, 1.9, 0.92, 0.85]], GLASS, MAT.GLASS, 4.4, 18, 3);
    det = { front: 2.34, rear: -2.34, w: 0.97, wf: 0.84, arch: 0.5, belt: 1.45, door: [-0.2, 1.1], plateY: 0.62 };
  } else if (kind === 2) {
    // Hatchback: short, with the roof running to the tail.
    long = 1.9; wb = 0.62;
    skin(b, [[-1.9, 0.44, 1.0, 0.84, 0.8], [-1.45, 0.38, 1.04, 0.9, 0.84], [0.3, 0.36, 0.96, 0.92, 0.86], [1.4, 0.38, 0.88, 0.9, 0.82], [1.9, 0.42, 0.66, 0.82, 0.7]], WHITE, MAT.PAINT, 3.3);
    skin(b, [[-1.75, 0.98, 1.4, 0.76, 0.62], [-1.0, 0.94, 1.58, 0.8, 0.6], [0.2, 0.92, 1.58, 0.8, 0.6], [0.95, 0.88, 0.96, 0.78, 0.72]], GLASS, MAT.GLASS, 2.8, 16, 4);
    loft(b, [[-1.2, 1.57, 1.62, 0.6, 0.57], [0.2, 1.57, 1.62, 0.6, 0.57]], WHITE, MAT.PAINT);
    det = { front: 1.9, rear: -1.9, w: 0.91, wf: 0.82, arch: 0.5, belt: 0.95, door: [-0.7, 0.4], plateY: 0.6 };
  } else if (kind === 4) {
    // SUV: tall and boxy with big wheels.
    long = 2.25; wr = 0.46; wb = 0.62;
    skin(b, [[-2.25, 0.55, 1.12, 0.9, 0.86], [-1.8, 0.46, 1.18, 0.98, 0.92], [0.8, 0.45, 1.14, 0.98, 0.92], [1.8, 0.46, 1.1, 0.96, 0.88], [2.25, 0.5, 0.92, 0.9, 0.8]], WHITE, MAT.PAINT, 3.6);
    skin(b, [[-2.05, 1.14, 1.7, 0.88, 0.8], [-1.3, 1.12, 1.9, 0.92, 0.74], [0.5, 1.1, 1.9, 0.92, 0.74], [1.3, 1.08, 1.2, 0.88, 0.8]], GLASS, MAT.GLASS, 3.0, 16, 4);
    loft(b, [[-1.35, 1.89, 1.96, 0.74, 0.7], [0.5, 1.89, 1.96, 0.74, 0.7]], WHITE, MAT.PAINT);
    b.box(0, 1.98, -0.4, 1.3, 0.06, 0.05, hex('#2a2d36'), MAT.METAL);
    det = { front: 2.25, rear: -2.25, w: 0.99, wf: 0.9, arch: 0.58, belt: 1.12, door: [-0.9, 0.7], plateY: 0.7 };
  } else if (kind === 5) {
    // Pickup: a cab in front of an open bed.
    long = 2.45; wr = 0.44; wb = 0.62;
    skin(b, [[-2.45, 0.5, 1.05, 0.9, 0.88], [-1.0, 0.46, 1.08, 0.94, 0.92], [0.5, 0.45, 1.08, 0.96, 0.9], [1.9, 0.46, 1.04, 0.94, 0.86], [2.45, 0.5, 0.9, 0.88, 0.8]], WHITE, MAT.PAINT, 3.8);
    skin(b, [[0.05, 1.06, 1.78, 0.88, 0.76], [0.55, 1.05, 1.82, 0.9, 0.7], [1.3, 1.04, 1.5, 0.88, 0.74], [1.7, 1.02, 1.1, 0.86, 0.8]], GLASS, MAT.GLASS, 3.0, 16, 4);
    loft(b, [[0.15, 1.81, 1.86, 0.7, 0.66], [1.0, 1.52, 1.57, 0.7, 0.66]], WHITE, MAT.PAINT);
    // Bed walls and floor.
    b.box(0, 1.1, -1.2, 1.7, 0.02, 2.4, hex('#1b1c20'));
    for (const sx of [-0.9, 0.9]) b.box(sx, 1.28, -1.2, 0.1, 0.4, 2.45, WHITE, MAT.PAINT);
    b.box(0, 1.28, -2.42, 1.9, 0.4, 0.1, WHITE, MAT.PAINT);
    b.box(0, 1.28, -0.02, 1.9, 0.4, 0.1, WHITE, MAT.PAINT);
    det = { front: 2.45, rear: -2.45, w: 0.96, wf: 0.86, arch: 0.55, belt: 1.1, door: [0.2, 1.1], plateY: 0.68 };
  } else {
    // Sedan (0) and taxi (3).
    skin(b, [[-2.2, 0.46, 0.96, 0.86, 0.82], [-1.8, 0.38, 1.02, 0.93, 0.87], [-0.2, 0.36, 0.97, 0.94, 0.89], [1.3, 0.38, 0.93, 0.93, 0.86], [2.0, 0.4, 0.78, 0.88, 0.77], [2.2, 0.44, 0.64, 0.8, 0.66]], WHITE, MAT.PAINT, 3.4);
    skin(b, [[-1.4, 0.96, 1.03, 0.79, 0.72], [-0.7, 0.94, 1.55, 0.82, 0.62], [0.35, 0.92, 1.55, 0.82, 0.62], [1.15, 0.88, 0.97, 0.8, 0.72]], GLASS, MAT.GLASS, 2.8, 16, 4);
    loft(b, [[-0.78, 1.54, 1.6, 0.63, 0.6], [0.36, 1.54, 1.6, 0.63, 0.6]], WHITE, MAT.PAINT);
    if (kind === 3) { b.box(0, 1.7, -0.2, 0.8, 0.2, 0.3, hex('#fff1a8'), MAT.GLOW); b.box(0, 1.62, -0.2, 0.5, 0.05, 0.2, dark); }
    if (police) {
      b.box(0, 1.7, -0.35, 0.95, 0.1, 0.36, hex('#15171d'), MAT.METAL);
      b.box(-0.25, 1.78, -0.35, 0.36, 0.1, 0.3, hex('#ff2a2a'), MAT.GLOW);
      b.box(0.25, 1.78, -0.35, 0.36, 0.1, 0.3, hex('#2a6bff'), MAT.GLOW);
    }
    det = { front: 2.2, rear: -2.2, w: 0.94, wf: 0.84, arch: 0.52, belt: 0.95, door: [-0.7, 0.35], plateY: 0.6 };
  }
  const wheelZ = [long * wb, -long * wb];
  addDetails(b, det, wheelZ, false);
  // Bumpers, mirrors and lower trim.
  b.box(0, 0.36, det.front - 0.04, det.w * 1.9, 0.14, 0.14, dark);
  b.box(0, 0.38, det.rear + 0.04, det.w * 1.9, 0.14, 0.14, dark);
  mirror((s) => b.box(s * (det.w + 0.12), det.belt + 0.06, det.door[1] + 0.2, 0.2, 0.12, 0.14, kind === 1 ? hex('#15161b') : WHITE, kind === 1 ? MAT.MATTE : MAT.PAINT));
  if (police) b.box(0, 0.62, 0, det.w * 1.99, 0.1, 1.2, hex('#f4f6fa'));
  const base = b.build();
  // Bake four wheels.
  const w = new MeshBuilder();
  addWheel(w, false);
  const wheel = w.build().vertices;
  const parts: number[] = Array.from(base.vertices);
  for (const x of [-det.w + 0.1, det.w - 0.1]) for (const z of wheelZ) {
    for (let i = 0; i < wheel.length; i += 10) {
      parts.push(wheel[i] * wr + x, wheel[i + 1] * wr + wr, wheel[i + 2] * wr + z, ...wheel.slice(i + 3, i + 10));
    }
  }
  const vertices = new Float32Array(parts);
  return { vertices, count: vertices.length / 10, center: [0, 1, 0], radius: 3.4 };
}

const parkedCache = new Map<number, MeshData>();
/** A lighter version of a traffic vehicle for the cars parked along the kerb (about a third of the triangles). */
export function parkedMesh(kind: number): MeshData {
  let m = parkedCache.get(kind);
  if (!m) { lowDetail = true; try { m = trafficMesh(kind); } finally { lowDetail = false; } parkedCache.set(kind, m); }
  return m;
}

export const TRAFFIC_COLORS = ['#e8eaf0', '#2b3040', '#8f98a8', '#b8322c', '#245a9c', '#3c7d5a', '#d9a21b', '#6d4a8c'].map(hex);

/** Studio floor and podium used by the garage. */
export function podiumMesh(): MeshData {
  const b = new MeshBuilder();
  b.floor(-40, -40, 40, 40, -0.32, hex('#252938'), MAT.METAL);
  b.cylinder(0, -0.32, 0, 4.1, 3.9, 0.3, 48, hex('#2a2e3e'), MAT.METAL);
  b.cylinder(0, -0.2, 0, 4.18, 4.18, 0.05, 48, hex('#ff4d1f'), MAT.GLOW, false);
  b.cylinder(0, -0.02, 0, 3.4, 3.38, 0.012, 48, hex('#353a4e'), MAT.METAL);
  return b.build();
}

/** Checkpoint gate: a glowing pillar of light drawn additively. */
export function beaconMesh(): MeshData {
  const b = new MeshBuilder();
  b.cylinder(0, 0, 0, 8.5, 8.5, 0.7, 36, [1, 1, 1], MAT.GLOW, false);
  b.cylinder(0, 0.7, 0, 8.5, 8.5, 2.2, 36, [0.35, 0.35, 0.35], MAT.GLOW, false);
  b.cylinder(0, 0, 0, 1.1, 1.1, 60, 12, [0.6, 0.6, 0.6], MAT.GLOW, false);
  return b.build();
}

/** Flat wedge of headlight on the road, from z=0 to z=24 along +Z (both sides drawn). */
export function beamMesh(): MeshData {
  const b = new MeshBuilder();
  const L = 20, N = 8, near = 0.3, far = 2.4;
  for (let i = 0; i < N; i++) {
    const z0 = (i / N) * L, z1 = ((i + 1) / N) * L;
    const w0 = near + (far - near) * (i / N), w1 = near + (far - near) * ((i + 1) / N);
    const k = Math.pow(1 - (i + 0.5) / N, 1.6);
    const c: Vec3 = [k, k, k];
    for (const f of [1, -1]) {
      if (f > 0) { b.tri([-w0, 0, z0], [w0, 0, z0], [w1, 0, z1], c, MAT.GLOW); b.tri([-w0, 0, z0], [w1, 0, z1], [-w1, 0, z1], c, MAT.GLOW); }
      else { b.tri([-w0, 0, z0], [w1, 0, z1], [w0, 0, z0], c, MAT.GLOW); b.tri([-w0, 0, z0], [-w1, 0, z1], [w1, 0, z1], c, MAT.GLOW); }
    }
  }
  return b.build();
}

/** Shop door panel: hinge at the origin, 1 wide along +X and 1 tall (scale it to the doorway). */
export function shopDoorMesh(): MeshData {
  const b = new MeshBuilder();
  b.box(0.5, 0.5, 0, 1, 1, 0.07, [0.14, 0.15, 0.19], MAT.METAL);
  b.box(0.5, 0.56, 0, 0.84, 0.82, 0.09, hex('#7fb3d6'), MAT.GLASS);
  b.box(0.9, 0.48, 0.07, 0.03, 0.22, 0.05, [0.85, 0.86, 0.9], MAT.METAL);
  return b.build();
}

/** Roll-up garage door: 1 wide centred on X, hanging down from the origin (y from 0 to -1). */
export function garageDoorMesh(): MeshData {
  const b = new MeshBuilder();
  const N = 8;
  for (let i = 0; i < N; i++) {
    const c: Vec3 = i === N - 1 ? hex('#e9b634') : i % 2 ? [0.55, 0.57, 0.62] : [0.64, 0.66, 0.7];
    b.box(0, -(i + 0.5) / N, 0, 1, 0.9 / N, 0.1, c, MAT.METAL);
  }
  return b.build();
}

/** Arrow pointing along +Z. */
export function arrowMesh(): MeshData {
  const b = new MeshBuilder();
  const c: Vec3 = [1, 1, 1];
  b.tri([0, 0, 1.1], [-0.75, 0, 0], [0.75, 0, 0], c, MAT.GLOW);
  b.box(0, 0, -0.45, 0.45, 0.08, 0.9, c, MAT.GLOW);
  return b.build();
}

/** Nitro flame pointing along -Z. */
export function flameMesh(): MeshData {
  const b = new MeshBuilder();
  for (const s of [-0.5, 0.5]) {
    for (const [r, len, color] of [[0.17, 1.5, hex('#2f7dff')], [0.09, 0.9, hex('#c4f4ff')]] as const) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, n = ((i + 1) / 8) * Math.PI * 2;
        b.tri([s + Math.cos(a) * r, Math.sin(a) * r, 0], [s, 0, -len], [s + Math.cos(n) * r, Math.sin(n) * r, 0], color, MAT.GLOW);
      }
    }
  }
  return b.build();
}

/** Driver eye position (car space, +X is the left side) and the matching cabin shape. */
export const COCKPIT: { [id: string]: { eye: Vec3; roof: number; hood: Sec[]; base: number } } = {
  vortex: { eye: [0.38, 1.2, 0.0], roof: 1.43, base: 0.88, hood: [[0.8, 0.3, 0.88, 0.97, 0.86], [1.55, 0.3, 0.82, 1.01, 0.86], [2.1, 0.32, 0.68, 0.94, 0.76], [2.32, 0.36, 0.55, 0.76, 0.62]] },
  apex: { eye: [0.4, 1.06, 0.0], roof: 1.27, base: 0.76, hood: [[0.8, 0.26, 0.76, 0.98, 0.84], [1.35, 0.26, 0.74, 1.06, 0.88], [2.05, 0.28, 0.54, 0.98, 0.76], [2.42, 0.28, 0.4, 0.78, 0.62]] },
  storm: { eye: [0.38, 1.18, 0.1], roof: 1.45, base: 0.94, hood: [[0.9, 0.3, 0.92, 0.99, 0.88], [1.9, 0.3, 0.84, 1.0, 0.86], [2.35, 0.32, 0.66, 0.94, 0.76], [2.52, 0.36, 0.52, 0.78, 0.64]] },
  brute: { eye: [0.38, 1.3, 0.0], roof: 1.58, base: 1.0, hood: [[0.8, 0.36, 1.0, 1.03, 0.95], [1.9, 0.36, 0.95, 1.05, 0.95], [2.42, 0.42, 0.82, 0.98, 0.9]] },
};

/** Interior seen from the driver's seat: hood (takes paint colour), dashboard, pillars and roof lining. */
export function cockpitMesh(id: string): MeshData {
  const b = new MeshBuilder();
  const c = COCKPIT[id] ?? COCKPIT.vortex;
  const dark = hex('#1a1c25'), soft = hex('#272a37'), stitch = hex('#4a4e5e');
  loft(b, c.hood, WHITE, MAT.PAINT, WHITE, MAT.PAINT, false);
  // Dashboard: sloped top, instrument hood above the driver, centre console.
  const dy = c.base - 0.03;
  b.quad([-1.0, dy - 0.2, 0.42], [1.0, dy - 0.2, 0.42], [1.0, dy, 0.9], [-1.0, dy, 0.9], soft);
  b.box(0.4, dy - 0.02, 0.6, 0.55, 0.07, 0.28, dark);
  b.box(0, dy - 0.16, 0.34, 0.3, 0.2, 0.9, dark);
  b.box(0, dy + 0.005, 0.9, 2.0, 0.025, 0.04, stitch, MAT.METAL);
  // A-pillars lean back from the dash corners to the roof; the roof header closes the frame.
  for (const s of [-1, 1]) {
    const x0 = s * 0.98, x1 = s * 0.7;
    b.quad([x0 - s * 0.03, dy, 0.9], [x0 + s * 0.03, dy, 0.9], [x1 + s * 0.03, c.roof, 0.3], [x1 - s * 0.03, c.roof, 0.3], dark);
  }
  b.quad([-0.78, c.roof - 0.01, 0.3], [0.78, c.roof - 0.01, 0.3], [0.78, c.roof - 0.01, -0.9], [-0.78, c.roof - 0.01, -0.9], soft);
  b.box(0, c.roof - 0.03, 0.3, 1.56, 0.06, 0.08, dark);
  // Rear-view mirror hanging from the header.
  b.box(0, c.roof - 0.08, 0.42, 0.025, 0.1, 0.025, dark);
  b.box(0, c.roof - 0.15, 0.5, 0.18, 0.055, 0.035, dark);
  b.box(0, c.roof - 0.15, 0.481, 0.16, 0.04, 0.005, hex('#8aa0bb'), MAT.GLASS);
  // Side mirrors (housing takes the paint colour) and wiper blades.
  for (const s of [-1, 1]) {
    b.box(s * 1.04, dy - 0.01, 0.78, 0.12, 0.03, 0.04, dark);
    b.box(s * 1.12, dy + 0.045, 0.78, 0.05, 0.09, 0.14, WHITE, MAT.PAINT);
    b.box(s * 1.12, dy + 0.045, 0.708, 0.04, 0.075, 0.006, hex('#8aa0bb'), MAT.GLASS);
  }
  const hy = (z: number) => c.hood[0][2] + ((z - c.hood[0][0]) / (c.hood[1][0] - c.hood[0][0])) * (c.hood[1][2] - c.hood[0][2]);
  b.box(0.3, hy(1.0) + 0.01, 1.0, 0.6, 0.01, 0.02, dark);
  b.box(-0.4, hy(1.0) + 0.01, 1.0, 0.6, 0.01, 0.02, dark);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.box(s * (0.32 + k * 0.07), hy(1.45) + 0.008, 1.45, 0.035, 0.016, 0.42, dark);
  // Door tops and side window sills.
  for (const s of [-1, 1]) b.box(s * 0.97, dy - 0.2, -0.25, 0.1, 0.34, 1.7, dark);
  b.box(0, dy - 0.3, -1.2, 2.0, 0.4, 0.5, dark);
  return b.build();
}

/** Steering wheel in the XY plane, facing the driver at -Z. Rotate it around Z to steer. */
export function steeringWheelMesh(): MeshData {
  const b = new MeshBuilder();
  const dark = hex('#101116'), stitch = hex('#ff6a2b');
  const R = 0.17, r = 0.145, t = 0.018, N = 28;
  const p = (a: number, rad: number, z: number): Vec3 => [Math.cos(a) * rad, Math.sin(a) * rad, z];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, n = ((i + 1) / N) * Math.PI * 2;
    b.quad(p(a, R, -t), p(n, R, -t), p(n, R, t), p(a, R, t), dark, MAT.METAL);
    b.quad(p(n, r, -t), p(a, r, -t), p(a, r, t), p(n, r, t), dark, MAT.METAL);
    b.quad(p(a, r, -t), p(n, r, -t), p(n, R, -t), p(a, R, -t), i === 0 ? stitch : dark);
    b.quad(p(a, R, t), p(n, R, t), p(n, r, t), p(a, r, t), dark);
  }
  for (const a of [Math.PI, 0, -Math.PI / 2]) {
    const ca = Math.cos(a), sa = Math.sin(a), w = 0.022;
    b.quad([-sa * w, ca * w, -t], [sa * w, -ca * w, -t], [ca * r + sa * w, sa * r - ca * w, -t], [ca * r - sa * w, sa * r + ca * w, -t], dark);
  }
  b.cylinder(0, -0.04, 0, 0.05, 0.05, 0.08, 10, dark, MAT.METAL);
  b.box(0, 0, 0, 0.1, 0.1, 0.03, dark, MAT.METAL);
  return b.build();
}

/** A gloved-free hand gripping the wheel rim, in steering-wheel space. side -1 = left hand (9 o'clock), +1 = right (3 o'clock). */
export function handMesh(side: -1 | 1): MeshData {
  const b = new MeshBuilder();
  const skin = hex('#d9a47a'), nail = hex('#c48f68');
  const cx = side * 0.157;
  b.box(cx, 0, -0.042, 0.052, 0.088, 0.05, skin); // palm behind the rim
  b.box(cx, 0, 0.034, 0.052, 0.078, 0.024, skin); // fingers wrapped over the rim
  for (let k = 0; k < 4; k++) b.box(cx, -0.03 + k * 0.02, 0.048, 0.05, 0.015, 0.008, nail); // knuckles
  b.box(cx - side * 0.004, 0.058, -0.03, 0.026, 0.042, 0.03, skin); // thumb
  b.box(cx, 0, -0.075, 0.046, 0.05, 0.03, skin); // wrist
  return b.build();
}

/** Sleeve and forearm along +Z: z = 0 at the shoulder end, z = 0.65 at the wrist. */
export function forearmMesh(): MeshData {
  const b = new MeshBuilder();
  const sleeve = hex('#2b3b57'), skin = hex('#d9a47a');
  b.box(0, 0, 0.19, 0.115, 0.115, 0.38, sleeve, MAT.FABRIC);
  b.box(0, 0, 0.5, 0.062, 0.062, 0.26, skin);
  return b.build();
}

const DIAL_R = 0.085;
export const DIAL_X = 0.125;
/** Speedometer (left) and tachometer (right): dark faces, bezels and glowing tick marks, in the XY plane facing -Z. */
export function clusterMesh(): MeshData {
  const b = new MeshBuilder();
  const face = hex('#0a0b10'), ring = hex('#8d93a3'), tick = hex('#d8e4ff'), red = hex('#ff3b30');
  const P = (cx: number, a: number, r: number, z: number): Vec3 => [cx + Math.cos(a) * r, Math.sin(a) * r, z];
  const N = 36;
  [-DIAL_X, DIAL_X].forEach((cx, d) => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, n = ((i + 1) / N) * Math.PI * 2;
      b.tri([cx, 0, 0], P(cx, a, DIAL_R, 0), P(cx, n, DIAL_R, 0), face);
      b.quad(P(cx, a, DIAL_R, 0), P(cx, n, DIAL_R, 0), P(cx, n, DIAL_R + 0.007, -0.006), P(cx, a, DIAL_R + 0.007, -0.006), ring, MAT.METAL);
    }
    for (let k = 0; k <= 10; k++) {
      // 270 degree sweep from lower left, clockwise.
      const a = (225 - (k / 10) * 270) * (Math.PI / 180), w = 0.016;
      const hot = d === 1 && k >= 8;
      const big = k % 2 === 0;
      const r0 = DIAL_R * (big ? 0.72 : 0.8), r1 = DIAL_R * 0.93;
      const nx = -Math.sin(a) * w * 0.5, ny = Math.cos(a) * w * 0.5;
      const p0 = P(cx, a, r0, -0.003), p1 = P(cx, a, r1, -0.003);
      b.quad([p0[0] - nx, p0[1] - ny, -0.003], [p0[0] + nx, p0[1] + ny, -0.003], [p1[0] + nx, p1[1] + ny, -0.003], [p1[0] - nx, p1[1] - ny, -0.003], hot ? red : tick, MAT.GLOW);
    }
    b.cylinder(cx, 0, 0, 0, 0, 0, 3, face); // keeps the builder layout identical for both dials
  });
  return b.build();
}

/** Needle pointing up (+Y) from the dial centre. */
export function needleMesh(): MeshData {
  const b = new MeshBuilder();
  const c: Vec3 = [1, 0.42, 0.12];
  const len = DIAL_R * 0.86, w = 0.0045;
  b.quad([-w, -0.012, 0], [w, -0.012, 0], [w * 0.4, len, 0], [-w * 0.4, len, 0], c, MAT.GLOW);
  b.cylinder(0, 0, 0, 0.011, 0.011, 0.004, 8, hex('#c9ced8'), MAT.METAL);
  return b.build();
}

/** Dash screen in car space; emissive, so it must be drawn with a white tint. */
export function dashGlowMesh(id: string): MeshData {
  const b = new MeshBuilder();
  const c = COCKPIT[id] ?? COCKPIT.vortex;
  const dy = c.base - 0.03;
  b.box(0, dy + 0.05, 0.62, 0.2, 0.09, 0.004, hex('#1f6a96'), MAT.GLOW);
  b.box(-0.05, dy + 0.05, 0.616, 0.05, 0.04, 0.003, hex('#d8963a'), MAT.GLOW);
  return b.build();
}
