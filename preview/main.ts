// Temporary driving preview: wires the finished engine and game systems together.
import { Renderer, DrawItem } from '../src/engine/renderer';
import { compose, mat4 } from '../src/engine/math';
import { hex } from '../src/engine/mesh';
import { buildWorld, nearestLane } from '../src/game/world';
import { CARS, PAINTS, carBody, wheelMesh, trafficMesh, flameMesh, TRAFFIC_COLORS, COCKPIT, cockpitMesh, steeringWheelMesh, clusterMesh, needleMesh, DIAL_X } from '../src/game/cars';
import { createCar, stepCar, speedKmh, shiftGear } from '../src/game/physics';
import { Traffic, signalUniform } from '../src/game/traffic';
import { ChaseCamera, CAMERA_MODES } from '../src/game/camera';
import { multiply, clamp } from '../src/engine/math';
import { Input, Action } from '../src/game/input';
import { GameAudio } from '../src/game/audio';
import { loadSave, writeSave } from '../src/game/storage';

const $ = (id: string) => document.getElementById(id)!;
try {
  const canvas = $('c') as HTMLCanvasElement;
  const renderer = new Renderer(canvas);
  if (matchMedia('(pointer: coarse)').matches) renderer.setQuality('low');
  const world = buildWorld();
  const statics = world.chunks.map((m) => renderer.upload(m));
  const bodies = CARS.map((c) => renderer.upload(carBody(c.id)));
  const wheel = renderer.upload(wheelMesh());
  const cabins = CARS.map((c) => renderer.upload(cockpitMesh(c.id)));
  const sWheel = renderer.upload(steeringWheelMesh());
  const cluster = renderer.upload(clusterMesh());
  const needle = renderer.upload(needleMesh());
  const flame = renderer.upload(flameMesh());
  const kinds = [0, 1, 2, 3].map((k) => renderer.upload(trafficMesh(k)));
  const traffic = new Traffic(28);
  const car = createCar(-4.5, -50, 0);
  const cam = new ChaseCamera();
  const input = new Input();
  const audio = new GameAudio();
  let carIx = 0, paint = 0, time = 0, last = performance.now(), acc = 0;
  const save = loadSave(false);
  let noteTimer = 0;
  const note = (text: string) => { $('note').textContent = text; clearTimeout(noteTimer); noteTimer = window.setTimeout(() => ($('note').textContent = ''), 1800); };
  const setTransmission = (mode: 'auto' | 'manual') => {
    const manual = mode === 'manual';
    car.manual = input.manual = manual;
    save.settings.transmission = mode;
    writeSave(save);
    $('trans').textContent = 'Gearbox: ' + (manual ? 'Manual' : 'Automatic');
    $('shift').style.display = manual ? 'flex' : 'none';
    $('help').textContent = 'WASD / arrows · Space handbrake · ' + (manual ? 'Shift+O gear up · Shift+L gear down · N nitro' : 'Shift nitro') + ' · C camera · R reset';
  };
  setTransmission(save.settings.transmission);
  cam.reset(car);
  input.capture = true;
  input.onCommand = (c) => {
    if (c === 'gearUp' || c === 'gearDown') {
      if (shiftGear(car, CARS[carIx], c === 'gearUp' ? 1 : -1)) audio.play('click');
      else note(c === 'gearUp' ? 'Cannot shift up (stop first to leave reverse)' : 'Slow down before shifting down');
    }
    if (c === 'camera') { cam.mode = (cam.mode + 1) % CAMERA_MODES.length; note('Camera: ' + CAMERA_MODES[cam.mode]); }
    if (c === 'reset') { Object.assign(car, createCar(...(Object.values(nearestLane(car.x, car.z, car.yaw)) as [number, number, number]))); car.manual = input.manual; cam.reset(car); }
  };
  input.attach();
  addEventListener('keydown', audio.unlock);
  addEventListener('pointerdown', audio.unlock);
  document.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => {
    const a = el.dataset.a as Action;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); input.setTouch(a, true); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, () => input.setTouch(a, false));
  });
  $('trans').onclick = () => setTransmission(car.manual ? 'auto' : 'manual');
  $('up').onclick = () => input.onCommand('gearUp');
  $('down').onclick = () => input.onCommand('gearDown');
  $('cam').onclick = () => input.onCommand('camera');
  $('reset').onclick = () => input.onCommand('reset');
  $('car').onclick = () => { carIx = (carIx + 1) % CARS.length; $('car').textContent = CARS[carIx].name; };
  $('paint').onclick = () => { paint = (paint + 1) % PAINTS.length; };
  document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.blur()));

  const bodyM = mat4(), cabinM = mat4(), localM = mat4(), wheelTop = mat4(), clusterM = mat4(), clusterL = mat4(), needleL = mat4(), needleA = mat4(), needleB = mat4(), needleTmp = mat4(), flameM = mat4(), wheelM = [0, 1, 2, 3].map(() => mat4()), trafficM = traffic.cars.map(() => mat4());
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    const controls = input.read(), spec = CARS[carIx], STEP = 1 / 120;
    while (acc >= STEP) {
      acc -= STEP;
      time += STEP;
      stepCar(car, spec, controls, world.colliders, STEP);
      traffic.update(STEP, time, car);
      traffic.collide(car);
    }
    if (car.impact > 3) { audio.play('crash', car.impact); cam.bump(car.impact); }
    car.impact = 0;
    audio.setInterior(cam.mode === 2);
    $('hud').style.cssText = cam.mode === 2 ? 'bottom:auto;top:64px' : '';
    $('speed').style.fontSize = cam.mode === 2 ? '30px' : '';
    cam.update(car, 8, world.colliders, dt, time, COCKPIT[CARS[carIx].id].eye);
    audio.update(car, controls.throttle);

    const inside = cam.mode === 2;
    const items: DrawItem[] = [];
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), r = spec.wheelR;
    let i = 0;
    if (inside) {
      const cab = COCKPIT[spec.id];
      compose(cabinM, car.x, car.y, car.z, car.yaw, car.pitch * 0.4, car.roll * 0.4);
      items.push({ mesh: cabins[carIx], model: cabinM, tint: hex(PAINTS[paint]) });
      compose(localM, cab.eye[0], cab.eye[1] - 0.3, cab.eye[2] + 0.5, 0, -0.38, car.steerAngle * -4.2);
      items.push({ mesh: sWheel, model: multiply(wheelTop, cabinM, localM) });
      // Gauges sit behind the wheel; needles follow real speed and revs.
      compose(clusterL, cab.eye[0], cab.eye[1] - 0.285, cab.eye[2] + 0.8, 0, -0.38, 0);
      multiply(clusterM, cabinM, clusterL);
      items.push({ mesh: cluster, model: clusterM });
      const sweep = (v: number) => (-135 + clamp(v, 0, 1) * 270) * (Math.PI / 180);
      for (const [k, m, value] of [[0, needleA, speedKmh(car) / 300], [1, needleB, car.rpm / 8000]] as const) {
        compose(needleL, (k ? DIAL_X : -DIAL_X), 0, -0.01, 0, 0, -sweep(value));
        items.push({ mesh: needle, model: multiply(m, clusterM, needleL) });
      }
    } else {
      items.push({ mesh: bodies[carIx], model: compose(bodyM, car.x, car.y, car.z, car.yaw, car.pitch, car.roll), tint: hex(PAINTS[paint]) });
    }
    for (const side of inside ? [] : [-1, 1]) for (const [axle, front] of [[spec.axleF, true], [spec.axleR, false]] as const) {
      const ox = side * spec.track;
      items.push({ mesh: wheel, model: compose(wheelM[i++], car.x + c * ox + s * axle, car.y + r, car.z - s * ox + c * axle, car.yaw + (front ? car.steerAngle : 0), car.wheelSpin, 0, r, r, r) });
    }
    traffic.cars.forEach((t, k) => {
      if (Math.hypot(t.x - car.x, t.z - car.z) < 300) items.push({ mesh: kinds[t.kind], model: compose(trafficM[k], t.x + t.ox, 0, t.z + t.oz, t.yaw + t.spin), tint: TRAFFIC_COLORS[t.color] });
    });
    renderer.render({
      eye: cam.eye, target: cam.target, fov: cam.fov, near: cam.near, studio: false, focus: [car.x, 0, car.z], time, signals: signalUniform(time),
      brake: car.braking ? 1 : 0, statics, items,
      glow: car.boosting && !inside ? [{ mesh: flame, model: compose(flameM, car.x - s * 2.35, car.y + 0.45, car.z - c * 2.35, car.yaw), alpha: 0.8 }] : [],
    });
    $('speed').textContent = String(Math.round(speedKmh(car)));
    $('gear').textContent = car.gear < 0 ? 'R' : String(car.gear);
    $('nitro').style.width = car.nitro + '%';
    (window as any).__state = { x: car.x, z: car.z, kmh: Math.round(speedKmh(car)), gear: car.gear, boost: car.boosting, rpm: Math.round(car.rpm) };
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (e) {
  $('err').textContent = 'Could not start the 3D preview: ' + (e as Error).message;
}
