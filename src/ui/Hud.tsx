import { MIRRORS } from '../game/mirrors';
import { useEffect, useRef } from 'react';
import type { Game } from '../game/Game';
import { lineAt, LINES, HALF, ROAD_HW } from '../game/world';
import { fmtTime } from './common';

const SEGMENTS = 22;
const MAP = 188;

function drawMap(game: Game, canvas: HTMLCanvasElement, dpr: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const car = game.focus, k = 0.4, R = MAP / 2;
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
  const screen = (x: number, z: number): [number, number] => {
    const dx = x - car.x, dz = z - car.z;
    return [R + k * (-dx * c + dz * s), R - k * (dx * s + dz * c)];
  };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, MAP, MAP);
  ctx.save();
  ctx.beginPath();
  ctx.arc(R, R, R - 1, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#10131f';
  ctx.fillRect(0, 0, MAP, MAP);
  // World to screen as a canvas transform so buildings and roads are drawn in metres.
  ctx.setTransform(-k * c * dpr, -k * s * dpr, k * s * dpr, -k * c * dpr, (R + k * (c * car.x - s * car.z)) * dpr, (R + k * (s * car.x + c * car.z)) * dpr);
  ctx.fillStyle = '#1c2236';
  for (const b of game.world.buildings) {
    if (Math.abs(b.x0 - car.x) < 260 && Math.abs(b.z0 - car.z) < 260) ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
  }
  ctx.fillStyle = '#1f4a38';
  for (const p of game.world.parks) ctx.fillRect(p.x0, p.z0, p.x1 - p.x0, p.z1 - p.z0);
  ctx.strokeStyle = '#3a4363';
  ctx.lineWidth = ROAD_HW * 1.7;
  ctx.beginPath();
  for (let i = 0; i < LINES; i++) {
    ctx.moveTo(lineAt(i), -HALF); ctx.lineTo(lineAt(i), HALF);
    ctx.moveTo(-HALF, lineAt(i)); ctx.lineTo(HALF, lineAt(i));
  }
  ctx.stroke();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const l of game.world.landmarks) {
    if (l.kind === 'civic') continue;
    const [x, y] = screen(l.x, l.z);
    if (Math.hypot(x - R, y - R) >= R - 4) continue;
    ctx.fillStyle = l.kind === 'garage' ? '#ffb020' : l.kind === 'station' ? '#2fe6c0' : '#ff4a2e';
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  ctx.fillStyle = '#7c86a8';
  for (const t of game.traffic.cars) {
    const [x, y] = screen(t.x, t.z);
    if (Math.hypot(x - R, y - R) < R) ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
  }
  ctx.fillStyle = '#e8d9b0';
  for (const q of game.peds.list) {
    const [x, y] = screen(q.x, q.z);
    if (Math.hypot(x - R, y - R) < R) ctx.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
  }
  for (const c of game.police.cops) {
    const [x, y] = screen(c.car.x, c.car.z);
    if (Math.hypot(x - R, y - R) >= R) continue;
    ctx.fillStyle = Math.floor(performance.now() / 250) % 2 ? '#ff3b30' : '#3a7bff';
    ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  const p = game.progress;
  const jt = p && p.mission.mode === 'free' ? game.jobs.target() : null;
  if (jt) {
    let [x, y] = screen(jt.x, jt.z);
    const d = Math.hypot(x - R, y - R), edge = R - 9;
    if (d > edge) { x = R + ((x - R) / d) * edge; y = R + ((y - R) / d) * edge; }
    ctx.fillStyle = jt.phase === 'pickup' ? '#3dff73' : '#ffcc33';
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  const wp = game.waypoint;
  if (wp) {
    let [x, y] = screen(wp.x, wp.z);
    const d = Math.hypot(x - R, y - R), edge = R - 9;
    if (d > edge) { x = R + ((x - R) / d) * edge; y = R + ((y - R) / d) * edge; }
    ctx.fillStyle = '#ff3df2';
    ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  if (p && p.mission.mode === 'race') {
    const route = p.mission.route!;
    for (let i = Math.min(p.index + 1, route.length - 1); i >= p.index; i--) {
      if (i >= route.length) continue;
      let [x, y] = screen(route[i][0], route[i][1]);
      const d = Math.hypot(x - R, y - R), edge = R - 9;
      if (d > edge) { x = R + ((x - R) / d) * edge; y = R + ((y - R) / d) * edge; }
      ctx.fillStyle = i === p.index ? '#27e0ff' : '#ff9a3d';
      ctx.beginPath();
      ctx.arc(x, y, i === p.index ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (i === p.index) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ff6a2b';
  ctx.beginPath();
  ctx.moveTo(R, R - 9); ctx.lineTo(R + 6.5, R + 7); ctx.lineTo(R, R + 3.5); ctx.lineTo(R - 6.5, R + 7);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath();
  ctx.arc(R, R, R - 1.5, 0, Math.PI * 2);
  ctx.stroke();
}

/** Heads-up display. It reads the game's state every frame and writes straight to the DOM, so React never re-renders while driving. */
export function Hud({ game }: { game: Game }) {
  const r = useRef<{ [k: string]: HTMLElement | null }>({});
  const set = (k: string) => (el: HTMLElement | null) => { r.current[k] = el; };

  useEffect(() => {
    let raf = 0, tick = 0;
    const last: { [k: string]: string | number } = {};
    const text = (k: string, v: string) => {
      if (last[k] !== v && r.current[k]) { r.current[k]!.textContent = v; last[k] = v; }
    };
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const map = r.current.map as HTMLCanvasElement;
    map.width = MAP * dpr;
    map.height = MAP * dpr;
    const segs = Array.from(r.current.rpm!.children) as HTMLElement[];
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const h = game.hud;
      r.current.root?.classList.toggle('onfoot', h.onFoot);
      for (const m of MIRRORS) {
        const el = r.current['m-' + m.id];
        if (el) el.style.display = h.mirrors === 3 || (h.mirrors === 1 && m.id === 'rear') ? '' : 'none';
      }
      const ob = r.current.offer!;
      ob.style.display = h.offer ? '' : 'none';
      if (h.offer) { text('offertext', h.offer); r.current.offerbar!.style.width = h.offerLeft * 100 + '%'; }
      const wn = r.current.wanted!;
      wn.style.display = h.wanted > 0 ? '' : 'none';
      if (h.wanted > 0) {
        wn.classList.toggle('seen', h.spotted);
        Array.from(r.current.stars!.children).forEach((s, i) => s.classList.toggle('on', i < h.wanted));
        text('wmsg', h.spotted ? 'SPOTTED' : 'SEARCHING');
        wn.classList.toggle('busting', h.bust > 0.02);
        r.current.bust!.style.width = Math.min(100, h.bust * 100) + '%';
      }
      text('speed', String(Math.round(h.kmh)));
      text('gear', h.gear < 0 ? 'R' : String(h.gear));
      const fb = r.current.fuelbox!;
      fb.style.display = h.fuelOn ? '' : 'none';
      if (h.fuelOn) {
        text('fuell', String(Math.ceil(h.fuelL)));
        r.current.fuelbar!.style.height = h.fuel + '%';
        fb.classList.toggle('low', h.fuel < 20 && h.fuel >= 8);
        fb.classList.toggle('crit', h.fuel < 8);
      }
      text('mode', h.manual ? 'MANUAL' : 'AUTO');
      text('obj', h.objective);
      text('detail', h.detail);
      text('count', h.countdown);
      text('toast', h.messageT > 0 ? h.message : '');
      const lit = Math.round((h.rpm / 8000) * SEGMENTS);
      if (last.lit !== lit) {
        segs.forEach((s, i) => { s.className = i < lit ? (i >= SEGMENTS - 5 ? 'on hot' : 'on') : ''; });
        last.lit = lit;
      }
      const timer = r.current.timer!;
      if (h.hasTimer) {
        text('timer', fmtTime(h.timeLeft));
        timer.style.display = '';
        timer.classList.toggle('low', h.timeLeft < 8);
      } else timer.style.display = 'none';
      r.current.prog!.style.width = h.progress * 100 + '%';
      r.current.prog!.parentElement!.style.display = h.hasTimer ? '' : 'none';
      r.current.nitro!.style.width = h.nitro + '%';
      r.current.nitro!.parentElement!.classList.toggle('boost', h.boosting);
      if (game.progress && game.progress.mission.mode === 'speed') {
        r.current.speed!.classList.toggle('ok', h.kmh >= (game.progress.mission.target ?? 1e9));
      } else r.current.speed!.classList.remove('ok');
      if ((tick++ & 1) === 0) drawMap(game, map, dpr);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return (
    <div className="hud" aria-live="off" ref={set('root')}>
      <div className="hud-top">
        <div className="objective"><span ref={set('obj')} /><b ref={set('detail')} /></div>
        <div className="timer" ref={set('timer')} />
        <div className="progress"><i ref={set('prog')} /></div>
        <div className="wanted" ref={set('wanted')} style={{ display: 'none' }}>
          <span ref={set('stars')}><i>{'\u2605'}</i><i>{'\u2605'}</i><i>{'\u2605'}</i></span>
          <em ref={set('wmsg')} />
          <u><s ref={set('bust')} /></u>
        </div>
      </div>
      <div className="mapwrap" onClick={() => game.input.onCommand('map')} title="Open map (Tab)" role="button" aria-label="Open the map"><canvas ref={set('map')} style={{ width: MAP, height: MAP }} /></div>
      <div className="speedo">
        <div className="rpm" ref={set('rpm')}>{Array.from({ length: SEGMENTS }, (_, i) => <span key={i} />)}</div>
        <div className="readout">
          <div className="gearbox"><b ref={set('gear')}>1</b><small ref={set('mode')} /></div>
          <div className="fuel" ref={set('fuelbox')} aria-label="Fuel">
            <div className="fbar"><i ref={set('fuelbar')} /></div>
            <div className="ftxt"><b ref={set('fuell')}>60</b><small>FUEL L</small></div>
          </div>
          <div className="kmh"><b ref={set('speed')}>0</b><small>KM/H</small></div>
        </div>
        <div className="nitro"><span>NITRO</span><div><i ref={set('nitro')} /></div></div>
      </div>
      {MIRRORS.map((m) => (
        <div key={m.id} className={'mirror ' + m.id} ref={set('m-' + m.id)} style={{ display: 'none', left: m.fx * 100 + '%', top: m.fy * 100 + '%', width: m.fw * 100 + '%', height: m.fh * 100 + '%' }} />
      ))}
      <div className="offer" ref={set('offer')} style={{ display: 'none' }}>
        <span ref={set('offertext')} />
        <div className="obtns">
          <button onClick={() => game.input.onCommand('accept')}>ACCEPT <kbd>Y</kbd></button>
          <button className="no" onClick={() => game.input.onCommand('decline')}>NO <kbd>X</kbd></button>
        </div>
        <i><s ref={set('offerbar')} /></i>
      </div>
      <div className="toast" ref={set('toast')} />
      <div className="count" ref={set('count')} />
    </div>
  );
}
