import { ReactNode, useState, useEffect, useRef } from 'react';
import { enterFullscreen, exitFullscreen, fullscreenSupported, isFullscreen } from '../game/device';
import type { Game } from '../game/Game';
import type { Action } from '../game/input';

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
  const needle = useRef<HTMLDivElement>(null);
  const tilt = s.steering === 'tilt';
  const [fit, setFit] = useState(() => fitScale(innerWidth, innerHeight));
  useEffect(() => {
    const f = () => setFit(fitScale(innerWidth, innerHeight));
    addEventListener('resize', f);
    addEventListener('orientationchange', f);
    return () => { removeEventListener('resize', f); removeEventListener('orientationchange', f); };
  }, []);
  useEffect(() => {
    const id = setInterval(() => setManual(game.car.manual), 400);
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
    <div className={'touch' + (s.leftHand ? ' lefty' : '') + (tilt ? ' tilting' : '')} style={{ ['--ts' as string]: String(+(SIZE_MUL[s.controlSize] * fit).toFixed(3)) }}>
      <div className="topbtns">
        <Tap className="pausebtn" label="Pause" onTap={onPause}>II</Tap>
        <Tap className="cambtn" label="Change camera" onTap={() => game.input.onCommand('camera')}>CAM</Tap>
        <Tap className="hornbtn" label="Horn" onTap={() => game.input.onCommand('horn')}>HORN</Tap>
        {fullscreenSupported() && (
          <Tap className="fsbtn" label={full ? 'Exit fullscreen' : 'Fullscreen'} onTap={() => (full ? void exitFullscreen() : void enterFullscreen())}>{full ? '✕' : '⛶'}</Tap>
        )}
        {tilt && <Tap className="calbtn" label="Recalibrate tilt: hold the phone straight and tap" onTap={() => game.tilt.calibrate()}>⟲</Tap>}
      </div>
      {tilt ? (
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
        <Hold game={game} action="nitro" className="nitrobtn" label="Nitro">N2O</Hold>
        <Hold game={game} action="handbrake" className="hbbtn" label="Handbrake">HB</Hold>
        <Hold game={game} action="brake" className="brakebtn" label="Brake and reverse">BRAKE</Hold>
        <Hold game={game} action="throttle" className="gasbtn" label="Accelerate">GAS</Hold>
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
