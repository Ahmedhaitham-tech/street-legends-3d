# Street Legends 3D

A browser 3D city driving game built on a small custom WebGL2 engine (TypeScript).

**Status:** work in progress. A playable driving preview exists; menus, garage, race and speed modes, full HUD and the pause menu are still to be built.

## Play the preview
Open `dist/street-legends-preview.html` in Chrome or Edge.

| Key | Action |
|---|---|
| W / S, arrows | Accelerate / brake and reverse |
| A / D | Steer |
| Space | Handbrake |
| Shift | Nitro (automatic gearbox) |
| Shift+O / Shift+L | Gear up / down (manual gearbox, nitro on N) |
| C | Change camera (chase, far chase, first person, bumper, top down) |
| R | Reset car onto the road |

## Build the preview
Needs Node and esbuild: `ESBUILD=$(which esbuild) node scripts/build-preview.mjs`

## Layout
- `src/engine` WebGL2 renderer, math and mesh builder
- `src/game` world, cars, physics, traffic, missions, camera, input, audio, storage
- `preview` temporary entry point that wires everything together
- `brand` logo and app icon (SVG and PNG)
