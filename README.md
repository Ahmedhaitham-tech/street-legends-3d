# STREET LEGENDS 3D

A 3D city driving game that runs in the browser. Free drive, checkpoint races and speed challenges, three cars with paint colours, a garage, traffic, and keyboard or touch controls.

**Play:** open `docs/index.html` in Chrome, Edge or Firefox (it is one self-contained file). To put it online, turn on GitHub Pages: *Settings → Pages → Branch `main`, folder `/docs`*.

## Controls
| Keyboard | Action |
|---|---|
| W / ↑, S / ↓ | Accelerate, brake then reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| Shift | Nitro (automatic gearbox) |
| Shift+O / Shift+L | Gear up / down (manual gearbox; nitro moves to N) |
| H | Horn: nearby people wave, jump or shake a fist |
| C | Camera: chase, far chase, first person, bumper, top down |
| R | Reset onto the road · + / − camera distance · Esc pause |

On phones and tablets on-screen buttons appear: steering, gas, brake, nitro, handbrake, horn, camera, pause, and gear buttons in manual mode.

## What is inside
- **Modes:** Free Drive · Checkpoint Race (3 routes) · Speed Challenge (3 targets), with stars and best times saved locally.
- **Garage:** Vortex GT, Apex R, Brute V8; 10 paints plus a custom colour. Saved in `localStorage`.
- **Settings:** volume, engine volume, gearbox, camera distance, traffic, people, graphics quality.
- **People:** pedestrians walk the sidewalks, wait for a red light before using crosswalks, step away from fast cars, react to your horn, and tumble (then get back up) if you hit them. Cars stop for anyone in the road. Set People to Off, Few or Many in Settings.
- **Sound:** every sound is generated with Web Audio (no audio files).

## Build and develop
```bash
npm install
npm run dev        # Vite dev server
npm run build      # Vite production build
npm run single     # one-file build -> docs/index.html (needs esbuild)
```
`npm run single` is the build that was tested for this release. The Vite config is standard but has not been run yet.

## Tests
Browser tests use Playwright (`tests/functional.cjs`, `tests/mobile.cjs`, `tests/people-browser.cjs`); logic tests (`tests/logic.ts`, `tests/autopilot.ts`, `tests/people.ts`) are bundled with esbuild and run in Node.

## Notes
- Three.js, react-three-fiber and drei were not available when this was built, so the game uses its own small WebGL2 renderer in `src/engine`. The interface is React.
- `src/engine` renderer and meshes · `src/game` world, cars, physics, traffic, pedestrians, missions, camera, input, audio, storage, controller · `src/ui` React screens, HUD and touch controls · `brand` logo files.
