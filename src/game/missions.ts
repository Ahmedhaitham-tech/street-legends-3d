import { lineAt } from './world';

export type Mode = 'free' | 'race' | 'speed' | 'getaway';

export interface Mission {
  id: string;
  mode: Mode;
  name: string;
  brief: string;
  /** Race: checkpoint positions */
  route?: [number, number][];
  /** Race: starting seconds, plus bonus per checkpoint */
  time: number;
  bonus?: number;
  /** Speed challenge */
  target?: number;
  hold?: number;
  /** Cap on traffic cars (speed runs keep the road mostly clear). */
  traffic?: number;
  /** Speed challenge: seconds to finish for 3 and 2 stars. */
  par?: [number, number];
  /** Getaway: how wanted you are when it starts (heat, see police.ts). */
  wanted?: number;
  start: { x: number; z: number; yaw: number };
  difficulty: 'Open' | 'Easy' | 'Medium' | 'Hard';
}

/** Junction coordinates by grid index (0..6). */
const j = (i: number, k: number): [number, number] => [lineAt(i), lineAt(k)];
/** Mid-block point, `i`/`k` may be halves. */
const START = { x: -4.5, z: -50, yaw: 0 };

export const MISSIONS: Mission[] = [
  { id: 'free', mode: 'free', name: 'Free Drive', brief: 'Explore the whole city. No timer, no limits.', time: 0, start: START, difficulty: 'Open' },
  {
    id: 'race-downtown', mode: 'race', name: 'Downtown Sprint', brief: '8 checkpoints through the city centre.', difficulty: 'Easy',
    time: 12, bonus: 4, start: START,
    route: [j(3, 3), j(3, 4), j(4, 4), j(5, 4), j(5, 3), j(5, 2), j(4, 2), j(3, 2)],
  },
  {
    id: 'race-ring', mode: 'race', name: 'City Ring', brief: '12 checkpoints on a fast lap of the outer roads.', difficulty: 'Medium',
    time: 16, bonus: 4.5, start: { x: -304.5, z: -250, yaw: 0 },
    route: [j(0, 2), j(0, 4), j(0, 6), j(2, 6), j(4, 6), j(6, 6), j(6, 4), j(6, 2), j(6, 0), j(4, 0), j(2, 0), j(0, 0)],
  },
  {
    id: 'race-zigzag', mode: 'race', name: 'Zigzag Legend', brief: '14 checkpoints and a corner at almost every one.', difficulty: 'Hard',
    time: 14, bonus: 4.5, start: { x: -204.5, z: -250, yaw: 0 },
    route: [j(1, 1), j(2, 1), j(2, 2), j(3, 2), j(3, 3), j(4, 3), j(4, 4), j(5, 4), j(5, 5), j(4, 5), j(3, 5), j(3, 4), j(2, 4), j(1, 4)],
  },
  {
    id: 'getaway-1', mode: 'getaway', name: 'Hot Pursuit', brief: 'Two stars. Lose the police, or stay free for 60 seconds. Do not stop or you will be busted.', difficulty: 'Medium',
    time: 60, wanted: 55, traffic: 6, start: START,
  },
  {
    id: 'getaway-2', mode: 'getaway', name: 'Most Wanted', brief: 'Three stars and four police cars. Survive 75 seconds.', difficulty: 'Hard',
    time: 75, wanted: 95, traffic: 6, start: { x: -4.5, z: -250, yaw: 0 },
  },
  { id: 'speed-130', mode: 'speed', name: 'Warm Up', brief: 'Reach 130 km/h and hold it for 4 seconds.', difficulty: 'Easy', time: 40, target: 130, hold: 4, traffic: 4, par: [9, 18], start: { x: -4.5, z: -295, yaw: 0 } },
  { id: 'speed-200', mode: 'speed', name: 'Velocity', brief: 'Reach 200 km/h and hold it for 4 seconds.', difficulty: 'Medium', time: 45, target: 200, hold: 4, traffic: 4, par: [11, 22], start: { x: -4.5, z: -295, yaw: 0 } },
  { id: 'speed-225', mode: 'speed', name: 'Redline', brief: 'Reach 225 km/h and hold it for 3 seconds. Save your nitro for the final stretch.', difficulty: 'Hard', time: 45, target: 225, hold: 3, traffic: 4, par: [11, 24], start: { x: -4.5, z: -295, yaw: 0 } },
];

export const missionById = (id: string) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];
export const CHECKPOINT_RADIUS = 10;

export interface Progress {
  mission: Mission;
  index: number;
  timeLeft: number;
  elapsed: number;
  holding: number;
  topSpeed: number;
  distance: number;
  status: 'running' | 'won' | 'lost';
  /** Getaway: how it ended. */
  how: 'none' | 'escaped' | 'survived' | 'busted';
}

export function startMission(mission: Mission): Progress {
  return { mission, index: 0, timeLeft: mission.time, elapsed: 0, holding: 0, topSpeed: 0, distance: 0, status: 'running', how: 'none' };
}

/** Advance mission rules. Returns an event for sound and messages. */
export function stepMission(p: Progress, car: { x: number; z: number }, kmh: number, dt: number): 'checkpoint' | 'won' | 'lost' | null {
  if (p.status !== 'running') return null;
  const m = p.mission;
  p.elapsed += dt;
  p.distance += (kmh / 3.6) * dt;
  p.topSpeed = Math.max(p.topSpeed, kmh);
  if (m.mode === 'free') return null;
  p.timeLeft = Math.max(0, p.timeLeft - dt);
  let event: 'checkpoint' | null = null;
  if (m.mode === 'race') {
    const cp = m.route![p.index];
    if (Math.hypot(car.x - cp[0], car.z - cp[1]) < CHECKPOINT_RADIUS) {
      p.index++;
      if (p.index >= m.route!.length) {
        p.status = 'won';
        return 'won';
      }
      p.timeLeft += m.bonus!;
      event = 'checkpoint';
    }
  } else if (m.mode === 'getaway') {
    // Police and escaping are decided by the game; surviving to the end wins.
    if (p.timeLeft <= 0) {
      p.status = 'won';
      p.how = 'survived';
      return 'won';
    }
    return null;
  } else {
    if (kmh >= m.target!) p.holding = Math.min(m.hold!, p.holding + dt);
    else p.holding = Math.max(0, p.holding - dt * 2.5);
    if (p.holding >= m.hold! - 1e-6) {
      p.status = 'won';
      return 'won';
    }
  }
  if (p.timeLeft <= 0) {
    p.status = 'lost';
    return 'lost';
  }
  return event;
}

export function stars(p: Progress): number {
  if (p.status !== 'won') return 0;
  const m = p.mission;
  if (m.mode === 'getaway') return p.how === 'escaped' ? 3 : 2;
  if (m.mode === 'race') {
    // Share of the whole time budget (start time plus every bonus) that was left over.
    const spare = p.timeLeft / (m.time + m.bonus! * (m.route!.length - 1));
    return spare > 0.36 ? 3 : spare > 0.14 ? 2 : 1;
  }
  const par = m.par ?? [10, 20];
  return p.elapsed <= par[0] ? 3 : p.elapsed <= par[1] ? 2 : 1;
}
