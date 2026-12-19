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
| H | Quick horn with a headlight flash; nearby people wave, jump or shake a fist |
| F | Get out of the car (Free Drive, car nearly stopped) and back in when you stand next to it. On foot: W/S walk, A/D turn, Shift runs |
| C | Camera: chase, far chase, first person, bumper, top down |
| R | Reset onto the road · + / − camera distance · Esc pause |

On phones and tablets on-screen buttons appear: steering, gas, brake, nitro, handbrake, horn, camera, pause, and gear buttons in manual mode.

## What is inside
- **Modes:** Free Drive · Checkpoint Race (3 routes) · Speed Challenge (3 targets), with stars and best times saved locally.
- **Garage:** Vortex GT, Apex R, Brute V8; 10 paints plus a custom colour. Saved in `localStorage`.
- **Settings:** volume, engine volume, gearbox, camera distance, traffic, people, graphics quality.
- **Phone & tablet:** an on-screen steering wheel (drag it round in circles, half a turn each way is full lock, easy with one thumb; it springs back to straight; the default on phones) or arrow buttons or tilt steering; icon buttons for gas, brake, handbrake and nitro (grey icon-only pedals); tilt steering (turn the phone like a wheel; tap ⟲ to set "straight"), vibration on crashes, horn, nitro and wins (Android; iPhone Safari has no vibration), fullscreen with landscape lock, screen stays awake, button size (Small/Medium/Large) and a left-handed layout. Controls scale to every screen size.
- **Offline & install:** after the first visit the game is saved on the device and works with no internet. Open the Pages address once, wait for "Saved on this device" in Settings, then install it (browser menu: Install app / Add to Home screen; iPhone: Share, Add to Home Screen). Each new build gets a new cache name, so updates arrive on the next reload.
- **People:** pedestrians walk the sidewalks, wait for a red light before using crosswalks, step away from fast cars, react to your horn, and tumble (then get back up) if you hit them. Cars stop for anyone in the road. Set People to Off, Few or Many in Settings.
- **Police:** crash into traffic hard or knock a pedestrian over and you get a wanted star. More crimes mean up to 3 stars: 2, 3 or 4 police cars chase you along the roads, faster at each level, with flashing lights and a siren that gets louder as they get close. They cannot arrest you while you keep moving. Stay nearly stopped with a police car beside you for about 2 seconds and you are BUSTED (try again from the start). Break line of sight and stay out of sight for a few seconds and the stars fade away. You cannot get out of the car while wanted. Switch police off in Settings. Two Getaway missions start you with stars: Hot Pursuit (2 stars, 60 s) and Most Wanted (3 stars, 75 s). Lose the police for 3 stars, or survive to the end for 2.
- **Logo:** the Cruise Haven × Street Legends 3D badge is on the main menu, the app icons and the offline cache (`public/logo.png`, original in `brand/`).
- **Effects:** tyre smoke while you drift, handbrake turn or brake hard (fewer puffs on Low quality); exhaust backfire flames with a pop when you lift off the gas at high revs, change gear by hand at high revs, or the nitro runs out.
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
Browser tests use Playwright (`tests/functional.cjs`, `tests/mobile.cjs`, `tests/people-browser.cjs`, `tests/mobile-features.cjs`, `tests/fx-browser.cjs`, `tests/onfoot-browser.cjs`, `tests/police-browser.cjs`, `tests/pwa.cjs`, `tests/responsive.cjs`); logic tests (`tests/logic.ts`, `tests/autopilot.ts`, `tests/people.ts`, `tests/device.ts`) are bundled with esbuild and run in Node.

## Notes
- Three.js, react-three-fiber and drei were not available when this was built, so the game uses its own small WebGL2 renderer in `src/engine`. The interface is React.
- `src/engine` renderer and meshes · `src/game` world, cars, physics, traffic, pedestrians, missions, camera, input, audio, storage, controller · `src/ui` React screens, HUD and touch controls · `brand` logo files.

## Doors, shops and garages

About a third of the buildings on the street side have a real doorway. **Shops** have a swinging door you walk through; **garages** have a roll-up door you can drive into. Press **F** near a door to open or close it (on a phone the OUT/IN button turns into DOOR). Inside there is a lit room with a floor, counter and shelves (shops) or bay lines, a workbench and drums (garages). Logic test: `tests/doors.ts`; browser test: `tests/doors-browser.cjs`.

### Upper floors

Shops and garages are real buildings: every storey up to the 8th (taller towers are solid above that) has a floor, windows, ceiling lights and desks, joined by stairs in the back left corner. Walk up the first flight, step onto the landing, and turn to the next one. A "Floor N" message shows when you arrive. Holes in the floor are railed off, and if you do fall you land on the floor or stairs below. Cars cannot go upstairs. Logic test: `tests/interior.ts` (every building is climbed to the top and back down).

### Upper floors

Shops and garages have up to 8 storeys you can visit. Inside, a stairwell in the back left corner has two lanes of stairs (up one, back down the next) with railings round the holes in the floors. A "Floor N" message shows when you arrive. Logic test: `tests/interior.ts`.

## Mirrors

A rear-view mirror and two side mirrors draw the road behind you (a second and third view of the same city, flipped like a real mirror). They show in the cockpit and bumper views by default. **M** cycles Off / Cockpit / All views, and Settings has the same choice. On Low quality only the rear-view mirror is drawn to save the GPU.

## Phone and jobs

Press **P** (or tap the phone button) to open the phone. The game waits while it is open. Apps:

- **Taxi**: go online and ride requests pop up (Y accepts, X declines). Drive to the green circle and stop next to the person waiting there: they wave, walk to your car, get in (you can see them in the seat through the tinted window) and you take them to a named place. At the end they get out and walk away. If you drive off before they reach the car, they walk back and wait.
- **Delivery**: collect an order at a shop (you can walk there) and bring it to the address before the time runs out.
- **Wallet**: your balance, number of jobs and rating.

Paid fares include a time bonus; crashes lower the tip and the rating. Money is saved in the browser. Jobs only run in Free Drive. Logic test: `tests/jobs.ts`; browser test: `tests/jobs-browser.cjs`.

## City map and named buildings

- **Map:** press **Tab** (or click or tap the minimap) to open the full city map. The game waits while it is open. Drag to move, scroll wheel / pinch / +/- to zoom, tap a building or any spot to see its name and distance, then **SET WAYPOINT**. The waypoint shows as a pink beacon in the street and a pink dot on the minimap, and clears when you arrive. Esc or Tab closes the map.
- **Names:** every shop and garage with a door, and about 60% of the other big buildings, has a glowing name board (Pizza House, Turbo Garage, City Bank, Grand Hotel...). Shops also get a coloured awning. There are 10 kinds of shop, garages and 9 kinds of big building; a name repeats only (with a number) after all names of that kind are used. The board letters are built from boxes with a small 5x7 font (`src/game/font.ts`, `src/game/brands.ts`) because the engine has no textures.
- Taxi rides and deliveries now start and end at these named places, and the map and minimap show them (red = shop, orange = garage).
- Your car's windows are now see-through (tinted) so a passenger can be seen. Logic tests: `tests/brands.ts`, `tests/passenger.ts`; browser test: `tests/pax-browser.cjs`.

## Inside the shops and garages

Every shop and garage you can walk into has its own look, built in `src/game/furnish.ts`:

- **Every place:** a checkered floor in its own colours, a painted band round the walls in the shop colour, the name over the back wall, posters or menu boards on the side walls, coloured hanging lamps, a counter with a till, and a person who works there. They wave when you walk in and say "Welcome to ...!".
- **Pizza:** brick oven with a fire, tables with red tops and stools. **Burger:** booths, a grill and a neon jukebox. **Coffee:** espresso machine, sofa corner, plants. **Bakery:** glass cases with bread and cakes, a bread rack, an oven. **Pharmacy:** white shelves of medicine, a green cross on the wall, a fridge. **Market:** aisles of shelves, produce crates, glowing fridges. **Kebab:** a spinning shawarma spit with a hot grill. **Flowers:** buckets of flowers and a display table. **Books:** rows of tall bookshelves and armchairs with lamps. **Tech:** demo tables with glowing screens and a wall of TVs. **Garage:** a car lift, tyre stacks, a tool wall, a red toolbox, oil drums and a mechanic.
- **Buying:** stand at the counter (the hint appears) and press **F**. Food places, the market and garages sell something that refills your nitro (pizza 40, burger 45, coffee 25, croissant 20, shawarma 35, energy drink 20, garage service 80 EGP) and take the money from your phone wallet; if you are short, nothing is taken. Other shops just chat. On phones the button says BUY.
- Tests: `tests/furnish.ts` (every counter can be reached from the door), `tests/shops-browser.cjs` (screenshots of every kind of place, buying).

## Fuel and petrol stations

- **Fuel gauge:** in Free Drive, the tank (60 L) shows next to the speed. It turns orange under 20% and red, blinking, under 8%.
- **Burning:** idling sips fuel; throttle, speed and nitro burn more. A full tank lasts roughly 20 minutes at full throttle.
- **Petrol stations:** 4 stations in the city, shown on the map and minimap in teal. Each has a canopy, two pump islands and a small shop.
- **Filling up:** stop (under 9 km/h) beside a pump. It fills at 6 L/s and takes 2 EGP per litre from your work cash. With little cash it buys what it can. If you are broke and nearly empty, the attendant gives you 8 L once per visit.
- **Warnings:** at 20% a message appears and the nearest station is marked on the map as a waypoint (if you have none).
- **Empty tank:** no throttle and no nitro. If you stay stopped for 6 seconds, a tow truck takes you to the nearest station with 12 L for a fee of up to 60 EGP.
- **Missions:** fuel only applies in Free Drive; missions don't use it.
- Prices and rates are game values, not real ones. The tank refills at the start of each session (fuel is not saved).
- Tests: `tests/fuel.ts`, `tests/stations.ts`, `tests/fuel-browser.cjs`.

## Kerbs and steps

- The car now touches the ground with four wheels. Climbing a kerb tilts the body (pitch and roll) and it settles on the pavement.
- A wheel that climbs a step takes speed from the car and kicks the body up. A fast, square hit thumps (sound and camera shake); a slow or angled climb is gentle. You are never stuck on a kerb.
- Pump islands at petrol stations are low raised areas with the same behaviour.
- Test: `tests/kerb.ts`.

## Pump attendants and explosions

- Each petrol station has two attendants in green shirts, one on each pump island. They turn to face you and wave when you drive up.
- Hit a pump hard (about 25 km/h or more) and it explodes: fireball, flames for 30 seconds, a burnt wreck that no longer sells fuel, and a blast that throws your car back. The pumps next to it blow up a moment later.
- Consequences: 150 EGP damages (or all your cash if you have less), nitro emptied, police attention if police are on, and the nearby attendants run away for 45 seconds.
- A gentle touch does nothing. Pumps stay burnt for the rest of the session.
- Test: `tests/blast-browser.cjs`.

## Day, sunset and night; more realistic buildings

- **Time of day:** the sun moves across the sky. The game starts in the late afternoon, the sun sets about 80 seconds later, then dusk, night (stars, moon, lit windows, headlights) and sunrise. Nights pass faster than days. Press **T** to switch: cycle, sunset (frozen), day, night.
- **Windows:** frames and a middle bar, sills, floor-slab lines, reflections of the sky (with sun glints at sunset), more lit windows at night.
- **Walls:** brickwork near the camera, grime at street level and streaks.
- **Geometry:** corner columns, belt courses, parapets, balconies with glass rails, window air-conditioners, rooftop units, water tanks and stair blocks. Balconies and units use their own random stream, so the city layout and doors did not change.
- Test: `tests/time-browser.cjs`.

## Realism: cars, traffic, parked cars, street props
- Smooth, rounded car bodies with wheel arches, door seams/handles, grille, headlights, tail lights, number plates and brake calipers.
- 6 traffic types: sedan, microbus, hatchback, taxi, SUV, pickup (police variants too).
- Parked cars along kerbs (solid, low-detail meshes) and street props: benches, bins, hydrants, post boxes, bus shelters.
- Pedestrians with more variety (headscarf style, shoulders, noses, ears).
- Heavier geometry than before: on weak phones use the 'low' quality setting.

## Speed bumps
Yellow/black speed bumps sit across the road on about one street segment in four (about 27 m from the junction). They use the same raised-ground physics as kerbs, so slow down or the car will bounce and lose speed.

## Headlights (L key)
Press **L** to cycle headlights: auto (on at night) / on / off. They now really light the road, trees and walls ahead (a spotlight in the shader), not just a glow.
Speed bumps are now a firm trapezoid hump (12 cm, short ramps) with a white warning run-up and a yellow warning sign on each approach.

## Garage: STORM S
A fourth car, an original executive sport sedan (long bonnet, set-back cabin, slim light strips). The central avenue (x = 0) has no speed bumps so the speed challenges stay reachable.

## Interactive street + passengers
- **Breakable props:** lamp posts, traffic lights, road signs, bins, hydrants, benches, post boxes and bus shelters are knocked over (tall ones topple, small ones are thrown) when you hit them hard enough. Gentle bumps do not break them. Breaking a prop makes noise and dust; a hard crash can attract police. Props come back when you reload the page.
- **Taxi passengers react to your driving** (`src/game/ride.ts`): hard braking, speeding, sharp corners, handbrake drifting and crashes upset them (they complain, lean with the car and throw their hands up); calm driving earns compliments. How comfortable the ride was changes the fare, the stars and a possible tip.
