import type { Vec3 } from './math';

/** Material ids understood by the shader. */
export const MAT = {
  MATTE: 0,
  GLOW: 1,
  WINDOWS: 2,
  PAINT: 3,
  GLASS: 4,
  ASPHALT: 5,
  BRAKE: 6,
  SIG_NS_R: 7,
  SIG_NS_Y: 8,
  SIG_NS_G: 9,
  SIG_EW_R: 10,
  SIG_EW_Y: 11,
  SIG_EW_G: 12,
  METAL: 13,
  /** Matte cloth that takes the item tint (clothes on pedestrians). */
  FABRIC: 14,
} as const;

/** Vertex layout: position(3) normal(3) color(3) material(1) */
export const STRIDE = 10;

export interface MeshData {
  vertices: Float32Array;
  count: number;
  center: Vec3;
  radius: number;
}

export function hex(color: string): Vec3 {
  const n = parseInt(color.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Split a mesh in two by material: [everything else, the triangles of `mat`]. Both keep the original bounds. */
export function splitMesh(m: MeshData, mat: number): [MeshData, MeshData] {
  const rest: number[] = [], picked: number[] = [];
  for (let i = 0; i < m.vertices.length; i += STRIDE * 3) {
    const dst = Math.round(m.vertices[i + 9]) === mat ? picked : rest;
    for (let k = 0; k < STRIDE * 3; k++) dst.push(m.vertices[i + k]);
  }
  const make = (d: number[]): MeshData => ({ vertices: new Float32Array(d), count: d.length / STRIDE, center: m.center, radius: m.radius });
  return [make(rest), make(picked)];
}

export class MeshBuilder {
  private data: number[] = [];

  /** Append finished vertex data (already in world space). */
  addRaw(v: Float32Array) { for (let i = 0; i < v.length; i++) this.data.push(v[i]); }

  get empty() {
    return this.data.length === 0;
  }

  private vert(p: Vec3, n: Vec3, c: Vec3, m: number) {
    this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], m);
  }

  /** Triangle with counter-clockwise winding; normal is computed. */
  tri(a: Vec3, b: Vec3, c: Vec3, color: Vec3, mat: number = MAT.MATTE) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const n: Vec3 = [nx, ny, nz];
    this.vert(a, n, color, mat);
    this.vert(b, n, color, mat);
    this.vert(c, n, color, mat);
  }

  /** Quad with its own normal at each corner, for smooth curved surfaces. */
  smoothQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, na: Vec3, nb: Vec3, nc: Vec3, nd: Vec3, color: Vec3, mat: number = MAT.MATTE) {
    this.vert(a, na, color, mat); this.vert(b, nb, color, mat); this.vert(c, nc, color, mat);
    this.vert(a, na, color, mat); this.vert(c, nc, color, mat); this.vert(d, nd, color, mat);
  }

  /** Append another mesh, turned by `yaw` and moved to (x, y, z). `tint` multiplies the colour of PAINT triangles. */
  addMesh(m: MeshData, x: number, y: number, z: number, yaw: number, tint?: Vec3) {
    const c = Math.cos(yaw), sn = Math.sin(yaw), v = m.vertices;
    for (let i = 0; i < v.length; i += STRIDE) {
      const paint = tint && Math.round(v[i + 9]) === MAT.PAINT;
      this.data.push(
        x + c * v[i] + sn * v[i + 2], y + v[i + 1], z - sn * v[i] + c * v[i + 2],
        c * v[i + 3] + sn * v[i + 5], v[i + 4], -sn * v[i + 3] + c * v[i + 5],
        paint ? v[i + 6] * tint![0] : v[i + 6], paint ? v[i + 7] * tint![1] : v[i + 7], paint ? v[i + 8] * tint![2] : v[i + 8], v[i + 9],
      );
    }
  }

  /** A disc or short cylinder whose axis is X, centred anywhere. */
  discAt(cx: number, cy: number, cz: number, r: number, width: number, sides: number, color: Vec3, mat: number = MAT.MATTE) {
    const x0 = cx - width / 2, x1 = cx + width / 2;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const ay = cy + Math.sin(a0) * r, az = cz + Math.cos(a0) * r, by = cy + Math.sin(a1) * r, bz = cz + Math.cos(a1) * r;
      this.quad([x0, ay, az], [x1, ay, az], [x1, by, bz], [x0, by, bz], color, mat);
      this.tri([x1, cy, cz], [x1, by, bz], [x1, ay, az], color, mat);
      this.tri([x0, cy, cz], [x0, ay, az], [x0, by, bz], color, mat);
    }
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Vec3, mat: number = MAT.MATTE) {
    this.tri(a, b, c, color, mat);
    this.tri(a, c, d, color, mat);
  }

  /** Flat horizontal rectangle facing up. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, color: Vec3, mat: number = MAT.MATTE) {
    this.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], color, mat);
  }

  /** Axis aligned box given its center and full size. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, color: Vec3, mat: number = MAT.MATTE, topColor?: Vec3) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, mat);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, mat);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, mat);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, mat);
    this.floor(x0, z0, x1, z1, y1, topColor ?? color, topColor ? MAT.MATTE : mat);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, mat);
  }

  /** Vertical cylinder / cone / low-poly blob section. */
  cylinder(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, sides: number, color: Vec3, mat: number = MAT.MATTE, cap = true) {
    const y1 = y0 + h;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const p0: Vec3 = [cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0];
      const p1: Vec3 = [cx + Math.cos(b) * r0, y0, cz + Math.sin(b) * r0];
      const q0: Vec3 = [cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1];
      const q1: Vec3 = [cx + Math.cos(b) * r1, y1, cz + Math.sin(b) * r1];
      if (r1 > 0.001) this.quad(p0, q0, q1, p1, color, mat);
      else this.tri(p0, [cx, y1, cz], p1, color, mat);
      if (cap && r1 > 0.001) this.tri([cx, y1, cz], q1, q0, color, mat);
    }
  }

  /** Cylinder lying along the X axis (wheels, exhausts). */
  wheelDisc(cx: number, r: number, width: number, sides: number, color: Vec3, mat: number = MAT.MATTE) {
    const x0 = cx - width / 2, x1 = cx + width / 2;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const ay = Math.sin(a) * r, az = Math.cos(a) * r, by = Math.sin(b) * r, bz = Math.cos(b) * r;
      this.quad([x0, ay, az], [x1, ay, az], [x1, by, bz], [x0, by, bz], color, mat);
      this.tri([x1, 0, 0], [x1, by, bz], [x1, ay, az], color, mat);
      this.tri([x0, 0, 0], [x0, ay, az], [x0, by, bz], color, mat);
    }
  }

  build(): MeshData {
    const vertices = new Float32Array(this.data);
    let minx = Infinity, miny = Infinity, minz = Infinity, maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
    for (let i = 0; i < vertices.length; i += STRIDE) {
      const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    if (!vertices.length) minx = miny = minz = maxx = maxy = maxz = 0;
    return {
      vertices,
      count: vertices.length / STRIDE,
      center: [(minx + maxx) / 2, (miny + maxy) / 2, (minz + maxz) / 2],
      radius: Math.hypot(maxx - minx, maxy - miny, maxz - minz) / 2,
    };
  }
}
