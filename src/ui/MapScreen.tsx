import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/Game';
import { lineAt, LINES, HALF, ROAD_HW, Landmark } from '../game/world';
import { typeById } from '../game/brands';

const hexOf = (c: number[], a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
const KIND_LABEL = { shop: 'Shop', garage: 'Garage', civic: 'Building', station: 'Petrol station · fill up here' } as const;
const SPAN = HALF + ROAD_HW + 30;

interface Pick { name: string; sub: string; x: number; z: number; inside: boolean }

/** The big city map: drag to move, wheel or +/- to zoom, tap a building to see it, and set a waypoint. The game waits while it is open. */
export function MapScreen({ game, close }: { game: Game; close: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const view = useRef({ x: game.focus.x, z: game.focus.z, k: 1 });
  const [pick, setPick] = useState<Pick | null>(null);
  const [, bump] = useState(0);
  const pickRef = useRef<Pick | null>(null);
  pickRef.current = pick;
  const draw = useRef<() => void>(() => {});
  const fitted = useRef(false);

  useEffect(() => {
    const canvas = cv.current!, wrap = box.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0;
    const fit = () => Math.min(W, H) / (2 * SPAN);
    const size = () => {
      W = wrap.clientWidth; H = wrap.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      if (!fitted.current) { view.current = { x: 0, z: 0, k: Math.max(fit() * 1.02, 0.3) }; fitted.current = true; }
    };
    size();
    // Screen = centre + (-(x - view.x), -(z - view.z)) * k, so a car facing +z points up the screen.
    const toS = (x: number, z: number): [number, number] => [W / 2 - (x - view.current.x) * view.current.k, H / 2 - (z - view.current.z) * view.current.k];
    const toW = (sx: number, sy: number): [number, number] => [view.current.x - (sx - W / 2) / view.current.k, view.current.z - (sy - H / 2) / view.current.k];

    const render = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { k } = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b0e18';
      ctx.fillRect(0, 0, W, H);
      // World to screen as a canvas transform.
      ctx.save();
      ctx.setTransform(-k * dpr, 0, 0, -k * dpr, (W / 2 + view.current.x * k) * dpr, (H / 2 + view.current.z * k) * dpr);
      ctx.fillStyle = '#141a2b';
      ctx.fillRect(-SPAN, -SPAN, SPAN * 2, SPAN * 2);
      ctx.fillStyle = '#1f4a38';
      for (const p of game.world.parks) ctx.fillRect(p.x0, p.z0, p.x1 - p.x0, p.z1 - p.z0);
      ctx.strokeStyle = '#3a4363';
      ctx.lineWidth = ROAD_HW * 2;
      ctx.beginPath();
      for (let i = 0; i < LINES; i++) {
        ctx.moveTo(lineAt(i), -HALF); ctx.lineTo(lineAt(i), HALF);
        ctx.moveTo(-HALF, lineAt(i)); ctx.lineTo(HALF, lineAt(i));
      }
      ctx.stroke();
      if (k > 1.2) {
        ctx.strokeStyle = '#d8b24a'; ctx.lineWidth = 0.5 / Math.max(k, 1) * 2;
        ctx.beginPath();
        for (let i = 0; i < LINES; i++) { ctx.moveTo(lineAt(i), -HALF); ctx.lineTo(lineAt(i), HALF); ctx.moveTo(-HALF, lineAt(i)); ctx.lineTo(HALF, lineAt(i)); }
        ctx.stroke();
      }
      ctx.fillStyle = '#242c46';
      for (const b of game.world.buildings) ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
      for (const l of game.world.landmarks) {
        ctx.fillStyle = hexOf(typeById(l.type).color, 0.7);
        ctx.fillRect(l.box.x0, l.box.z0, l.box.x1 - l.box.x0, l.box.z1 - l.box.z0);
      }
      ctx.restore();

      // Names: every place when zoomed in, otherwise the shops and the one you picked.
      ctx.textAlign = 'center';
      ctx.font = '700 11px system-ui, sans-serif';
      const sel = pickRef.current;
      ctx.lineJoin = 'round';
      const dots: { l: Landmark; sx: number; sy: number }[] = [];
      for (const l of game.world.landmarks) {
        const [sx, sy] = toS((l.box.x0 + l.box.x1) / 2, (l.box.z0 + l.box.z1) / 2);
        if (sx < -60 || sy < -20 || sx > W + 60 || sy > H + 20) continue;
        const t = typeById(l.type);
        ctx.fillStyle = hexOf(t.color);
        ctx.strokeStyle = '#0b0e18'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, l.kind === 'civic' ? 3.2 : 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        dots.push({ l, sx, sy });
      }
      // Names, picked place first, then shops and garages, then the rest; a name that would cover another is skipped.
      if (k > 0.85 || sel) {
        const rank = (l: Landmark) => (sel && sel.name === l.name ? 0 : l.kind === 'civic' ? 2 : 1);
        const used: [number, number, number, number][] = [];
        for (const d of dots.sort((a, b) => rank(a.l) - rank(b.l))) {
          const r = rank(d.l);
          if (r !== 0 && k <= 0.85) continue;
          const w = ctx.measureText(d.l.name).width + 6, x0 = d.sx - w / 2, y0 = d.sy - 21;
          if (r !== 0 && used.some((u) => x0 < u[2] && x0 + w > u[0] && y0 < u[3] && y0 + 13 > u[1])) continue;
          used.push([x0, y0, x0 + w, y0 + 13]);
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,10,18,.9)';
          ctx.strokeText(d.l.name, d.sx, d.sy - 8);
          ctx.fillStyle = '#eef1fa'; ctx.fillText(d.l.name, d.sx, d.sy - 8);
        }
      }

      const pin = (x: number, z: number, color: string, label: string) => {
        const [sx, sy] = toS(x, z);
        ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy - 12, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(sx - 5, sy - 6); ctx.lineTo(sx, sy); ctx.lineTo(sx + 5, sy - 6); ctx.fill();
        ctx.font = '800 12px system-ui, sans-serif';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,10,18,.95)'; ctx.strokeText(label, sx, sy - 26);
        ctx.fillStyle = '#fff'; ctx.fillText(label, sx, sy - 26);
      };
      const jt = game.mission.mode === 'free' ? game.jobs.target() : null;
      if (jt) pin(jt.x, jt.z, jt.phase === 'pickup' ? '#3dff73' : '#ffcc33', jt.phase === 'pickup' ? 'PICK UP' : 'DROP OFF');
      const wp = game.waypoint;
      if (wp) pin(wp.x, wp.z, '#ff3df2', 'WAYPOINT');
      if (sel) {
        const [sx, sy] = toS(sel.x, sel.z);
        ctx.strokeStyle = '#27e0ff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.stroke();
      }
      // Your car (parked when you are on foot) and you.
      const car = game.car;
      if (game.onFoot) {
        const [cx, cy] = toS(car.x, car.z);
        ctx.fillStyle = '#7c86a8'; ctx.fillRect(cx - 5, cy - 5, 10, 10);
        ctx.font = '800 10px system-ui, sans-serif'; ctx.fillStyle = '#c9d0e8'; ctx.fillText('YOUR CAR', cx, cy + 18);
      }
      const f = game.focus, [fx, fy] = toS(f.x, f.z);
      ctx.save();
      ctx.translate(fx, fy); ctx.rotate(-f.yaw);
      ctx.fillStyle = '#ff6a2b'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 4.5); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      // Compass.
      ctx.font = '900 13px system-ui, sans-serif'; ctx.fillStyle = '#98a0bd'; ctx.fillText('N', W - 26, 78);
      ctx.fillRect(W - 27, 82, 2, 14);
    };
    draw.current = render;
    render();

    // Pointer: drag to pan, two fingers to zoom, a tap picks a place.
    const ptrs = new Map<number, [number, number]>();
    let moved = 0, pinch = 0;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
      moved = 0;
      pinch = ptrs.size === 2 ? dist() : 0;
    };
    const dist = () => { const a = Array.from(ptrs.values()); return Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]); };
    const zoom = (f: number, sx = W / 2, sy = H / 2) => {
      const v = view.current, [wx, wz] = toW(sx, sy);
      v.k = Math.min(7, Math.max(fit() * 0.9, v.k * f));
      v.x = wx + (sx - W / 2) / v.k; v.z = wz + (sy - H / 2) / v.k;
      render();
    };
    const move = (e: PointerEvent) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      if (ptrs.size === 2) {
        ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
        const d = dist();
        if (pinch) zoom(d / pinch);
        pinch = d; moved = 99;
        return;
      }
      const dx = e.offsetX - p[0], dy = e.offsetY - p[1];
      moved += Math.abs(dx) + Math.abs(dy);
      ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (moved > 6) { view.current.x -= dx / view.current.k; view.current.z -= dy / view.current.k; render(); }
    };
    const up = (e: PointerEvent) => {
      const had = ptrs.delete(e.pointerId);
      pinch = 0;
      if (!had || moved > 6) return;
      select(e.offsetX, e.offsetY);
    };
    const select = (sx: number, sy: number) => {
      let best: Landmark | null = null, bd = 18;
      for (const l of game.world.landmarks) {
        const [lx, ly] = toS((l.box.x0 + l.box.x1) / 2, (l.box.z0 + l.box.z1) / 2);
        const d = Math.hypot(lx - sx, ly - sy);
        if (d < bd) { bd = d; best = l; }
      }
      if (best) {
        const t = typeById(best.type);
        setPick({ name: best.name, sub: `${t.label} · ${best.doorId !== null ? (best.kind === 'garage' ? 'Drive in' : 'You can go inside') : KIND_LABEL[best.kind]}`, x: best.x, z: best.z, inside: best.doorId !== null });
      } else {
        const [x, z] = toW(sx, sy);
        if (Math.abs(x) > SPAN || Math.abs(z) > SPAN) return setPick(null);
        setPick({ name: 'Marked spot', sub: 'Street', x, z, inside: false });
      }
      requestAnimationFrame(render);
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.offsetX, e.offsetY); };
    const resize = () => { size(); render(); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', resize);
    (canvas as unknown as { __zoom: (f: number) => void }).__zoom = zoom;
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', resize);
    };
  }, [game]);

  useEffect(() => { draw.current(); }, [pick]);

  const zoomBy = (f: number) => (cv.current as unknown as { __zoom: (f: number) => void }).__zoom(f);
  const here = (p: { x: number; z: number }) => Math.round(Math.hypot(p.x - game.focus.x, p.z - game.focus.z));
  const hasWp = !!game.waypoint;
  const setWp = () => {
    if (!pick) return;
    game.setWaypoint({ x: pick.x, z: pick.z, name: pick.name });
    game.audio.play('click');
    bump((n) => n + 1);
    draw.current();
  };
  const clearWp = () => { game.setWaypoint(null); game.audio.play('click'); bump((n) => n + 1); draw.current(); };
  const recenter = () => { view.current.x = game.focus.x; view.current.z = game.focus.z; draw.current(); };

  return (
    <div className="mapscreen" role="dialog" aria-label="City map">
      <div className="map-top">
        <b>CITY MAP</b>
        <span className="map-legend"><i style={{ background: '#ff4a2e' }} />Shops <i style={{ background: '#ffb020' }} />Garages <i style={{ background: '#2fe6c0' }} />Petrol <i style={{ background: '#5ad1ff' }} />Places <i style={{ background: '#3dff73' }} />Pick up <i style={{ background: '#ff3df2' }} />Waypoint</span>
        <div className="map-btns">
          <button onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">−</button>
          <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
          <button onClick={recenter} aria-label="Centre on me">◎</button>
          <button className="x" onClick={close} aria-label="Close map">×</button>
        </div>
      </div>
      <div className="map-canvas" ref={box}><canvas ref={cv} style={{ width: '100%', height: '100%' }} /></div>
      <div className="map-card">
        {pick ? (
          <>
            <div><b>{pick.name}</b><small>{pick.sub} · {here(pick)} m away</small></div>
            <button className="go" onClick={setWp}>SET WAYPOINT</button>
          </>
        ) : (
          <small>{hasWp ? `Waypoint: ${game.waypoint!.name}` : 'Tap a building or the street to see it. Drag to move, scroll to zoom.'}</small>
        )}
        {hasWp && <button className="no" onClick={clearWp}>CLEAR WAYPOINT</button>}
      </div>
    </div>
  );
}
