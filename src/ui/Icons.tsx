// Small inline icons for the touch controls. They use currentColor so the button decides the colour.
const base = { viewBox: '0 0 48 48', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

/** Tall, ribbed accelerator pedal. */
export const GasIcon = () => (
  <svg {...base}>
    <path d="M17 6h14l3 36H14z" fill="currentColor" fillOpacity=".18" />
    <path d="M19 14h10M19.8 21h8.4M20.6 28h6.8M21.4 35h5.2" />
  </svg>
);

/** Wide, flat brake pedal. */
export const BrakeIcon = () => (
  <svg {...base}>
    <rect x="7" y="14" width="34" height="20" rx="5" fill="currentColor" fillOpacity=".18" />
    <path d="M14 21h20M14 27h20" />
  </svg>
);

/** Handbrake: the lever with a circled P, as on a dashboard. */
export const HandbrakeIcon = () => (
  <svg {...base} strokeWidth={2.8}>
    <circle cx="24" cy="24" r="11" />
    <path d="M20.5 31V17h5a4.2 4.2 0 0 1 0 8.4h-5" />
    <path d="M9 14.5a17 17 0 0 0 0 19M39 14.5a17 17 0 0 1 0 19" />
  </svg>
);

/** Nitro flame. */
export const NitroIcon = () => (
  <svg {...base}>
    <path d="M24 5c1 7 9 11 9 21a9 9 0 0 1-18 0c0-4 2-6 4-8 0 4 2 5 3 5 0-6-1-11 2-18z" fill="currentColor" fillOpacity=".2" />
  </svg>
);

/** Steering wheel with three spokes; the top is marked so you can see it turn. */
export const WheelSvg = () => (
  <svg viewBox="0 0 120 120" aria-hidden focusable={false}>
    <circle cx="60" cy="60" r="52" fill="rgba(12,14,24,.45)" stroke="currentColor" strokeWidth="9" />
    <circle cx="60" cy="60" r="12" fill="currentColor" />
    <path d="M10 60h26M84 60h26M60 72v38" stroke="currentColor" strokeWidth="9" strokeLinecap="round" />
    <path d="M60 4v14" stroke="#ff6a2b" strokeWidth="9" strokeLinecap="round" />
  </svg>
);
