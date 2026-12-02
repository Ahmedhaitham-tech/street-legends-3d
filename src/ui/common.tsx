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
      <svg viewBox="0 0 64 64" width={small ? 38 : 64} height={small ? 38 : 64} aria-hidden>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a2f5e" /><stop offset=".55" stopColor="#b9577a" /><stop offset="1" stopColor="#ff9a5c" /></linearGradient>
          <clipPath id="lc"><circle cx="32" cy="32" r="29" /></clipPath>
        </defs>
        <g clipPath="url(#lc)">
          <rect width="64" height="64" fill="url(#lg)" />
          <circle cx="32" cy="31" r="14" fill="#ffc47a" />
          <g fill="#1b1e3f"><rect x="8" y="32" width="7" height="18" /><rect x="16" y="26" width="8" height="24" /><rect x="40" y="27" width="8" height="23" /><rect x="49" y="33" width="7" height="17" /></g>
          <polygon points="0,64 0,48 64,48 64,64" fill="#15172e" />
          <polygon points="23,48 41,48 64,64 0,64" fill="#262a4d" />
          <polygon points="31,50 33,50 34,64 30,64" fill="#fff4e6" />
        </g>
        <circle cx="32" cy="32" r="29" fill="none" stroke="#fff4e6" strokeWidth="2" />
      </svg>
      <div>
        <b>STREET LEGENDS</b>
        <span>3D</span>
      </div>
    </div>
  );
}
