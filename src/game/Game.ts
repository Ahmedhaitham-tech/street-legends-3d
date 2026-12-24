// The game controller: owns the renderer, world and all systems, and runs the main loop.
import { Renderer, DrawItem, GpuMesh } from '../engine/renderer';
import { compose, mat4, multiply, clamp, Mat4 } from '../engine/math';
import { hex, splitMesh, MAT, MeshBuilder } from '../engine/mesh';
import { buildWorld, nearestLane, World, CURB, Prop, breakQueue, groupMesh } from './world';
import { Doors, Door } from './doors';
import { MIRRORS, mirrorCount, mirrorEye } from './mirrors';
import { Fuel, TANK, LOW, CRITICAL, PUMP_RANGE, PUMP_SPEED } from './fuel';
import { Jobs, JobEvent, landmarkPlaces, shopPlaces } from './jobs';
import { Passenger, toWorld } from './passenger';
import {
  CARS, PAINTS, carBody, wheelMesh, trafficMesh, flameMesh, beaconMesh, beamMesh, shopDoorMesh, garageDoorMesh, arrowMesh, podiumMesh, cockpitMesh,
  steeringWheelMesh, handMesh, forearmMesh, clusterMesh, needleMesh, TRAFFIC_COLORS, COCKPIT, DIAL_X, CarSpec,
} from './cars';
import { Walker, createWalker, exitSpot, canExit, nearCar, distToCar, stepWalker, pace as walkPace, walkerGround, walkerFloor, REACH } from './onfoot';
import { Police, CRIME, BUST_TIME } from './police';
import { Ride } from './ride';
import { Effects, puffMesh, backfireMesh, puffAlpha, puffSize, POP_LIFE } from './effects';
import { CarState, createCar, stepCar, speedKmh, shiftGear, NO_CONTROLS } from './physics';
import { Traffic, signalUniform } from './traffic';
import { Tilt, Haptics } from './device';
import { Pedestrians, Ped, PedHit, PedPose, pose as pedPose } from './pedestrians';
import { VARIANTS, SHIRTS, PANTS, torsoMesh, armMesh, legMesh, SKINS } from './peopleMesh';
import { ChaseCamera, CAMERA_MODES } from './camera';
import { Input, Command } from './input';
import { GameAudio } from './audio';
import { Save, writeSave } from './storage';
import { MISSIONS, Mission, Progress, missionById, startMission, stepMission, stars, CHECKPOINT_RADIUS } from './missions';

export type Scene = 'attract' | 'garage' | 'play';

export interface Hud {
  kmh: number; rpm: number; gear: number; nitro: number; boosting: boolean;
  timeLeft: number; hasTimer: boolean; objective: string; detail: string; progress: number;
  countdown: string; message: string; messageT: number; manual: boolean; camera: string;
  /** True while you are walking instead of driving. */
  onFoot: boolean;
  /** Police: stars (0-3), whether a police car can see you, and how close you are to being busted (0-1). */
  wanted: number; spotted: boolean; bust: number;
  /** A job request waiting for you: its text and how long is left (0-1). Empty when there is none. */
  offer: string; offerLeft: number;
  /** Mirrors being drawn: 0 none, 1 rear-view only, 3 all. */
  mirrors: number;
  /** Fuel: share of the tank (0-100), litres, whether it applies in this mode. */
  fuel: number; fuelL: number; fuelOn: boolean;
}

export interface Result {
  mission: Mission; won: boolean; stars: number; time: number; topSpeed: number; distance: number; newBest: boolean; best: number;
  /** Pedestrians knocked over during the run */
  hits: number;
  /** True when the run ended because the police caught you */
  busted: boolean;
}

export interface Hooks {
  pauseToggle(): void;
  phoneToggle(): void;
  mapToggle(): void;
  result(r: Result): void;
}

const STEP = 1 / 120;
const SEATS = (id: string) => COCKPIT[id].eye;

interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steerAngle: number; wheelSpin: number }

export class Game {
  readonly renderer: Renderer;
  readonly world: World;
  readonly input = new Input();
  readonly audio = new GameAudio();
  readonly cam = new ChaseCamera();
  readonly hud: Hud = {
    kmh: 0, rpm: 900, gear: 1, nitro: 100, boosting: false, timeLeft: 0, hasTimer: false, objective: '', detail: '', progress: 0,
    countdown: '', message: '', messageT: 0, manual: false, camera: CAMERA_MODES[0], onFoot: false, wanted: 0, spotted: false, bust: 0, offer: '', offerLeft: 0, mirrors: 0, fuel: 100, fuelL: TANK, fuelOn: false,
  };
  /** Time of day in hours. The sun rises at 6 and sets at 18. */
  clock = 16;
  timeMode: 'cycle' | 'sunset' | 'day' | 'night' = 'cycle';
  /** Headlights: auto (on at night), always on, or off. Toggled with L. */
  lightMode: 'auto' | 'on' | 'off' = 'auto';
  private lightLevel = 0;
  /** Unit vector towards the sun for the current time. */
  sunDir(): [number, number, number] {
    const a = ((this.clock - 6) / 12) * Math.PI;
    const x = -Math.cos(a) * 0.85, y = Math.sin(a), z = 0.42;
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  }
  private updateClock(dt: number) {
    if (this.timeMode !== 'cycle') return;
    const sy = Math.sin(((this.clock - 6) / 12) * Math.PI);
    // About 40 seconds an hour by day, a lot faster at night.
    this.clock = (this.clock + dt / (sy > -0.1 ? 40 : 12)) % 24;
  }
  readonly fuel = new Fuel();
  private fuelLevel = 0;   // 0 fine, 1 low, 2 critical, 3 empty
  private fuelPay = 0;     // money owed for fuel poured so far, in EGP
  private stuckT = 0;      // seconds spent empty and stopped
  private visit: { pump: number; hint: boolean; full: boolean; broke: boolean; pity: boolean; said: number } | null = null;
  hooks: Hooks = { pauseToggle() {}, phoneToggle() {}, mapToggle() {}, result() {} };
  /** Which shop or garage you are inside (its door id), or -1. */
  private insideDoor = -1;
  private serveHintAt = new Map<number, number>();
  private chat = 0;
  private keeperM = new Map<number, Mat4[]>();
  /** The spot you marked on the map, if any. */
  waypoint: { x: number; z: number; name: string } | null = null;
  /** People from jobs: the one waiting, riding or walking away. */
  pax: Passenger[] = [];
  private rider: Passenger | null = null;
  private paxM: Mat4[][] = [];
  private driverM: Mat4[] = [mat4(), mat4(), mat4(), mat4(), mat4()];
  private driverPed = { id: 997, state: 'wait', pitch: 0, roll: 0, oy: 0, emote: 'none', variant: 1, shirt: 2, pants: 1, x: 0, z: 0, yaw: 0, phase: 0, pace: 0 } as unknown as Ped;
  private paxPed = { id: 998, state: 'walk', pitch: 0, roll: 0, oy: 0, emote: 'wave', variant: 0, shirt: 0, pants: 0, x: 0, z: 0, yaw: 0, phase: 0, pace: 0 } as unknown as Ped;
  scene: Scene = 'attract';
  paused = false;
  car: CarState = createCar(-4.5, -50, 0);
  traffic: Traffic;
  peds: Pedestrians;
  tilt = new Tilt();
  haptics = new Haptics();
  progress: Progress | null = null;
  mission: Mission = MISSIONS[0];
  time = 0;
  garageYaw = 0.6;
  private dragging = false;
  private countdown = 0;
  private ended = false;
  private endTimer = 0;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private statics: GpuMesh[];
  private podium: GpuMesh;
  private bodies: GpuMesh[];
  private glasses: GpuMesh[];
  /** See-through car windows of this frame (blended after the solid things). */
  private glass: DrawItem[] = [];
  private cabins: GpuMesh[];
  private wheel: GpuMesh;
  private wheels: GpuMesh[] = [];
  private flame: GpuMesh;
  private puff: GpuMesh;
  private cube: GpuMesh;
  private headM: Mat4[] = [mat4(), mat4(), mat4()];
  private backfire: GpuMesh;
  /** Tyre smoke and exhaust backfire. */
  fx = new Effects();
  private fxM = Array.from({ length: 150 }, () => mat4());
  private lastThrottle = 0;
  /** Shop doors and garage doors. */
  doors!: Doors;
  /** Taxi and delivery jobs from the phone. */
  jobs!: Jobs;
  private shopDoor!: GpuMesh;
  private garageDoor!: GpuMesh;
  private lastFloor = 0;
  private doorM = Array.from({ length: 10 }, () => mat4());
  private doorHintAt = new Map<number, number>();
  /** The wanted level and the police cars chasing you. */
  police = new Police();
  private copMesh: GpuMesh;
  private copM = Array.from({ length: 6 }, () => [mat4(), mat4(), mat4()]);
  /** Set while you are out of the car. */
  onFoot: Walker | null = null;
  private footCam = createCar();
  private footPed = { id: 999, state: 'walk', pitch: 0, roll: 0, oy: 0, emote: 'wave', variant: 3, shirt: 6, pants: 1, x: 0, z: 0, yaw: 0, phase: 0, pace: 0 } as unknown as Ped;
  private footM = [mat4(), mat4(), mat4(), mat4(), mat4()];
  private roadFolk: { x: number; z: number }[] = [];
  private savedCam = 0;
  /** Where the camera, the minimap and the people look at: you on foot, otherwise the car. */
  get focus(): { x: number; z: number; yaw: number } { return this.onFoot ?? this.car; }
  private beacon: GpuMesh;
  private beam: GpuMesh;
  private arrow: GpuMesh;
  private sWheel: GpuMesh;
  private handL: GpuMesh;
  private handR: GpuMesh;
  private forearm: GpuMesh;
  private cluster: GpuMesh;
  private needle: GpuMesh;
  private kinds: GpuMesh[];
  private pedTorso: GpuMesh[];
  private pedArm: GpuMesh[];
  private pedLeg: GpuMesh;
  private pedM: Mat4[][] = [];
  private pedLocal = mat4();
  private pedPose: PedPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, legL: 0, legR: 0, armL: 0, armR: 0, armLz: 0, armRz: 0 };
  private pedHitBuf: PedHit[] = [];
  private lastHorn = -9;
  /** Seconds left of the headlight flash that comes with the horn (H). */
  flashT = 0;
  private flashM = [mat4(), mat4(), mat4(), mat4()];
  private lastBumpToast = -9;
  private m = Array.from({ length: 16 }, () => mat4());
  private trafficM: Mat4[] = [];
  private lostContext = false;
  /** Diagnostics for tests. */
  frames = 0;

  constructor(readonly canvas: HTMLCanvasElement, public save: Save) {
    this.renderer = new Renderer(canvas);
    this.renderer.setQuality(save.settings.quality);
    this.world = buildWorld();
    this.statics = this.world.chunks.map((c) => this.renderer.upload(c));
    this.world.propGroups.forEach((g) => this.statics.push(this.renderer.upload(groupMesh(g))));
    this.doors = new Doors(this.world.doors);
    this.jobs = new Jobs(this.save.work, landmarkPlaces(this.world.landmarks), shopPlaces(this.world.landmarks), (e) => this.jobEvent(e));
    this.jobs.walkIn = true;
    this.shopDoor = this.renderer.upload(shopDoorMesh());
    this.garageDoor = this.renderer.upload(garageDoorMesh());
    this.podium = this.renderer.upload(podiumMesh());
    const split = CARS.map((c) => splitMesh(carBody(c.id), MAT.GLASS));
    this.bodies = split.map((s) => this.renderer.upload(s[0]));
    this.glasses = split.map((s) => this.renderer.upload(s[1]));
    this.cabins = CARS.map((c) => this.renderer.upload(cockpitMesh(c.id)));
    this.wheel = this.renderer.upload(wheelMesh());
    this.wheels = CARS.map((c) => this.renderer.upload(wheelMesh(c.id)));
    this.flame = this.renderer.upload(flameMesh());
    this.puff = this.renderer.upload(puffMesh());
    { const cb = new MeshBuilder(); cb.box(0, 0, 0, 1, 1, 1, [1, 1, 1]); this.cube = this.renderer.upload(cb.build()); }
    this.copMesh = this.renderer.upload(trafficMesh(0, true));
    this.police.onStars = (s, before) => this.onStars(s, before);
    this.police.onBusted = () => this.getBusted();
    this.backfire = this.renderer.upload(backfireMesh());
    this.fx.onPop = (st) => this.audio.play('pop', st);
    this.beacon = this.renderer.upload(beaconMesh());
    this.beam = this.renderer.upload(beamMesh());
    this.arrow = this.renderer.upload(arrowMesh());
    this.sWheel = this.renderer.upload(steeringWheelMesh());
    this.handL = this.renderer.upload(handMesh(-1));
    this.handR = this.renderer.upload(handMesh(1));
    this.forearm = this.renderer.upload(forearmMesh());
    this.cluster = this.renderer.upload(clusterMesh());
    this.needle = this.renderer.upload(needleMesh());
    this.kinds = [0, 1, 2, 3, 4, 5].map((k) => this.renderer.upload(trafficMesh(k)));
    this.pedTorso = VARIANTS.map((v) => this.renderer.upload(torsoMesh(v)));
    this.pedArm = SKINS.map((_, i) => this.renderer.upload(armMesh(i)));
    this.pedLeg = this.renderer.upload(legMesh());
    this.traffic = new Traffic(this.trafficCount());
    this.trafficM = this.traffic.cars.map(() => mat4());
    this.peds = new Pedestrians(this.pedCount(), 31, { x: -4.5, z: -50 }, this.world.colliders);
    this.input.tilt = this.tilt;
    this.audio.hook = (n, s) => this.haptics.sfx(n, s);
    this.applySettings();
    this.input.onCommand = (c) => this.command(c);
    this.input.attach();
    canvas.addEventListener('pointerdown', this.dragStart);
    window.addEventListener('pointermove', this.dragMove);
    window.addEventListener('pointerup', this.dragEnd);
    canvas.addEventListener('webglcontextlost', this.onLost);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.lostContext = true;
  };

  get spec(): CarSpec {
    return CARS.find((c) => c.id === this.save.garage.car) ?? CARS[0];
  }
  private get carIndex() {
    return CARS.indexOf(this.spec);
  }
  private trafficCount() {
    return { off: 0, light: 12, normal: 28 }[this.save.settings.traffic];
  }

  private pedCount() {
    return { off: 0, few: 30, many: 70 }[this.save.settings.people];
  }

  applySettings() {
    const s = this.save.settings;
    this.renderer.setQuality(s.quality);
    this.audio.settings(s.volume, s.engine, s.muted);
    this.car.manual = this.input.manual = s.transmission === 'manual';
    this.hud.manual = this.car.manual;
    this.haptics.enabled = s.haptics;
    this.fx.quality = s.quality === 'low' ? 0.45 : 1;
    this.police.enabled = s.police || this.mission?.mode === 'getaway';
    this.tilt.sens = s.tiltSens;
    this.input.useTilt = s.steering === 'tilt';
  }

  persist() {
    return writeSave(this.save);
  }

  // ---- scene control -------------------------------------------------------

  toAttract() {
    this.scene = 'attract';
    this.paused = false;
    this.input.capture = false;
    this.input.clear();
    this.ended = false;
    this.progress = null;
    this.hud.countdown = '';
    this.car = createCar(-4.5, -50, 0);
    this.car.manual = this.input.manual;
    this.newTraffic();
  }

  toGarage() {
    this.scene = 'garage';
    this.input.capture = false;
  }

  private newTraffic(avoid = { x: -4.5, z: -50 }, cap = Infinity) {
    this.traffic = new Traffic(Math.min(this.trafficCount(), cap), 7 + this.frames % 5, avoid);
    this.trafficM = this.traffic.cars.map(() => mat4());
    this.peds = new Pedestrians(this.pedCount(), 31 + (this.frames % 5), avoid, this.world.colliders);
  }

  start(id: string) {
    const mission = missionById(id);
    this.mission = mission;
    this.save.lastMission = mission.id;
    this.persist();
    this.scene = 'play';
    this.paused = false;
    this.ended = false;
    this.endTimer = 0;
    this.car = createCar(mission.start.x, mission.start.z, mission.start.yaw);
    this.applySettings();
    this.newTraffic(mission.start, mission.traffic);
    this.progress = startMission(mission);
    this.countdown = mission.mode === 'free' ? 0 : 3.6;
    this.cam.mode = 0;
    this.cam.reset(this.car);
    this.hud.camera = CAMERA_MODES[0];
    this.hud.message = '';
    this.hud.messageT = 0;
    this.input.capture = true;
    this.input.clear();
    this.tilt.calibrate();
    this.acc = 0;
    this.fx.reset();
    this.doors.reset();
    this.jobs.reset();
    this.fuel.reset();
    this.pumpState = null; this.hidden.clear();
    this.fuelLevel = 0; this.fuelPay = 0; this.stuckT = 0; this.visit = null;
    this.waypoint = null;
    this.pax = [];
    this.rider = null;
    this.police.reset();
    this.police.enabled = this.save.settings.police || mission.mode === 'getaway';
    if (mission.wanted) this.police.setHeat(mission.wanted);
    this.onFoot = null;
    this.hud.onFoot = false;
    if (mission.mode === 'free') this.toast('Free drive. Press R if you get stuck.');
  }

  restart() {
    this.start(this.mission.id);
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.input.clear();
    if (p) this.audio.update(null, 0);
  }

  /** Burn fuel while driving, warn when it runs low, fill up beside a pump, and send help when stuck empty. */
  private updateFuel(dt: number, throttle: number) {
    const f = this.fuel, car = this.car;
    const speed = Math.abs(car.forward);
    if (!this.onFoot) f.burn(dt, throttle, speed, car.boosting);
    // Warnings when the level drops into a new band.
    const lvl = f.empty ? 3 : f.share < CRITICAL ? 2 : f.share < LOW ? 1 : 0;
    if (lvl > this.fuelLevel) {
      const st = this.nearestStation(car.x, car.z);
      if (lvl === 1) {
        this.toast(`Low fuel. ${st.name} is marked on the map`);
        if (!this.waypoint) this.waypoint = { x: st.x, z: st.z, name: st.name };
        this.audio.play('click');
      } else if (lvl === 2) this.toast('Almost out of fuel!');
      else this.toast('Out of fuel. Roadside help is coming');
    }
    this.fuelLevel = f.share >= LOW + 0.05 ? 0 : lvl;
    // Pumps.
    let pi = -1, pd = Infinity;
    const pumps = this.pumps;
    for (let i = 0; i < pumps.length; i++) {
      const d = Math.hypot(pumps[i].x - car.x, pumps[i].z - car.z);
      if (d < pd) { pd = d; pi = i; }
    }
    if (pd > 24) this.visit = null;
    else if (!this.visit) this.visit = { pump: pi, hint: false, full: false, broke: false, pity: false, said: 0 };
    const v = this.visit;
    if (v && pd < PUMP_RANGE && speed < PUMP_SPEED && !this.onFoot) {
      if (f.litres < TANK - 0.2) {
        const cash = this.jobs.work.cash;
        if (cash < 1 && f.litres < 5 && !v.pity) {
          v.pity = true; f.litres += 8;
          this.toast('The attendant gives you 8 litres. Pay him back later');
        } else {
          const r = f.refuel(dt, cash - this.fuelPay);
          this.fuelPay += r.cost;
          while (this.fuelPay >= 1 && this.jobs.spend(1)) this.fuelPay -= 1;
          if (r.litres > 0) {
            v.said += dt;
            if (v.said > 0.3) {
              v.said = 0;
              this.toast(`Filling up  ${f.litres.toFixed(0)} / ${TANK} L`);
              this.audio.play('click');
            }
          }
          if (r.broke && !v.broke) { v.broke = true; this.toast('Not enough cash for more fuel'); this.persist(); }
          if (r.full && !v.full) { v.full = true; this.fuelPay = 0; this.toast('Tank full. Thank you!'); this.audio.play('cash'); this.persist(); }
        }
      }
    } else if (v && pd < 14 && f.share < 0.6 && !v.hint && !this.onFoot) {
      v.hint = true;
      this.toast('Stop beside a pump to fill up');
    }
    // Stuck empty: a tow truck takes you to the nearest station for a small fee.
    if (f.empty && speed < 1.5) this.stuckT += dt; else this.stuckT = 0;
    if (this.stuckT > 6) {
      this.stuckT = 0;
      const st = this.nearestStation(car.x, car.z), p = st.pumps[0];
      const manual = car.manual, nitro = car.nitro;
      this.car = createCar(p.x - 2.6, p.z, 0);
      this.car.manual = manual; this.car.nitro = nitro;
      f.reset(12);
      const fee = Math.min(Math.floor(this.jobs.work.cash), 60);
      if (fee > 0) this.jobs.spend(fee);
      this.fuelLevel = 0;
      this.toast(fee > 0 ? `Towed to ${st.name}. Fee ${fee} EGP` : `Towed to ${st.name}. Free this time`);
      this.audio.play('thud');
      this.persist();
    }
  }

  /** Every pump with its state: boom is -1 while intact, then the seconds since it blew up. */
  private pumpState: { x: number; z: number; boom: number; fuse: number }[] | null = null;
  private hidden = new Map<number, number>();
  private blastM: Mat4[] = [];
  /** How the rider feels about your driving, and how scared they look right now (0..1). */
  private ride = new Ride();
  private paxScare = 0;
  /** Street furniture that has been knocked over and is lying (or still falling) on the ground. */
  private fallen: { prop: Prop; gpu: GpuMesh; age: number; dx: number; dz: number; hit: number; m: Mat4 }[] = [];
  private blastI = 0;
  private pumpList() {
    if (!this.pumpState) this.pumpState = this.world.stations.flatMap((s) => s.pumps.map((p) => ({ x: p.x, z: p.z, boom: -1, fuse: -1 })));
    return this.pumpState;
  }
  private get pumps() { return this.pumpList().filter((p) => p.boom < 0); }

  /** The people who work at the pumps: one on each island, facing the cars. */
  private attendants() {
    const out: { id: number; x: number; z: number; yaw: number }[] = [];
    for (const s of this.world.stations) {
      for (let k = 0; k < 2; k++) {
        const a = s.pumps[k * 2], b = s.pumps[k * 2 + 1];
        out.push({ id: s.id * 2 + k, x: a.x, z: (a.z + b.z) / 2, yaw: k === 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
    }
    return out;
  }

  /** A hard hit on a pump sets it off. */
  private checkPumpHit() {
    const car = this.car;
    if (car.impact < 7) return;
    for (const p of this.pumpList()) {
      if (p.boom >= 0) continue;
      for (const off of [1.35, 0, -1.35]) {
        const x = car.x + Math.sin(car.yaw) * off, z = car.z + Math.cos(car.yaw) * off;
        if (Math.hypot(p.x - x, p.z - z) < 2.4) { this.blow(p, true); return; }
      }
    }
  }

  private blow(p: { x: number; z: number; boom: number; fuse: number }, first: boolean) {
    if (p.boom >= 0) return;
    p.boom = 0; p.fuse = -1;
    this.audio.play('crash', 3);
    this.cam.bump(first ? 12 : 7);
    for (const q of this.pumpList()) {
      if (q.boom < 0 && q.fuse < 0 && Math.hypot(q.x - p.x, q.z - p.z) < 7) q.fuse = 0.35 + Math.random() * 0.4;
    }
    let fled = 0;
    for (const a of this.attendants()) {
      if (Math.hypot(a.x - p.x, a.z - p.z) < 10 && (this.hidden.get(a.id) ?? 0) < this.time) { this.hidden.set(a.id, this.time + 45); fled++; }
    }
    if (!first) return;
    const c = this.car;
    const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1;
    if (d < 8) {
      const k = 14 * (1 - d / 12);
      c.vx += (dx / d) * k; c.vz += (dz / d) * k; c.vy = 3.5; c.nitro = 0;
    }
    const fee = Math.min(Math.floor(this.jobs.work.cash), 150);
    if (fee > 0) this.jobs.spend(fee);
    if (this.police.enabled) this.police.crime(60);
    this.toast(`BOOM! You blew up a pump${fee > 0 ? `. Damages ${fee} EGP` : ''}${fled ? '. The attendants ran away' : ''}`);
    this.persist();
  }

  /** The rider reacts to how you drive: they talk, lean in the corners, and put their hands up when scared. */
  private rideStep(dt: number, controls: { handbrake: boolean }) {
    const a = this.jobs.active, r = this.rider;
    this.paxScare = Math.max(0, this.paxScare - dt / 1.4);
    if (!a || a.kind !== 'taxi' || a.phase !== 'dropoff' || !r || r.state !== 'ride' || this.onFoot || this.scene !== 'play') return;
    const car = this.car;
    const say = this.ride.update(dt, { speed: car.forward, yawRate: car.yawRate, impact: car.impact, handbrake: controls.handbrake });
    if (say) {
      this.toast(`${a.who}: ${say.text}`);
      if (say.mood !== 'good') this.paxScare = say.mood === 'scared' ? 1 : 0.6;
    }
  }

  /** Turn the hits the physics recorded into falling props, dust, a crash sound and a rebuilt street mesh. */
  private processBreaks(dt: number) {
    if (breakQueue.length) {
      const dirty = new Set<number>();
      for (const q of breakQueue.splice(0)) {
        const p = q.prop;
        dirty.add(p.group);
        this.fallen.push({ prop: p, gpu: this.renderer.upload(p.mesh), age: 0, dx: -q.nx, dz: -q.nz, hit: q.hit, m: mat4() });
        if (this.fallen.length > 80) { const old = this.fallen.shift()!; this.renderer.free(old.gpu); }
        this.audio.play('crash', Math.min(14, q.hit + 3));
        this.cam.bump(Math.min(8, q.hit * 0.5));
        for (let n = 0; n < 5; n++) this.fx.puffs.push({ x: p.x + (Math.random() - 0.5), y: CURB + 0.3 + Math.random() * 0.8, z: p.z + (Math.random() - 0.5), vx: (Math.random() - 0.5) * 2 + q.nx * -1.5, vy: 0.6 + Math.random(), vz: (Math.random() - 0.5) * 2 + q.nz * -1.5, age: 0, life: 0.9 });
        if (q.hit > 6 && this.police.enabled && !this.onFoot) this.police.crime(CRIME.crash);
      }
      for (const g of dirty) {
        const ix = this.world.chunks.length + g;
        this.renderer.free(this.statics[ix]);
        this.statics[ix] = this.renderer.upload(groupMesh(this.world.propGroups[g]));
      }
    }
    for (const f of this.fallen) f.age += dt;
  }

  /** Lamp posts and signs topple over like trees; bins, hydrants and benches are thrown and tumble. */
  private fallenItems(items: DrawItem[]) {
    const f0 = this.focus;
    for (const f of this.fallen) {
      const p = f.prop;
      if (Math.abs(p.x - f0.x) > 120 || Math.abs(p.z - f0.z) > 120) continue;
      const u = Math.min(1, f.age / (p.tall ? 1.1 : 0.55));
      const th = (p.tall ? 1.5 * u * u : 1.45 * (1 - (1 - u) * (1 - u))) + (p.tall && u >= 1 ? 0 : 0);
      const slide = p.tall ? 0.25 * u : Math.min(5, f.hit * 0.45) * (1 - Math.exp(-4 * f.age)) * 0.25;
      const lift = p.tall ? 0 : Math.max(0, Math.sin(Math.min(1, f.age / 0.5) * Math.PI)) * Math.min(1.4, f.hit * 0.12);
      // Rotation about the horizontal axis k = up x dir, tipping the top towards dir.
      const kx = f.dz, kz = -f.dx, c = Math.cos(th), s = Math.sin(th), t = 1 - c;
      const m = f.m;
      m[0] = c + kx * kx * t; m[1] = kz * s; m[2] = kx * kz * t;       m[3] = 0;
      m[4] = -kz * s;         m[5] = c;      m[6] = kx * s;           m[7] = 0;
      m[8] = kx * kz * t;     m[9] = -kx * s; m[10] = c + kz * kz * t; m[11] = 0;
      const px = p.x, py = CURB, pz = p.z;
      m[12] = px + f.dx * slide - (m[0] * px + m[4] * py + m[8] * pz);
      m[13] = py + lift - (m[1] * px + m[5] * py + m[9] * pz);
      m[14] = pz + f.dz * slide - (m[2] * px + m[6] * py + m[10] * pz);
      m[15] = 1;
      items.push({ mesh: f.gpu, model: m });
    }
  }

  private updateBlasts(dt: number) {
    for (const p of this.pumpList()) {
      if (p.boom >= 0) p.boom += dt;
      else if (p.fuse >= 0) { p.fuse -= dt; if (p.fuse <= 0) this.blow(p, false); }
    }
  }

  /** Attendants at the pumps, and the fire and wreck of any pump that blew up. */
  private stationItems(items: DrawItem[], glow: DrawItem[], car: CarState) {
    this.blastI = 0;
    const M = () => { if (this.blastI >= this.blastM.length) this.blastM.push(mat4()); return this.blastM[this.blastI++]; };
    const ped = this.paxPed, f = this.focus, t = this.time;
    for (const a of this.attendants()) {
      const dx = a.x - f.x, dz = a.z - f.z;
      if (Math.abs(dx) > 70 || Math.abs(dz) > 70 || (this.hidden.get(a.id) ?? 0) > t) continue;
      let Ms = this.keeperM.get(1000 + a.id);
      if (!Ms) this.keeperM.set(1000 + a.id, (Ms = [mat4(), mat4(), mat4(), mat4(), mat4()]));
      const cd = Math.hypot(car.x - a.x, car.z - a.z);
      ped.x = a.x; ped.z = a.z; ped.phase = a.id; ped.pace = 0;
      ped.variant = (a.id * 3 + 1) % VARIANTS.length; ped.shirt = 3; ped.pants = 1;
      const near = cd < 9 && !this.onFoot;
      ped.state = near ? 'react' : 'wait';
      ped.emote = 'wave';
      ped.yaw = near ? Math.atan2(car.x - a.x, car.z - a.z) : a.yaw;
      this.personItems(items, ped, Ms, CURB + 0.14);
    }
    for (const p of this.pumpList()) {
      if (p.boom < 0 || Math.abs(p.x - f.x) > 120 || Math.abs(p.z - f.z) > 120) continue;
      // the burnt pump
      items.push({ mesh: this.cube, model: compose(M(), p.x, CURB + 0.9, p.z, 0, 0, 0, 0.95, 1.8, 1.05), tint: [0.06, 0.055, 0.05] });
      if (p.boom < 0.9) {
        const k = p.boom / 0.9, sz = 2 + k * 8;
        glow.push({ mesh: this.puff, model: compose(M(), p.x, CURB + 1.5 + k * 1.5, p.z, 0, 0, 0, sz, sz, sz), tint: [1, 0.72, 0.25], alpha: (1 - k) * 0.85 });
      }
      if (p.boom < 30) {
        const fade = Math.min(1, (30 - p.boom) / 6);
        for (let i = 0; i < 3; i++) {
          const w = Math.sin(t * 9 + i * 2.1 + p.x), h = 0.6 + (Math.sin(t * 6 + i * 1.7) + 1) * 0.4;
          const sz = (1.1 + i * 0.35) * h * fade + 0.2;
          glow.push({ mesh: this.puff, model: compose(M(), p.x + w * 0.2, CURB + 1.9 + i * 0.8 * h, p.z + Math.cos(t * 7 + i) * 0.2, 0, 0, 0, sz, sz * 1.3, sz), tint: i === 0 ? [1, 0.35, 0.08] : [1, 0.6, 0.15], alpha: 0.5 * fade });
        }
      }
    }
  }

  nearestStation(x: number, z: number) {
    let best = this.world.stations[0], bd = Infinity;
    for (const s of this.world.stations) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  toast(text: string) {
    this.hud.message = text;
    this.hud.messageT = 2.2;
  }

  /** Messages from the jobs system: show them, play a sound and save the money. */
  private jobEvent(e: JobEvent) {
    this.toast(e.text);
    this.audio.play(e.type === 'paid' ? 'cash' : e.type === 'late' ? 'thud' : 'click');
    if (e.type === 'paid') this.persist();
    this.paxEvent(e);
  }

  /** Mark a place on the map. A beacon shows it in the street and the minimap shows where it is. */
  setWaypoint(w: { x: number; z: number; name: string } | null) {
    this.waypoint = w;
    if (w) this.toast('Waypoint set: ' + w.name);
  }

  /** The counter (or garage bench) you are standing at inside a shop, if any. */
  serveNear(): Door | null {
    if (this.scene !== 'play') return null;
    const x = this.onFoot ? this.onFoot.x : this.car.x, z = this.onFoot ? this.onFoot.z : this.car.z;
    const y = this.onFoot ? this.onFoot.y : 0;
    if (y > 2) return null;
    for (const d of this.doors.list) {
      if (Math.abs(d.serve.x - x) > 3.5 || Math.abs(d.serve.z - z) > 3.5) continue;
      if (Math.hypot(d.serve.x - x, d.serve.z - z) <= 3.2) return d;
    }
    return null;
  }

  /** What each kind of place sells: an energy item that refills the nitro. Other shops just chat. */
  private static MENU: { [type: string]: { item: string; price: number } } = {
    pizza: { item: 'a pizza slice', price: 40 }, burger: { item: 'a burger', price: 45 }, coffee: { item: 'a coffee', price: 25 },
    bakery: { item: 'a croissant', price: 20 }, kebab: { item: 'a shawarma', price: 35 }, market: { item: 'an energy drink', price: 20 },
    garage: { item: 'a full service', price: 80 },
  };
  private static CHAT: { [type: string]: string[] } = {
    pharmacy: ['Stay healthy and drive safe!', 'Need anything? Just ask.', 'We open every day, even holidays.'],
    flowers: ['Fresh flowers arrive every morning.', 'Roses are our best seller.', 'A bouquet makes any day better.'],
    books: ['Looking for something to read?', 'Quiet corner upstairs if you want to sit.', 'New novels came in this week.'],
    tech: ['The fastest phones in town.', 'Ask me about our new gadgets.', 'Everything here comes with a warranty.'],
    pizza: ['Hot out of the oven!'], burger: ['Best burgers in the city!'], coffee: ['Fresh beans every day.'],
    bakery: ['Still warm from the oven.'], kebab: ['Grilled to order!'], market: ['Fresh deliveries every day.'], garage: ['Your car is in good hands.'],
  };

  /** F at the counter: buy what the place sells, or have a chat. */
  private serve(d: Door) {
    const m = Game.MENU[d.type];
    const lines = Game.CHAT[d.type] ?? ['Welcome!'];
    const line = lines[this.chat++ % lines.length];
    this.audio.play('click');
    if (!m) return this.toast(`${d.name}: "${line}"`);
    if (this.car.nitro >= 99.5) return this.toast(`${d.name}: "${line}" Your nitro is already full.`);
    if (!this.jobs.spend(m.price)) return this.toast(`${d.name}: ${m.item} costs ${m.price} EGP. You have ${Math.floor(this.save.work.cash)} EGP. Earn more with the phone jobs.`);
    this.car.nitro = 100;
    this.persist();
    this.audio.play('cash');
    this.toast(`Bought ${m.item} for ${m.price} EGP. Nitro full. "${line}"`);
  }

  /** The people who work in the shops you can see, standing at their counter. */
  private keeperItems(items: DrawItem[], car: CarState) {
    const f = this.focus, ped = this.paxPed;
    for (const d of this.doors.list) {
      const dx = d.keeper.x - f.x, dz = d.keeper.z - f.z, dist = Math.hypot(dx, dz);
      if (dist > 45) continue;
      let M = this.keeperM.get(d.id);
      if (!M) this.keeperM.set(d.id, (M = [mat4(), mat4(), mat4(), mat4(), mat4()]));
      ped.x = d.keeper.x; ped.z = d.keeper.z; ped.phase = 0; ped.pace = 0;
      ped.variant = (d.id * 5 + 3) % VARIANTS.length;
      ped.shirt = d.kind === 'garage' ? 7 : (d.id * 7 + 2) % SHIRTS.length;
      ped.pants = (d.id * 3) % PANTS.length;
      const near = dist < 9 && this.insideDoor === d.id;
      ped.state = near ? 'react' : 'wait';
      ped.emote = 'wave';
      // turn to face you when you walk in
      ped.yaw = near ? Math.atan2(-dx, -dz) : d.keeper.yaw;
      this.personItems(items, ped, M, CURB);
    }
    void car;
  }

  private carRef() { const c = this.car; return { x: c.x, z: c.z, yaw: c.yaw, speed: Math.abs(c.forward) }; }

  /** The people of a job follow what the job does. */
  private paxEvent(e: JobEvent) {
    const a = this.jobs.active, r = this.rider;
    if (e.type === 'accepted' && a) {
      const at = a.kind === 'taxi' ? a.from : a.to;
      const n = VARIANTS.length;
      const p = new Passenger(at.x, at.z, Math.floor(Math.random() * n), Math.floor(Math.random() * SHIRTS.length), Math.floor(Math.random() * PANTS.length));
      this.pax.push(p);
      this.rider = p;
      this.riderAt = at;
    } else if (!r) return;
    else if (e.type === 'boarding') r.call();
    else if (e.type === 'boardfail') r.recall();
    else if (e.type === 'picked') { r.snapIn(); if (a?.kind === 'taxi') { this.ride.reset(); this.jobs.ride = this.ride; this.paxScare = 0; } }
    else if (e.type === 'paid' || e.type === 'late' || e.type === 'cancelled') {
      const at = this.riderAt;
      if (r.inCar) r.getOut(this.carRef());
      else if (at && at.nx !== undefined && at.nz !== undefined) r.leave(-at.nx, -at.nz, 5);
      else r.leave(1, 0, 5);
      this.rider = null;
      this.jobs.ride = null;
    }
  }
  private riderAt: { nx?: number; nz?: number } | null = null;

  private command(c: Command) {
    if (c === 'hornUp') { this.audio.hornOff(); return; }
    if (this.scene !== 'play') return;
    if (c === 'pause') return this.hooks.pauseToggle();
    if (c === 'phone') return this.hooks.phoneToggle();
    if (c === 'map') return this.hooks.mapToggle();
    if (this.paused || this.ended) return;
    if (c === 'use') return this.useCar();
    if (c === 'accept') { if (this.jobs.accept()) this.audio.play('click'); return; }
    if (c === 'decline') { if (this.jobs.decline()) this.audio.play('click'); return; }
    if (this.onFoot && (c === 'camera' || c === 'gearUp' || c === 'gearDown')) {
      if (c === 'camera') this.toast('The camera is fixed while you walk');
      return;
    }
    if (c === 'camera') {
      this.cam.mode = (this.cam.mode + 1) % CAMERA_MODES.length;
      this.hud.camera = CAMERA_MODES[this.cam.mode];
      this.toast('Camera: ' + this.hud.camera);
    } else if (c === 'reset') {
      if (this.onFoot) {
        const e = exitSpot(this.car);
        this.onFoot = createWalker(e.x, e.z, e.yaw);
        return this.toast('Back beside your car');
      }
      const p = nearestLane(this.car.x, this.car.z, this.car.yaw);
      const manual = this.car.manual, nitro = this.car.nitro;
      this.car = createCar(p.x, p.z, p.yaw);
      this.car.manual = manual;
      this.car.nitro = nitro;
      this.cam.reset(this.car);
      this.toast('Back on the road');
    } else if (c === 'zoomIn' || c === 'zoomOut') {
      const s = this.save.settings;
      s.camDistance = clamp(s.camDistance + (c === 'zoomIn' ? -1 : 1), 5, 14);
      this.persist();
    } else if (c === 'time') {
      const order = ['cycle', 'sunset', 'day', 'night'] as const;
      this.timeMode = order[(order.indexOf(this.timeMode) + 1) % 4];
      if (this.timeMode === 'sunset') this.clock = 17.9;
      else if (this.timeMode === 'day') this.clock = 12;
      else if (this.timeMode === 'night') this.clock = 23;
      this.toast(this.timeMode === 'cycle' ? 'Time: the day passes' : `Time: ${this.timeMode}`);
    } else if (c === 'mirrors') {
      const s = this.save.settings, order = ['off', 'cockpit', 'all'] as const;
      s.mirrors = order[(order.indexOf(s.mirrors) + 1) % 3];
      this.toast(s.mirrors === 'off' ? 'Mirrors off' : s.mirrors === 'cockpit' ? 'Mirrors: cockpit view' : 'Mirrors: all views');
      this.persist();
    } else if (c === 'lights') {
      const order = ['auto', 'on', 'off'] as const;
      this.lightMode = order[(order.indexOf(this.lightMode) + 1) % 3];
      this.toast(this.lightMode === 'auto' ? 'Headlights: auto (on at night)' : `Headlights: ${this.lightMode}`);
    } else if (c === 'horn') {
      if (this.time - this.lastHorn < 0.12) return; // a tap is a short honk, holding H keeps it going
      this.lastHorn = this.time;
      this.flashT = 0.4;
      this.audio.play('horn');
      this.peds.honk(this.car);
    } else if (c === 'hornUp') {
      this.audio.hornOff();
    } else if (c === 'gearUp' || c === 'gearDown') {
      if (!shiftGear(this.car, this.spec, c === 'gearUp' ? 1 : -1)) this.toast(c === 'gearUp' ? 'Cannot shift up' : 'Slow down first');
      else this.fx.shift(this.car, this.lastThrottle);
    }
  }

  /** The door F would work right now, if any. On foot: any door close by, unless the car is closer. In the car: a closed garage door ahead. */
  useDoor(): Door | null {
    if (this.scene !== 'play') return null;
    if (this.onFoot) {
      const d = this.doors.nearest(this.onFoot.x, this.onFoot.z, false);
      if (!d) return null;
      return nearCar(this.onFoot, this.car) && distToCar(this.onFoot, this.car) < Math.hypot(d.x - this.onFoot.x, d.z - this.onFoot.z) ? null : d;
    }
    const d = this.doors.nearest(this.car.x, this.car.z, true);
    return d && !d.want ? d : null;
  }

  /** F: open or close a door, get out of the car, or get back in when you are standing next to it. */
  useCar() {
    if (this.scene !== 'play' || this.paused || this.ended || this.countdown > 0) return;
    const door = this.useDoor();
    const sv = door ? null : this.serveNear();
    if (sv) return this.serve(sv);
    if (door) {
      const now = this.doors.toggle(door);
      this.audio.play(door.kind === 'garage' ? 'thud' : 'click');
      this.toast(now ? (door.kind === 'garage' ? 'Garage door opening' : 'Door opened') : 'Door closed');
      return;
    }
    if (this.onFoot) {
      if (!nearCar(this.onFoot, this.car)) return this.toast(`Too far from your car (${Math.round(distToCar(this.onFoot, this.car))} m). Walk to it and press F.`);
      this.onFoot = null;
      this.cam.mode = this.savedCam;
      this.hud.camera = CAMERA_MODES[this.cam.mode];
      this.cam.reset(this.car);
      this.audio.play('click');
      this.toast('Back in the car');
      return;
    }
    if (this.mission.mode !== 'free') return this.toast('You can only get out in Free Drive');
    if (this.police.stars > 0) return this.toast('Lose the police first');
    if (!canExit(this.car)) return this.toast('Stop the car first');
    const e = exitSpot(this.car);
    this.onFoot = createWalker(e.x, e.z, e.yaw);
    this.savedCam = this.cam.mode;
    this.cam.mode = 0;
    this.input.clear();
    this.audio.play('click');
    this.toast('On foot. Press F next to your car to get back in.');
  }

  // ---- garage drag -----------------------------------------------------------

  private dragStart = () => {
    if (this.scene === 'garage') this.dragging = true;
  };
  private dragMove = (e: PointerEvent) => {
    if (this.dragging) this.garageYaw += e.movementX * 0.01;
  };
  private dragEnd = () => {
    this.dragging = false;
  };

  // ---- loop ----------------------------------------------------------------------

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.lostContext || document.hidden) return;
    this.frames++;
    this.update(dt);
    this.draw();
  };

  private update(dt: number) {
    const h = this.hud;
    h.messageT = Math.max(0, h.messageT - dt);
    if (this.scene === 'garage') {
      if (!this.dragging) this.garageYaw += dt * 0.35;
      this.audio.setSiren(0);
      this.audio.update(null, 0);
      return;
    }
    if (this.scene === 'attract') {
      this.time += dt;
      this.peds.update(dt, this.time, null);
      this.traffic.update(dt, this.time, null, this.peds.inRoad);
      this.audio.setSiren(0);
      this.audio.update(null, 0);
      return;
    }
    if (this.paused) { this.audio.setSiren(0); return; }
    const car = this.car;
    const spec = this.spec;
    const live = this.countdown <= 0 && !this.ended;
    const raw = live ? this.input.read() : this.ended ? { ...NO_CONTROLS, handbrake: true } : NO_CONTROLS;
    const fuelOn = this.mission.mode === 'free';
    // An empty tank means no engine: no throttle, no nitro.
    const controls = fuelOn && this.fuel.empty ? { ...raw, throttle: 0, nitro: false } : raw;
    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(Math.max(this.countdown, 0));
      if (this.countdown <= 0.0) {
        h.countdown = 'GO!';
        h.messageT = 0;
        this.audio.play('go');
        this.countdown = 0;
        setTimeout(() => { if (this.scene === 'play' && !this.ended) h.countdown = ''; }, 800);
      } else if (before !== after || h.countdown === '') {
        h.countdown = String(Math.min(3, after));
        if (before !== after || h.countdown === '3') this.audio.play('beep');
      }
    }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps++ < 14) {
      this.acc -= STEP;
      this.time += STEP;
      stepCar(car, spec, this.onFoot ? { ...NO_CONTROLS, handbrake: true } : controls, this.world.colliders, STEP);
      if (this.onFoot) stepWalker(this.onFoot, controls, this.world.colliders, car, STEP);
      this.pedHitBuf.length = 0;
      const bumped = this.peds.update(STEP, this.time, car, this.pedHitBuf);
      if (bumped.length) this.onPedHit(bumped[0]);
      this.roadFolk.length = 0;
      for (const q of this.peds.inRoad) this.roadFolk.push(q);
      if (this.onFoot && walkerGround(this.onFoot) === 0) this.roadFolk.push(this.onFoot);
      this.traffic.update(STEP, this.time, car, this.roadFolk);
      const hit = this.traffic.collide(car);
      if (hit > car.impact) car.impact = hit;
      if (live && this.police.enabled) {
        if (hit > 6) this.police.crime(CRIME.crash);
        this.jobs.bump(hit);
        this.police.update(STEP, car, this.world.colliders);
        for (const cop of this.police.cops) this.traffic.collide(cop.car);
      }
      if (live && this.progress) this.missionStep(STEP);
      if (car.impact >= 7) this.checkPumpHit();
    }
    if (steps > 14) this.acc = 0;
    this.updateBlasts(dt);
    this.processBreaks(dt);
    this.updateClock(dt);
    if (fuelOn && live) this.updateFuel(dt, controls.throttle);
    this.fx.update(dt, car, this.onFoot ? 0 : controls.throttle);
    this.doors.update(dt);
    if (this.waypoint && Math.hypot(this.waypoint.x - this.focus.x, this.waypoint.z - this.focus.z) < 14) { this.toast('You have arrived'); this.waypoint = null; }
    {
      const ref = this.carRef();
      for (const p of this.pax) p.update(dt, ref);
      this.pax = this.pax.filter((p) => !p.done);
      if (this.rider && this.rider.state === 'ride' && this.jobs.active?.phase === 'boarding') this.jobs.board();
    }
    this.rideStep(dt, controls);
    if (this.mission.mode === 'free') this.jobs.update(dt, { x: this.focus.x, z: this.focus.z, speed: this.onFoot ? 0 : Math.abs(car.forward), onFoot: !!this.onFoot });
    if (this.onFoot) {
      const fl = walkerFloor(this.onFoot);
      if (fl !== this.lastFloor && Math.abs(this.onFoot.y - (0.18 + fl * 4.5)) < 0.3) {
        if (fl > 0 || this.lastFloor > 0) this.toast(fl > 0 ? `Floor ${fl}` : 'Ground floor');
        this.lastFloor = fl;
      }
    } else this.lastFloor = 0;
    {
      // Walking into a shop: the person at the counter welcomes you.
      const x = this.onFoot ? this.onFoot.x : car.x, z = this.onFoot ? this.onFoot.z : car.z, y = this.onFoot ? this.onFoot.y : 0;
      let inId = -1;
      if (y < 4) for (const d of this.doors.list) if (x > d.room.x0 && x < d.room.x1 && z > d.room.z0 && z < d.room.z1) { inId = d.id; break; }
      if (inId !== this.insideDoor) {
        this.insideDoor = inId;
        if (inId >= 0) {
          const d = this.doors.list[inId];
          this.toast(`Welcome to ${d.name}!`);
          this.audio.play('beep');
        }
      }
      const sv = this.serveNear();
      if (sv && this.time - (this.serveHintAt.get(sv.id) ?? -99) > 20) {
        this.serveHintAt.set(sv.id, this.time);
        const m = Game.MENU[sv.type];
        this.toast(m ? `Press F to buy ${m.item} (${m.price} EGP)` : 'Press F to talk');
      }
    }
    {
      const d = this.useDoor();
      if (d && this.time - (this.doorHintAt.get(d.id) ?? -99) > 25) {
        this.doorHintAt.set(d.id, this.time);
        this.toast(d.kind === 'garage' ? 'Press F to open the garage door' : 'Press F to open the door');
      }
    }
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    {
      let nearest = Infinity;
      if (this.police.stars > 0) for (const c of this.police.cops) nearest = Math.min(nearest, c.dist);
      this.audio.setSiren(nearest < 170 ? Math.pow(1 - nearest / 170, 1.3) : 0);
    }
    this.lastThrottle = controls.throttle;
    if (car.impact > 2.5) {
      this.audio.play('crash', car.impact);
      this.cam.bump(car.impact);
    }
    car.impact = 0;
    if (this.ended) {
      this.endTimer -= dt;
      if (this.endTimer <= 0 && this.progress) this.finish();
    }
    if (this.onFoot) {
      const f = this.footCam, w = this.onFoot;
      f.x = w.x; f.z = w.z; f.yaw = w.yaw; f.y = w.y;
      this.cam.update(f, Math.min(this.save.settings.camDistance, 5.5), this.world.colliders, dt, this.time, SEATS(spec.id));
    } else this.cam.update(car, this.save.settings.camDistance, this.world.colliders, dt, this.time, SEATS(spec.id));
    this.audio.setInterior(!this.onFoot && this.cam.mode === 2);
    this.audio.update(this.paused || this.onFoot ? null : car, controls.throttle);
    this.updateHud();
  }

  private onPedHit(h: PedHit) {
    this.police.crime(CRIME.pedestrian);
    this.audio.play('thud');
    this.cam.bump(Math.min(8, 2 + h.speed * 0.2));
    if (this.time - this.lastBumpToast > 4) {
      this.lastBumpToast = this.time;
      this.toast('Watch out for people!');
    }
  }

  private missionStep(dt: number) {
    const p = this.progress!;
    const ev = stepMission(p, this.car, speedKmh(this.car), dt);
    if (!ev) return;
    if (ev === 'checkpoint') {
      this.audio.play('checkpoint');
      this.toast(`Checkpoint ${p.index} / ${p.mission.route!.length}  +${p.mission.bonus}s`);
    } else {
      this.ended = true;
      this.endTimer = 1.4;
      this.audio.play(ev === 'won' ? 'win' : 'lose');
      this.hud.countdown = ev === 'won' ? (p.mission.mode === 'getaway' ? 'SURVIVED!' : 'FINISH!') : "TIME'S UP";
    }
  }

  /** Wanted level changed. */
  private onStars(s: number, before: number) {
    if (this.scene !== 'play') return;
    if (s > before) {
      this.audio.play('beep');
      this.toast(`WANTED  ${'\u2605'.repeat(s)}`);
    } else if (s === 0) {
      this.audio.play('checkpoint');
      this.toast('You lost the police!');
      const p = this.progress;
      if (p && p.mission.mode === 'getaway' && p.status === 'running' && !this.ended) {
        p.status = 'won';
        p.how = 'escaped';
        this.ended = true;
        this.endTimer = 1.4;
        this.audio.play('win');
        this.hud.countdown = 'ESCAPED!';
      }
    } else this.toast(`WANTED  ${'\u2605'.repeat(s)}`);
  }

  /** A police car held you still for long enough. */
  private getBusted() {
    const p = this.progress;
    if (this.ended || !p || p.status !== 'running') return;
    p.status = 'lost';
    p.how = 'busted';
    this.ended = true;
    this.endTimer = 1.8;
    this.audio.play('lose');
    this.hud.countdown = 'BUSTED';
  }

  private finish() {
    const p = this.progress!;
    this.progress = null;
    const won = p.status === 'won';
    const st = stars(p);
    let newBest = false;
    const prev = this.save.records[p.mission.id];
    if (won) {
      newBest = !prev || p.elapsed < prev.best;
      this.save.records[p.mission.id] = { stars: Math.max(st, prev?.stars ?? 0), best: prev ? Math.min(prev.best, p.elapsed) : p.elapsed };
      this.persist();
    }
    this.hud.countdown = '';
    this.input.capture = false;
    this.hooks.result({
      mission: p.mission, won, stars: st, time: p.elapsed, topSpeed: p.topSpeed, distance: p.distance, newBest,
      best: this.save.records[p.mission.id]?.best ?? 0, hits: this.peds.hits, busted: p.how === 'busted',
    });
  }

  private updateHud() {
    const h = this.hud, c = this.car, p = this.progress;
    h.kmh = speedKmh(c);
    h.rpm = c.rpm;
    h.gear = c.gear;
    h.nitro = c.nitro;
    h.fuelOn = this.mission.mode === 'free';
    h.fuel = this.fuel.share * 100;
    h.fuelL = this.fuel.litres;
    h.boosting = c.boosting;
    h.manual = c.manual;
    h.onFoot = this.onFoot !== null;
    h.wanted = this.police.enabled ? this.police.stars : 0;
    h.spotted = this.police.seen;
    h.bust = this.police.bust / BUST_TIME;
    if (!p) return;
    const m = p.mission;
    h.hasTimer = m.mode !== 'free';
    h.timeLeft = p.timeLeft;
    if (m.mode === 'race') {
      const cp = m.route![Math.min(p.index, m.route!.length - 1)];
      const d = Math.hypot(cp[0] - c.x, cp[1] - c.z);
      h.objective = `CHECKPOINT ${Math.min(p.index + 1, m.route!.length)} / ${m.route!.length}`;
      h.detail = `${Math.round(d)} m`;
      h.progress = p.index / m.route!.length;
    } else if (m.mode === 'getaway') {
      h.objective = this.police.stars > 0 ? 'ESCAPE THE POLICE' : 'YOU LOST THEM';
      h.detail = this.police.stars > 0 ? (this.police.seen ? 'They see you' : 'Out of sight') : '';
      h.progress = 1 - p.timeLeft / m.time;
    } else if (m.mode === 'speed') {
      h.objective = `HOLD ${m.target} KM/H`;
      h.detail = `${p.holding.toFixed(1)} / ${m.hold} s`;
      h.progress = p.holding / m.hold!;
    } else if (this.jobs.active) {
      const a = this.jobs.active, tg = this.jobs.target()!;
      const d = Math.round(Math.hypot(tg.x - this.focus.x, tg.z - this.focus.z));
      h.objective = a.phase === 'boarding' ? `${a.who.toUpperCase()} IS GETTING IN` : a.kind === 'taxi' ? (a.phase === 'pickup' ? `PICK UP ${a.who.toUpperCase()}` : `DROP OFF ${a.who.toUpperCase()}`) : (a.phase === 'pickup' ? `COLLECT ${a.who.toUpperCase()}` : `DELIVER ${a.who.toUpperCase()}`);
      h.detail = `${(a.phase !== 'dropoff' ? a.from : a.to).name}  ${d} m`;
      h.hasTimer = a.phase === 'dropoff';
      h.timeLeft = a.time;
      h.progress = a.phase === 'dropoff' ? 1 - a.time / a.total : 0;
    } else {
      h.objective = this.onFoot ? 'ON FOOT' : this.police.stars > 0 ? 'POLICE CHASE' : 'FREE DRIVE';
      h.detail = this.police.stars > 0 ? (this.police.seen ? 'They see you' : 'Out of sight') : this.onFoot ? (nearCar(this.onFoot, c) ? 'Press F to get in' : `Your car: ${Math.round(distToCar(this.onFoot, c))} m`) : 'Explore the city';
      h.progress = 0;
      h.hasTimer = false;
    }
    const of = this.jobs.offer;
    h.offer = of && this.mission.mode === 'free' ? `${of.kind === 'taxi' ? 'RIDE' : 'DELIVERY'}  ${of.fare} EGP  ${of.metres} m` : '';
    h.offerLeft = of ? of.ttl / 25 : 0;
  }

  // ---- drawing -----------------------------------------------------------------------

  private carItems(items: DrawItem[], pose: Pose, inside: boolean) {
    const spec = this.spec, ix = this.carIndex, m = this.m;
    const tint = hex(this.save.garage.color);
    const s = Math.sin(pose.yaw), c = Math.cos(pose.yaw), r = spec.wheelR;
    if (inside) {
      const seat = COCKPIT[spec.id].eye;
      compose(m[1], pose.x, pose.y, pose.z, pose.yaw, pose.pitch * 0.4, pose.roll * 0.4);
      items.push({ mesh: this.cabins[ix], model: m[1], tint });
      compose(m[2], seat[0], seat[1] - 0.2, seat[2] + 0.5, 0, -0.38, pose.steerAngle * -4.2);
      items.push({ mesh: this.sWheel, model: multiply(m[3], m[1], m[2]) });
      // Your hands stay on the rim and turn with the wheel; the arms stretch back to your shoulders.
      items.push({ mesh: this.handL, model: m[3] });
      items.push({ mesh: this.handR, model: m[3] });
      for (const side of [-1, 1]) {
        const hx = side * 0.157, hy = 0, hz = -0.095, w = m[2];
        const px = w[0] * hx + w[4] * hy + w[8] * hz + w[12];
        const py = w[1] * hx + w[5] * hy + w[9] * hz + w[13];
        const pz = w[2] * hx + w[6] * hy + w[10] * hz + w[14];
        const sx = seat[0] + side * 0.2, sy = seat[1] - 0.22, sz = seat[2] - 0.45;
        const dx = px - sx, dy = py - sy, dz = pz - sz, len = Math.hypot(dx, dy, dz);
        const a = side < 0 ? 9 : 11;
        compose(m[a], sx, sy, sz, Math.atan2(dx, dz), -Math.asin(dy / len), 0, 1, 1, len / 0.65);
        items.push({ mesh: this.forearm, model: multiply(m[a + 1], m[1], m[a]) });
      }
      compose(m[4], seat[0], seat[1] - 0.17, seat[2] + 0.8, 0, -0.38, 0);
      multiply(m[5], m[1], m[4]);
      items.push({ mesh: this.cluster, model: m[5] });
      const sweep = (v: number) => (-135 + clamp(v, 0, 1) * 270) * (Math.PI / 180);
      const needles: [number, number, Mat4][] = [[-DIAL_X, this.hud.kmh / 300, m[6]], [DIAL_X, this.hud.rpm / 8000, m[7]]];
      for (const [dx, v, out] of needles) {
        compose(m[8], dx, 0, -0.01, 0, 0, -sweep(v));
        items.push({ mesh: this.needle, model: multiply(out, m[5], m[8]) });
      }
      return;
    }
    items.push({ mesh: this.bodies[ix], model: compose(m[0], pose.x, pose.y, pose.z, pose.yaw, pose.pitch, pose.roll), tint });
    this.glass.push({ mesh: this.glasses[ix], model: m[0], alpha: 0.55 });
    let i = 9;
    for (const side of [-1, 1]) for (const [axle, front] of [[spec.axleF, true], [spec.axleR, false]] as const) {
      const ox = side * spec.track;
      const wm = this.wheelMats[i++ - 9];
      items.push({ mesh: this.wheels[ix] ?? this.wheel, model: compose(wm, pose.x + c * ox + s * axle, pose.y + r, pose.z - s * ox + c * axle, pose.yaw + (front ? pose.steerAngle : 0), pose.wheelSpin, 0, r, r, r) });
    }
  }
  private wheelMats = [mat4(), mat4(), mat4(), mat4()];

  /** People: torso with head, two arms and two legs each, all hung from the hip pose. */
  private pedItems(items: DrawItem[], car: CarState) {
    const list = this.peds.list;
    while (this.pedM.length < list.length) this.pedM.push([mat4(), mat4(), mat4(), mat4(), mat4()]);
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      if (Math.abs(p.x - car.x) > 115 || Math.abs(p.z - car.z) > 115) continue;
      this.personItems(items, p, this.pedM[k]);
    }
  }

  /** Job people: the rider sits in the back seat; the others stand, wave, walk or leave. */
  private paxItems(items: DrawItem[], riding: boolean, car: CarState) {
    const ped = this.paxPed;
    let k = 0;
    for (const q of this.pax) {
      const isIn = q.state === 'ride' || q.state === 'enter' || q.state === 'exit';
      if (isIn !== riding) { k++; continue; }
      while (this.paxM.length <= k) this.paxM.push([mat4(), mat4(), mat4(), mat4(), mat4()]);
      if (Math.abs(q.x - car.x) <= 140 && Math.abs(q.z - car.z) <= 140) {
        ped.x = q.x; ped.z = q.z; ped.yaw = q.yaw; ped.phase = q.phase; ped.pace = q.pace;
        ped.variant = q.variant; ped.shirt = q.shirt; ped.pants = q.pants;
        ped.state = q.waving ? 'react' : q.pace > 0.05 ? 'walk' : 'wait';
        ped.emote = 'wave';
        const lean = riding && q === this.rider ? { p: Math.max(-0.3, Math.min(0.3, -this.ride.accel * 0.012)), r: Math.max(-0.3, Math.min(0.3, this.ride.lat * 0.012)), s: this.paxScare } : undefined;
        this.personItems(items, ped, this.paxM[k], 0, q.sit, car.y + COCKPIT[this.spec.id].base - 0.55, lean);
      }
      k++;
    }
  }

  private personItems(items: DrawItem[], p: Ped, M: Mat4[], lift = 0, sit = 0, seatY = 0, lean?: { p: number; r: number; s: number }) {
    const L = this.pedLocal, z = this.pedPose;
    pedPose(p, this.time, z);
    if (sit > 0) {
      z.y += (seatY - z.y) * sit;
      z.legL += (-1.5 - z.legL) * sit; z.legR += (-1.5 - z.legR) * sit;
      z.armL += (-0.7 - z.armL) * sit; z.armR += (-0.7 - z.armR) * sit;
      z.armLz *= 1 - sit; z.armRz *= 1 - sit;
      if (lean) {
        // The rider sways with the car and throws their hands up when scared.
        z.pitch += lean.p; z.roll += lean.r;
        z.armL += (-2.7 - z.armL) * lean.s; z.armR += (-2.7 - z.armR) * lean.s;
      }
    }
    const v = VARIANTS[p.variant];
    const shirt = SHIRTS[p.shirt], pants = PANTS[p.pants];
    compose(M[0], z.x, z.y + lift, z.z, z.yaw, z.pitch, z.roll);
    items.push({ mesh: this.pedTorso[p.variant], model: M[0], tint: shirt });
    compose(L, 0.255, 0.55, 0, 0, z.armL, z.armLz);
    items.push({ mesh: this.pedArm[v.skin], model: multiply(M[1], M[0], L), tint: shirt });
    compose(L, -0.255, 0.55, 0, 0, z.armR, z.armRz);
    items.push({ mesh: this.pedArm[v.skin], model: multiply(M[2], M[0], L), tint: shirt });
    compose(L, 0.1, 0, 0, 0, z.legL, 0);
    items.push({ mesh: this.pedLeg, model: multiply(M[3], M[0], L), tint: pants });
    compose(L, -0.1, 0, 0, 0, z.legR, 0);
    items.push({ mesh: this.pedLeg, model: multiply(M[4], M[0], L), tint: pants });
  }

  private draw() {
    const r = this.renderer;
    const cw = this.canvas.clientWidth, aspect = cw / Math.max(1, this.canvas.clientHeight);
    // Same breakpoint as the stylesheet: wide screens have the menu panel on the left, narrow ones at the bottom.
    const wide = cw > 760;
    const shiftX = wide ? Math.min(470 / cw, 0.56) * 0.95 : 0, shiftY = wide ? 0 : 0.32;
    const back = wide ? 1 : Math.min(2.2, Math.max(1, 1 / (aspect * 1.5)));
    const t = this.time;

    this.glass = [];
    if (this.scene === 'garage') {
      const items: DrawItem[] = [];
      this.carItems(items, { x: 0, y: 0, z: 0, yaw: this.garageYaw, pitch: 0, roll: 0, steerAngle: 0, wheelSpin: 0 }, false);
      r.render({
        eye: [0, 1.7 * Math.sqrt(back), -7.4 * back], target: [0, 0.75, 0], fov: wide ? 0.72 : 0.95, shiftX, shiftY, studio: true, focus: [0, 0, 0], time: t,
        signals: [0, 0, 0, 0, 0, 0], brake: 0, statics: [this.podium], items, glow: [], glass: this.glass,
      });
      return;
    }

    const items: DrawItem[] = [];
    const glow: DrawItem[] = [];
    const car = this.car;
    const inside = this.scene === 'play' && this.cam.mode === 2;
    let eye = this.cam.eye, target = this.cam.target, fov = this.cam.fov, near = this.cam.near, sx = 0, sy = 0;

    if (this.scene === 'attract') {
      const a = t * 0.12 + 0.6;
      eye = [car.x + Math.cos(a) * 9.5 * back, 2.2 * Math.sqrt(back) + Math.sin(t * 0.2) * 0.4, car.z + Math.sin(a) * 9.5 * back];
      target = [car.x, 0.9, car.z];
      fov = 0.8;
      near = 0.5;
      sx = shiftX;
      sy = shiftY;
    }
    this.carItems(items, car, inside);
    if (this.scene === 'play' && !inside) this.paxItems(items, true, car);
    // You, at the wheel (not drawn when you walk or when the camera is inside the car).
    if (this.scene === 'play' && !inside && !this.onFoot) {
      const d = this.driverPed, [dx, dz] = toWorld(car, 0.4, -0.1);
      d.x = dx; d.z = dz; d.yaw = car.yaw; d.phase = 0; d.pace = 0;
      this.personItems(items, d, this.driverM, 0.12, 1, car.y + COCKPIT[this.spec.id].base - 0.5);
    }
    const own = items.length;
    const tm = this.trafficM;
    this.traffic.cars.forEach((tc, k) => {
      if (Math.hypot(tc.x - car.x, tc.z - car.z) > 320) return;
      items.push({ mesh: this.kinds[tc.kind], model: compose(tm[k], tc.x + tc.ox, 0, tc.z + tc.oz, tc.yaw + tc.spin), tint: TRAFFIC_COLORS[tc.color] });
    });
    this.pedItems(items, car);
    if (this.scene === 'play') { this.paxItems(items, false, car); this.keeperItems(items, car); this.stationItems(items, glow, car); this.fallenItems(items); }
    if (this.police.enabled) {
      this.police.cops.forEach((cop, k) => {
        if (k >= this.copM.length || cop.dist > 320) return;
        const c = cop.car, M = this.copM[k];
        items.push({ mesh: this.copMesh, model: compose(M[0], c.x, c.y, c.z, c.yaw, c.pitch, c.roll), tint: [0.93, 0.95, 1] });
        const s = Math.sin(c.yaw), co = Math.cos(c.yaw), flip = Math.sin(t * 13 + cop.id * 1.7) > 0;
        for (const side of [-1, 1]) {
          const on = (side < 0) === flip;
          glow.push({ mesh: this.puff, model: compose(M[side < 0 ? 1 : 2], c.x + co * 0.25 * side - s * 0.35, c.y + 1.9, c.z - s * 0.25 * side - co * 0.35, 0, 0, 0, on ? 2.4 : 0.9, on ? 2.4 : 0.9, on ? 2.4 : 0.9), tint: side < 0 ? [1, 0.12, 0.1] : [0.15, 0.35, 1], alpha: on ? 0.55 : 0.1 });
        }
      });
    }
    if (this.onFoot) {
      const w = this.onFoot, fp = this.footPed;
      fp.x = w.x; fp.z = w.z; fp.yaw = w.yaw; fp.phase = w.phase; fp.pace = walkPace(w);
      this.personItems(items, fp, this.footM, w.y - walkerGround(w));
      glow.push({ mesh: this.beacon, model: compose(this.m[12], car.x, 0.05, car.z, 0, 0, 0, 0.6, 0.6, 0.6), tint: [0.1, 0.85, 1], alpha: 0.28 + Math.sin(t * 4) * 0.08 });
    }
    {
      const fx = this.focus.x, fz = this.focus.z;
      let k = 0;
      for (const d of this.doors.list) {
        if (k >= this.doorM.length) break;
        if (Math.abs(d.x - fx) > 120 || Math.abs(d.z - fz) > 120) continue;
        const tx = -d.nz, tz = d.nx; // along the wall
        if (d.kind === 'shop') {
          const a = d.open * 1.75;
          const dx = tx * Math.cos(a) + d.nx * Math.sin(a), dz = tz * Math.cos(a) + d.nz * Math.sin(a);
          items.push({ mesh: this.shopDoor, model: compose(this.doorM[k++], d.x - tx * d.w / 2, 0.18, d.z - tz * d.w / 2, Math.atan2(-dz, dx), 0, 0, d.w, d.h, 1) });
        } else if (d.open < 0.97) {
          const sy = Math.max(0.04, d.h * (1 - d.open));
          items.push({ mesh: this.garageDoor, model: compose(this.doorM[k++], d.x, 0.18 + d.h, d.z, Math.atan2(-tz, tx), 0, 0, d.w, sy, 1) });
        }
      }
    }
    if (this.flashT > 0 && (this.flashT > 0.27 || (this.flashT < 0.2 && this.flashT > 0.07))) {
      const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        const hx = car.x + s * 2.1 + c * 0.72 * side, hz = car.z + c * 2.1 - s * 0.72 * side;
        glow.push({ mesh: this.puff, model: compose(this.flashM[i], hx, car.y + 0.62, hz, 0, 0, 0, 1.0, 1.0, 1.0), tint: [1, 0.97, 0.85], alpha: 0.95 });
        glow.push({ mesh: this.beam, model: compose(this.flashM[2 + i], hx, car.y + 0.06, hz, car.yaw + 0.05 * side), tint: [1, 0.95, 0.75], alpha: 0.4 });
      }
    }
    if (car.boosting && !inside) {
      const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
      glow.push({ mesh: this.flame, model: compose(this.m[10], car.x - s * 2.35, car.y + 0.45, car.z - c * 2.35, car.yaw), alpha: 0.5 + Math.random() * 0.4 });
    }
    if (this.scene === 'play') {
      let k = 0;
      for (const pf of this.fx.puffs) {
        if (k >= this.fxM.length) break;
        const z = puffSize(pf);
        glow.push({ mesh: this.puff, model: compose(this.fxM[k++], pf.x, pf.y, pf.z, pf.age * 0.8, 0, 0, z, z, z), tint: [0.8, 0.82, 0.85], alpha: puffAlpha(pf) });
      }
      if (!inside) {
        for (const po of this.fx.pops) {
          if (k >= this.fxM.length) break;
          const f = 1 - po.age / POP_LIFE;
          glow.push({ mesh: this.backfire, model: compose(this.fxM[k++], po.x, po.y, po.z, po.yaw, 0, 0, po.size * (0.6 + f * 0.6), po.size, po.size * (0.5 + f)), alpha: 0.35 + f * 0.6 });
        }
      }
    }
    const p = this.progress;
    if (this.scene === 'play' && p && p.mission.mode === 'race' && !this.ended) {
      const route = p.mission.route!;
      const cur = route[p.index];
      glow.push({ mesh: this.beacon, model: compose(this.m[11], cur[0], 0.05, cur[1]), tint: [0.1, 0.85, 1], alpha: 0.4 + Math.sin(t * 4) * 0.12 });
      if (route[p.index + 1]) glow.push({ mesh: this.beacon, model: compose(this.m[12], route[p.index + 1][0], 0.05, route[p.index + 1][1], 0, 0, 0, 0.7, 0.7, 0.7), tint: [1, 0.55, 0.15], alpha: 0.22 });
      if (this.countdown <= 0) {
        const yaw = Math.atan2(cur[0] - car.x, cur[1] - car.z);
        glow.push({ mesh: this.arrow, model: compose(this.m[13], car.x, car.y + 3.4 + Math.sin(t * 5) * 0.12, car.z, yaw, 0, 0, 1.3, 1.3, 1.3), tint: [1, 0.55, 0.15], alpha: 0.85 });
      }
    }
    if (this.scene === 'play' && this.waypoint) {
      glow.push({ mesh: this.beacon, model: compose(this.m[15], this.waypoint.x, 0.05, this.waypoint.z), tint: [1, 0.24, 0.95], alpha: 0.4 + Math.sin(t * 4) * 0.12 });
    }
    const jt = this.scene === 'play' && this.mission.mode === 'free' ? this.jobs.target() : null;
    if (jt) {
      const col: [number, number, number] = jt.phase === 'pickup' ? [0.2, 1, 0.45] : [1, 0.8, 0.2];
      glow.push({ mesh: this.beacon, model: compose(this.m[14], jt.x, 0.05, jt.z), tint: col, alpha: 0.4 + Math.sin(t * 4) * 0.12 });
      if (!this.onFoot) {
        const yaw = Math.atan2(jt.x - car.x, jt.z - car.z);
        glow.push({ mesh: this.arrow, model: compose(this.m[13], car.x, car.y + 3.4 + Math.sin(t * 5) * 0.12, car.z, yaw, 0, 0, 1.3, 1.3, 1.3), tint: col, alpha: 0.85 });
      }
    }
    const sun = this.sunDir();
    const nt = clamp((sun[1] + 0.14) / 0.22, 0, 1), night = 1 - nt * nt * (3 - 2 * nt);
    const wantLights = this.lightMode === 'on' || (this.lightMode === 'auto' && night > 0.2);
    const lightTarget = this.scene === 'play' && !this.onFoot && wantLights ? (this.lightMode === 'on' ? 1 : Math.min(1, night * 1.4)) : 0;
    this.lightLevel += (lightTarget - this.lightLevel) * 0.25;
    if (this.lightLevel < 0.01) this.lightLevel = 0;
    let head: { pos: [number, number, number]; dir: [number, number, number]; on: number } | undefined;
    if (this.lightLevel > 0) {
      const k = this.lightLevel;
      for (const side of [-0.72, 0.72]) {
        const [hx, hz] = toWorld(car, side, 2.0);
        glow.push({ mesh: this.puff, model: compose(this.headM[side < 0 ? 0 : 1], hx, car.y + 0.68, hz, 0, 0, 0, 0.7, 0.7, 0.7), tint: [1, 0.96, 0.82], alpha: 0.9 * k });
      }
      const [px, pz] = toWorld(car, 0, 8);
      glow.push({ mesh: this.puff, model: compose(this.headM[2], px, 0.35, pz, 0, 0, 0, 9, 2.2, 9), tint: [1, 0.9, 0.62], alpha: 0.06 * k });
      const [lx, lz] = toWorld(car, 0, 2.0), dl = Math.hypot(Math.sin(car.yaw), Math.cos(car.yaw), 0.09);
      head = { pos: [lx, car.y + 0.8, lz], dir: [Math.sin(car.yaw) / dl, -0.09 / dl, Math.cos(car.yaw) / dl], on: k };
    }
    r.render({
      eye, target, fov, near, shiftX: sx, shiftY: sy, studio: false, focus: [car.x, 0, car.z], time: t, signals: signalUniform(t), sun, head,
      brake: car.braking ? 1 : 0, statics: this.statics, items, glow, glass: this.glass,
    });
    const mc = this.scene === 'play' ? mirrorCount(this.save.settings.mirrors, this.cam.mode, this.save.settings.quality, !!this.onFoot) : 0;
    this.hud.mirrors = mc;
    if (mc) {
      const cv = this.canvas, others = items.slice(own);
      for (const m of MIRRORS) {
        if (mc === 1 && m.id !== 'rear') continue;
        const v = mirrorEye(m.id, car, COCKPIT[this.spec.id].eye, this.spec.track);
        r.renderMirror({
          eye: v.eye, target: v.target, fov: v.fov, near: 0.3, studio: false, focus: [car.x, 0, car.z], time: t, signals: signalUniform(t),
          brake: 0, statics: this.statics, items: others, glow, sun, head,
        }, { x: Math.round(m.fx * cv.width), y: Math.round(m.fy * cv.height), w: Math.round(m.fw * cv.width), h: Math.round(m.fh * cv.height) });
      }
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.input.detach();
    this.canvas.removeEventListener('pointerdown', this.dragStart);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    window.removeEventListener('pointermove', this.dragMove);
    window.removeEventListener('pointerup', this.dragEnd);
    this.tilt.disable();
    this.audio.dispose();
    this.renderer.dispose();
  }
}

export { CHECKPOINT_RADIUS, PAINTS };
