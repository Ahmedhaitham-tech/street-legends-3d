import { createContext, useContext, ReactNode, MouseEventHandler } from 'react';
import type { Game } from '../game/Game';

export const GameCtx = createContext<Game | null>(null);
export const useGame = () => useContext(GameCtx)!;

export function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

interface BtnProps {
  onClick: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
  kind?: 'primary' | 'ghost' | 'danger';
  sub?: string;
  disabled?: boolean;
  id?: string;
}

/** Every button plays the same hover and click sounds. */
export function Btn({ onClick, children, kind = 'ghost', sub, disabled, id }: BtnProps) {
  const game = useGame();
  return (
    <button
      id={id}
      className={`btn ${kind}`}
      disabled={disabled}
      onPointerEnter={() => game.audio.play('hover')}
      onClick={(e) => {
        game.audio.play('click');
        onClick(e);
      }}
    >
      <span>{children}</span>
      {sub && <small>{sub}</small>}
    </button>
  );
}

export function Stars({ n, max = 3 }: { n: number; max?: number }) {
  return (
    <span className="stars" aria-label={`${n} of ${max} stars`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < n ? 'on' : ''}>★</i>
      ))}
    </span>
  );
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={'logo' + (small ? ' small' : '')}>
      <img className="badge" src="logo.png" alt="Cruise Haven: Street Legends 3D" width={small ? 40 : 120} height={small ? 40 : 120} draggable={false} />
      <div>
        <b>STREET LEGENDS</b>
        <span>3D</span>
      </div>
    </div>
  );
}
