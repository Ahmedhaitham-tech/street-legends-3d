import { ReactNode, useState, useEffect } from 'react';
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

export function isTouchDevice() {
  return new URLSearchParams(location.search).has('touch') || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
}

/** On-screen controls for phones and tablets. */
export function Touch({ game, onPause }: { game: Game; onPause: () => void }) {
  const [manual, setManual] = useState(game.save.settings.transmission === 'manual');
  useEffect(() => {
    const id = setInterval(() => setManual(game.car.manual), 400);
    return () => clearInterval(id);
  }, [game]);
  return (
    <div className="touch">
      <Tap className="pausebtn" label="Pause" onTap={onPause}>II</Tap>
      <Tap className="hornbtn" label="Horn" onTap={() => game.input.onCommand('horn')}>HORN</Tap>
      <Tap className="cambtn" label="Change camera" onTap={() => game.input.onCommand('camera')}>CAM</Tap>
      <div className="steer">
        <Hold game={game} action="left" className="steerbtn" label="Steer left">◀</Hold>
        <Hold game={game} action="right" className="steerbtn" label="Steer right">▶</Hold>
      </div>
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
