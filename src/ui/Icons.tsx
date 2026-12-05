// Small inline icons for the touch controls. They use currentColor so the button decides the colour.
const base = { viewBox: '0 0 48 48', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

/** Accelerator: double chevron pointing up. */
export const GasIcon = () => (
  <svg {...base} strokeWidth={4}>
    <path d="M10 26l14-14 14 14M10 40l14-14 14 14" />
  </svg>
);

/** Brake: single chevron pointing down. */
export const BrakeIcon = () => (
  <svg {...base} strokeWidth={4}>
    <path d="M10 18l14 14 14-14" />
  </svg>
);

/** Handbrake: a lever with a grip on a base plate. */
export const HandbrakeIcon = () => (
  <svg {...base} strokeWidth={3.4}>
    <path d="M8 40h32M14 34h20" />
    <path d="M18 30L33 12" strokeWidth="7" />
    <path d="M33 12l4-4" strokeWidth="9" />
  </svg>
);

/** Nitro flame. */
export const NitroIcon = () => (
  <svg {...base}>
    <path d="M24 5c1 7 9 11 9 21a9 9 0 0 1-18 0c0-4 2-6 4-8 0 4 2 5 3 5 0-6-1-11 2-18z" fill="currentColor" fillOpacity=".2" />
  </svg>
);

/** Steering wheel: grey rim, hub and three spokes. The top is marked so you can see it turn. */
export const WheelSvg = () => (
  <svg viewBox="0 0 120 120" aria-hidden focusable={false}>
    <circle cx="60" cy="60" r="52" fill="rgba(20,22,30,.35)" stroke="currentColor" strokeWidth="9" />
    <path d="M10 56q20-8 36 2M110 56q-20-8-36 2M60 74v38" stroke="currentColor" strokeWidth="11" strokeLinecap="round" fill="none" />
    <circle cx="60" cy="62" r="15" fill="currentColor" />
    <path d="M60 4v13" stroke="#ff6a2b" strokeWidth="8" strokeLinecap="round" />
  </svg>
);
