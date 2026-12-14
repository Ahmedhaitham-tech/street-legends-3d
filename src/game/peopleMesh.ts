// Procedural pedestrians. Each person is five small meshes (torso+head, two arms, two legs) so the limbs can swing.
// Origin is the middle of the hips; +z is forward. Cloth uses MAT.FABRIC and takes the item tint, everything else is baked.
import { MeshBuilder, MeshData, MAT, hex } from '../engine/mesh';
import { Vec3, rng } from '../engine/math';

export const SKINS = ['#f1c9a5', '#d9a47a', '#a8734c', '#6d4730'].map(hex);
const HAIRS = ['#1d1612', '#3a2517', '#6b4423', '#c9a45c', '#8a8a90', '#7a2e1e'].map(hex);
export const SHIRTS: Vec3[] = ['#d94b3d', '#2f6fd6', '#f2c230', '#2e9b62', '#8a4fd1', '#f5f1e8', '#e9833a', '#2b2f3a', '#43b5c9', '#d96a9a', '#7c8a3a', '#a33b4f'].map(hex);
export const PANTS: Vec3[] = ['#2b3a55', '#1f1f26', '#5a4632', '#3d4f45', '#6b6f78', '#7d5b3a', '#2d4f8a'].map(hex);
const SHOE = hex('#22232b');
const SOLE = hex('#d8d6d0');
const DARK = hex('#15151a');
const WHITE: Vec3 = [1, 1, 1];

export const HIP_HEIGHT = 0.9;

export interface Variant { skin: number; hair: number; style: 0 | 1 | 2 | 3 | 4; pack: boolean }

/** Twelve fixed looks, built once. */
export const VARIANTS: Variant[] = (() => {
  const r = rng(515);
  return Array.from({ length: 12 }, (_, i) => ({
    skin: i % 4,
    hair: Math.floor(r() * HAIRS.length),
    style: (i % 5 === 3 ? 4 : Math.floor(r() * 4) % 4) as 0 | 1 | 2 | 3 | 4,
    pack: r() < 0.3,
  }));
})();

export function torsoMesh(v: Variant): MeshData {
  const b = new MeshBuilder();
  const skin = SKINS[v.skin], hair = HAIRS[v.hair];
  b.box(0, 0.33, 0, 0.4, 0.58, 0.22, WHITE, MAT.FABRIC);
  b.box(0, 0.02, 0, 0.36, 0.1, 0.21, WHITE, MAT.FABRIC);
  b.cylinder(0, 0.62, 0, 0.055, 0.05, 0.07, 6, skin);
  b.cylinder(0, 0.67, 0, 0.1, 0.105, 0.21, 8, skin);
  // Face: two eyes and a mouth keep the front readable from the chase camera.
  b.box(-0.04, 0.78, 0.098, 0.022, 0.026, 0.01, DARK);
  b.box(0.04, 0.78, 0.098, 0.022, 0.026, 0.01, DARK);
  b.box(0, 0.715, 0.1, 0.05, 0.012, 0.01, hex('#a05a4e'));
  // Shoulders, nose and ears.
  b.box(0, 0.58, 0, 0.44, 0.07, 0.23, WHITE, MAT.FABRIC);
  b.box(0, 0.745, 0.108, 0.026, 0.05, 0.03, skin);
  b.box(-0.105, 0.76, 0, 0.02, 0.06, 0.04, skin);
  b.box(0.105, 0.76, 0, 0.02, 0.06, 0.04, skin);
  if (v.style === 4) {
    // Headscarf: wraps the head and falls over the shoulders, leaving the face open.
    const sc = SHIRTS[(v.hair * 5 + 3) % SHIRTS.length];
    b.box(0, 0.9, -0.005, 0.245, 0.09, 0.255, sc);
    b.box(-0.118, 0.77, -0.01, 0.04, 0.3, 0.25, sc);
    b.box(0.118, 0.77, -0.01, 0.04, 0.3, 0.25, sc);
    b.box(0, 0.77, -0.125, 0.25, 0.3, 0.05, sc);
    b.box(0, 0.58, -0.02, 0.3, 0.16, 0.26, sc);
    b.box(0, 0.66, 0.103, 0.2, 0.05, 0.02, sc);
  } else if (v.style === 0) {
    b.box(0, 0.895, 0, 0.225, 0.07, 0.235, hair);
  } else if (v.style === 1) {
    b.box(0, 0.895, -0.005, 0.225, 0.07, 0.24, hair);
    b.box(0, 0.76, -0.115, 0.225, 0.3, 0.06, hair);
  } else if (v.style === 2) {
    b.box(0, 0.9, 0, 0.23, 0.08, 0.24, SHIRTS[(v.hair * 3 + 2) % SHIRTS.length]);
    b.box(0, 0.88, 0.14, 0.2, 0.025, 0.1, SHIRTS[(v.hair * 3 + 2) % SHIRTS.length]);
  } else {
    b.box(0, 0.895, 0, 0.225, 0.07, 0.235, hair);
    b.cylinder(0, 0.93, -0.03, 0.06, 0.05, 0.07, 6, hair);
  }
  if (v.pack) b.box(0, 0.34, -0.17, 0.3, 0.38, 0.13, hex('#3b4a5a'));
  return b.build();
}

/** Hangs from the shoulder: sleeve (cloth), forearm and hand (skin). */
export function armMesh(skinIndex: number): MeshData {
  const b = new MeshBuilder(), skin = SKINS[skinIndex];
  b.box(0, -0.14, 0, 0.1, 0.3, 0.1, WHITE, MAT.FABRIC);
  b.box(0, -0.39, 0, 0.075, 0.22, 0.075, skin);
  b.box(0, -0.53, 0, 0.08, 0.07, 0.09, skin);
  return b.build();
}

/** Hangs from the hip: trouser leg (cloth) and shoe. */
export function legMesh(): MeshData {
  const b = new MeshBuilder();
  b.box(0, -0.4, 0, 0.16, 0.84, 0.18, WHITE, MAT.FABRIC);
  b.box(0, -0.86, 0.04, 0.17, 0.07, 0.28, SHOE);
  b.box(0, -0.895, 0.04, 0.175, 0.015, 0.285, SOLE);
  return b.build();
}
