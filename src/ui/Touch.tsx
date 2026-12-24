import { PhoneIcon } from './Icons';
import { ReactNode, useState, useEffect, useRef } from 'react';
import { enterFullscreen, exitFullscreen, fullscreenSupported, isFullscreen } from '../game/device';
import type { Game } from '../game/Game';
import type { Action } from '../game/input';
import { GasIcon, BrakeIcon, HandbrakeIcon, NitroIcon, WheelSvg } from './Icons';

function Hold({ game, action, className, children, label }: { game: Game; action: Action; className: string; children: ReactNode; label: string }) {
  const [down, setDown] = useState(false);
  const set = (on: boolean) => { game.input.setTouch(action, on); setDown(on); };
  return (
    <button
      className={`tbtn ${className}` + (down ? ' down' : '')}
      aria-label={label}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); set(true); }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

function Tap({ onTap, className, children, label }: { onTap: () => void; className: string; children: ReactNode; label: string }) {
  return (
    <button className={`tbtn tap ${className}`} aria-label={label} onPointerDown={(e) => { e.preventDefault(); onTap(); }} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </button>
  );
}

/** A steering wheel you turn with one finger. It springs back to straight when you let go. */
function Wheel({ game }: { game: Game }) {
  const frame = useRef<HTMLDivElement>(null);
  const disc = useRef<HTMLDivElement>(null);
  const st = useRef({ id: -1, rot: 0, last: 0, moved: true });
  /** Half a turn each way (180 degrees) is full lock: easy with one thumb on a phone. */
  const MAX = 180;
  const angleAt = (e: { clientX: number; clientY: number }) => {
    const r = frame.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  useEffect(() => {
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = st.current;
      // Let go, or grab it again before it has straightened and not yet turned it: it keeps returning to straight.
      if (w.id < 0 || !w.moved) w.rot = Math.abs(w.rot) < 0.5 ? 0 : w.rot * Math.exp(-12 * dt);
      if (disc.current) disc.current.style.transform = `rotate(${w.rot}deg)`;
      game.input.wheel = Math.max(-1, Math.min(1, -w.rot / MAX));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); game.input.wheel = 0; };
  }, [game]);
  const release = (e: React.PointerEvent) => { if (e.pointerId === st.current.id) st.current.id = -1; };
  return (
    <div
      className="wheelbox"
      ref={frame}
      role="slider"
      aria-label="Steering wheel: drag in a circle to turn"
      onPointerDown={(e) => {
        if (st.current.id >= 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        st.current.id = e.pointerId; st.current.last = angleAt(e);
        // Grabbing a wheel that is still springing back starts a new turn from straight, so a quick right then left works.
        st.current.moved = Math.abs(st.current.rot) < 1;
      }}
      onPointerMove={(e) => {
        const w = st.current;
        if (e.pointerId !== w.id) return;
        // Add up the small turns so the wheel can go round more than half a circle.
        const box = frame.current!.getBoundingClientRect();
        // Near the middle the angle jumps about wildly, so ignore the finger there.
        if (Math.hypot(e.clientX - (box.left + box.width / 2), e.clientY - (box.top + box.height / 2)) < box.width * 0.12) return;
        const a = angleAt(e);
        const d = ((((a - w.last + 180) % 360) + 360) % 360) - 180;
        w.last = a;
        if (Math.abs(d) > 0.5) w.moved = true;
        w.rot = Math.max(-MAX, Math.min(MAX, w.rot + d));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="wheeldisc" ref={disc}><WheelSvg /></div>
    </div>
  );
}

/** How much to shrink or grow the controls so both clusters and the speedometer always fit the screen. */
export function fitScale(w: number, h: number) {
  const f = h > w ? Math.min(w / 500, h / 760) : Math.min((w - 186) / 430, h / 400);
  return Math.max(0.55, Math.min(1.15, f));
}
const SIZE_MUL = { small: 0.85, medium: 1, large: 1.18 };

export function isTouchDevice() {
  return new URLSearchParams(location.search).has('touch') || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
}

/** On-screen controls for phones and tablets. */
export function Touch({ game, onPause }: { game: Game; onPause: () => void }) {
  const s = game.save.settings;
  const [manual, setManual] = useState(s.transmission === 'manual');
  const [full, setFull] = useState(isFullscreen());
  const [foot, setFoot] = useState(game.onFoot !== null);
  const [free, setFree] = useState(game.mission.mode === 'free');
  const [door, setDoor] = useState(false);
  const needle = useRef<HTMLDivElement>(null);
  const tilt = s.steering === 'tilt';
  const wheel = s.steering === 'wheel';
  const [fit, setFit] = useState(() => fitScale(innerWidth, innerHeight));
  useEffect(() => {
    const f = () => setFit(fitScale(innerWidth, innerHeight));
    addEventListener('resize', f);
    addEventListener('orientationchange', f);
    return () => { removeEventListener('resize', f); removeEventListener('orientationchange', f); };
  }, []);
  useEffect(() => {
    const id = setInterval(() => { setManual(game.car.manual); setFoot(game.onFoot !== null); setFree(game.mission.mode === 'free'); setDoor(game.useDoor() !== null || game.serveNear() !== null); }, 250);
    const onFs = () => setFull(isFullscreen());
    document.addEventListener('fullscreenchange', onFs);
    return () => { clearInterval(id); document.removeEventListener('fullscreenchange', onFs); };
  }, [game]);
  // Tilt indicator: a wheel that turns with the phone.
  useEffect(() => {
    if (!tilt) return;
    let raf = 0;
    const loop = () => {
      const a = game.tilt.active ? Math.max(-60, Math.min(60, game.tilt.angle)) : 0;
      if (needle.current) needle.current.style.transform = `rotate(${a}deg)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [game, tilt]);
  return (
    <div className={'touch' + (s.leftHand ? ' lefty' : '') + (tilt ? ' tilting' : '') + (wheel ? ' wheeling' : '') + (foot ? ' onfoot' : '')} style={{ ['--ts' as string]: String(+(SIZE_MUL[s.controlSize] * fit).toFixed(3)) }}>
      <div className="topbtns">
        <Tap className="pausebtn" label="Pause" onTap={onPause}>II</Tap>
        <Tap className="phonebtn" label="Phone" onTap={() => game.input.onCommand('phone')}><PhoneIcon /></Tap>
        <Tap className="cambtn" label="Change camera" onTap={() => game.input.onCommand('camera')}>CAM</Tap>
        {(free || door) && <Tap className="usebtn" label={door ? 'Use the door or counter' : foot ? 'Get back in the car' : 'Get out of the car'} onTap={() => game.input.onCommand('use')}>{door ? (game.useDoor() ? 'DOOR' : 'BUY') : foot ? 'IN' : 'OUT'}</Tap>}
        <Tap className="hornbtn" label="Horn" onTap={() => { game.input.onCommand('horn'); window.setTimeout(() => game.input.onCommand('hornUp'), 0); }}>HORN</Tap>
        {fullscreenSupported() && (
          <Tap className="fsbtn" label={full ? 'Exit fullscreen' : 'Fullscreen'} onTap={() => (full ? void exitFullscreen() : void enterFullscreen())}>{full ? '✕' : '⛶'}</Tap>
        )}
        {tilt && <Tap className="calbtn" label="Recalibrate tilt: hold the phone straight and tap" onTap={() => game.tilt.calibrate()}>⟲</Tap>}
      </div>
      {wheel ? (
        <Wheel game={game} />
      ) : tilt ? (
        <div className="tiltwheel" aria-label="Tilt steering: turn your phone like a steering wheel">
          <div className="tiltdisc" ref={needle}><i /></div>
          <small>{game.tilt.active ? 'TILT' : 'NO SENSOR'}</small>
        </div>
      ) : (
        <div className="steer">
          <Hold game={game} action="left" className="steerbtn" label="Steer left">◀</Hold>
          <Hold game={game} action="right" className="steerbtn" label="Steer right">▶</Hold>
        </div>
      )}
      <div className="pedals">
        <Hold game={game} action="nitro" className="nitrobtn" label="Nitro"><NitroIcon /></Hold>
        <Hold game={game} action="handbrake" className="hbbtn" label="Handbrake"><HandbrakeIcon /></Hold>
        <Hold game={game} action="brake" className="brakebtn" label="Brake and reverse"><BrakeIcon /></Hold>
        <Hold game={game} action="throttle" className="gasbtn" label="Accelerate"><GasIcon /></Hold>
      </div>
      {manual && (
        <div className="gears">
          <Tap className="gearbtn" label="Gear up" onTap={() => game.input.onCommand('gearUp')}>+</Tap>
          <Tap className="gearbtn" label="Gear down" onTap={() => game.input.onCommand('gearDown')}>−</Tap>
        </div>
      )}
    </div>
  );
}
