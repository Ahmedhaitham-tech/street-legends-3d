// Rear-view and side mirrors. Layout is in fractions of the screen so the frames drawn by the UI line up with the picture drawn by the renderer.
import { Vec3 } from '../engine/math';

export type MirrorId = 'rear' | 'left' | 'right';
export interface MirrorView { id: MirrorId; fx: number; fy: number; fw: number; fh: number }
export const MIRRORS: MirrorView[] = [
  { id: 'rear', fx: 0.35, fy: 0.105, fw: 0.3, fh: 0.12 },
  { id: 'left', fx: 0.015, fy: 0.34, fw: 0.15, fh: 0.17 },
  { id: 'right', fx: 0.835, fy: 0.34, fw: 0.15, fh: 0.17 },
];
export type MirrorMode = 'off' | 'cockpit' | 'all';

/** Which mirrors are drawn: 0 none, 1 the rear-view one only, 3 all of them. */
export function mirrorCount(mode: MirrorMode, camera: number, quality: string, onFoot: boolean): 0 | 1 | 3 {
  if (mode === 'off' || onFoot || camera === 4) return 0;
  if (mode === 'cockpit' && camera !== 2 && camera !== 3) return 0;
  return quality === 'low' ? 1 : 3;
}

/** Where the eye of a mirror is and which way it looks (backwards). `seat` is the driver's eye in the car, `track` half the width between the wheels. */
export function mirrorEye(id: MirrorId, car: { x: number; y: number; z: number; yaw: number }, seat: Vec3, track: number): { eye: Vec3; target: Vec3; fov: number } {
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
  const side = id === 'left' ? 1 : id === 'right' ? -1 : 0;
  const lx = side * (track + 0.25), lz = id === 'rear' ? -0.3 : 0.9, ly = id === 'rear' ? seat[1] + 0.15 : seat[1] - 0.25;
  // local +x is the car's left, local +z is forward
  const ex = car.x + c * lx + s * lz, ez = car.z - s * lx + c * lz;
  const turn = side * 0.2; // side mirrors look a little outwards
  const yaw = car.yaw + Math.PI - turn;
  return {
    eye: [ex, car.y + ly, ez],
    target: [ex + Math.sin(yaw) * 30, car.y + ly - 0.5, ez + Math.cos(yaw) * 30],
    fov: id === 'rear' ? 0.62 : 0.55,
  };
}
