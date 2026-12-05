# Plan: the portfolio *is* the game (New York city)

Goal: no park, no separate "hero mode". Opening the site drops you into a cinematic Manhattan-style city where you play
as **Spider-Man or Iron Man**, and every part of the portfolio is a place in that city. Recruiter mode and the static
pages stay as the fast, accessible, crawlable path.

## 1. Experience flow

1. **Home (`/`)**: instant static poster of the city (real render) with your name, title and two buttons:
   **Enter the city** (loads the game) and **Recruiter mode**. Server-rendered content stays underneath for SEO and no-WebGL visitors.
2. **Title and character select** in-world: Spider-Man or Iron Man, live 3D preview, compact controls card.
3. **Spawn in Times Square** (the hub): giant LED screens with your name and projects; the high-impact screen plays your image.
4. **Explore**: swing, fly or drive to landmark districts. Each district opens its portfolio panel (E or tap). Map fast travel,
   NOVA and a guided tour work everywhere.

## 2. Portfolio → New York map

| Portfolio section | Landmark (procedural, original geometry) | Notes |
|---|---|---|
| Hub / Arrival | **Times Square** bow-tie: LED billboard walls, red glowing steps, yellow cabs | Your image on the main screen; project ads on the others |
| Career (summary, experience, skills, resume) | **Stark Tower** (curved glass crown, helipad ring, STARK sign) | Iron Man's landing pad on the roof |
| AI research | **One WTC-style** tapered glass tower | AI project screens in the lobby and sky lobby |
| Full-stack innovation | **Hudson Yards / Flatiron-style** wedge tower plaza | Project exhibit screens on the facade |
| Product (CSBROS) | **Chrysler-style** art-deco crown | CSBROS ad screens, download panel |
| Contact / launch | **Empire State-style** spire, observation deck | Contact panel at the base and at the top |
| Freelance / client work | **Brooklyn waterfront studio** by the harbour | Enquiry form |
| Blog | **Central Park** with fountain | Blog posts |

City-wide NYC signatures: long Manhattan blocks (avenues and streets), setback towers with rooftop **water towers**,
**yellow taxis**, traffic lights, steam vents, subway entrances with green globe lamps, fire escapes, harbour and seawall.
No real brand logos: screens carry portfolio content and your supplied image.

## 3. Heroes

Only **Spider-Man** and **Iron Man**. Captain America and all his code (costume shader, shield, stats) are removed.

## 4. Bug and UX fixes

- **Keyboard capture:** while playing, the game owns arrows, Space, WASD and so on (handled in capture phase, defaults
  prevented). The page behind the game is made `inert` and any text selection is cleared, so Shift+arrows can't
  select or drag page content.
- **Focus:** HUD buttons drop focus after a click, so Space and Enter never re-trigger a button mid-game.
- **No dragging:** images and canvas are non-draggable; no text selection anywhere in the game UI.
- **Laptop layout:** character select and controls guide fit 1280×720 → 1920×1080 (compact cards, collapsible controls,
  internal scrolling); verified at 1366×768, 1536×864 and 1440×900, plus phone and tablet.

## 5. Code changes

- Remove the eco-park world (terrain, forest, river, first-person player, eco HUD) and its scripts/tests.
- `src/game/city/`: Manhattan grid generator, landmark modules (`landmarks/*.tsx`), Times Square LED system
  (shared screen shader + texture screens), street props (taxis, lights, subway entrances, water towers).
- Districts use the new landmarks; exhibits become facade/lobby LED screens with the project concept art.
- Launcher: the city is the only 3D experience (no feature flag); tour, map and NOVA wired to landmarks.

## 6. Performance budget (measured before shipping)

Home stays static-first (LCP is poster and text). Game chunk loads on Enter; Spider-Man model (0.9 MB) preloads on
hover, Iron Man (3.6 MB) only when selected. Targets on an integrated GPU: ≤ 150 draw calls steady, 60 fps high
profile, low-power profile without bloom. LED screens use one shared animated shader; image screens are compressed
WebP textures, loaded by distance.

## 7. Delivery stages (commit, push, deploy at each)

1. **Foundations:** remove Captain America and the eco-park; the city becomes the site's 3D experience; input/focus/inert
   fixes; responsive select and controls.
2. **Manhattan:** street grid, building variety, water towers, taxis, traffic lights, subway entrances.
3. **Landmarks:** Times Square (LED walls and your image), Stark Tower, One WTC, Empire State, Chrysler, Flatiron,
   Central Park, Brooklyn studio.
4. **Portfolio integration:** districts on landmarks, project screens, rooftop points, map, tour and NOVA.
5. **Polish and verification:** laptop/phone/tablet passes, Lighthouse for home, game performance, link checks, new
   poster/OG render, docs, deploy.

## 8. Feel pass (requested after Stage 3)

### 8.1 Movement realism
- Momentum-based locomotion: acceleration curves, lean into turns, stride length from speed, landing compression and rolls from height.
- Spider-Man: wall-run, ledge vault, swing-release flips, three-point landing.
- Iron Man: banked flight with roll, hover strafe, afterburner boost, superhero landing with a ground shockwave.

### 8.2 Signature stunts and cinematic slow motion
- Stunts trigger contextually (swing release at speed, dive from height, boost into landing) and from a stunt key.
- **Spider-Man**: corkscrew dive, web-zip kick, backflip release.
- **Iron Man**: barrel roll, unibeam burst, superhero landing.
- **Human**: parkour vault, slide, roll.
- Slow-mo: one global time scale (physics, animation, traffic, particles all use scaled time). Each slow-mo runs about 1.5 s at 0.25×.
- During slow-mo the camera does a 360° orbit around the hero, with letterbox bars, a bloom pulse and a muffled low-pass on the audio.
- Slow-mo has a cooldown so it stays special. Any key skips it, and reduced-motion disables it.

### 8.3 Sound everywhere
- WebAudio engine. Every sound is synthesised in code: no audio files, nothing to license, near-zero payload.
- Mix buses with gentle default levels: UI (quietest), ambience, heroes, vehicles, impacts (loudest, still capped).
- **UI**: soft hover ticks, clicks and panel opens on all portfolio pages.
- **City**: traffic hum, distant horns, Times Square crowd, fountain water, wind at altitude.
- **Heroes**: web thwip and swing whoosh, repulsor charge and blast, unibeam, thruster loop (pitch rises with speed), footsteps, landing thuds.
- **Vehicles**: engine loop with rpm pitch, gear shifts, tyre squeal, horn, doors.
- **Impacts**: glass shatter, metal crunch, explosions with low end.
- **Slow-mo**: a time-warp whoosh.
- Browsers only allow audio after a click, so "Enter the city" unlocks it. A speaker toggle in the header and HUD sets master volume and mute, and is remembered.

### 8.4 Cars and bikes
- Chase camera with speed-based FOV.
- Body roll and pitch from suspension.
- Handbrake drift with skid marks, a boost, and exhaust and tyre smoke.
- New: motorbikes, with lean into corners, wheelies and engine audio. Some are parked at districts; they ride in traffic.

### 8.5 Third character: an everyday human hero
- Walks, runs, does parkour, and drives cars and bikes.
- Styling from the user's references:
  - checked shirt with rolled sleeves, dark trousers, brown loafers;
  - steel kaapu on the wrist, aviator sunglasses, white wired earphones;
  - leather crossbody satchel;
  - red lanyard with an ID card.
- The ID card carries the portfolio owner's name and role, not a film prop.
- The face is not a copy of a real actor's likeness: the site is public.
- Needs a rigged human base model with Mixamo bone names. The existing pose solver drives it, and the costume details are added on top.

### 8.6 Delivery
- **Stage 4**: sound engine and the slow-mo/time-scale system.
- **Stage 5**: hero stunts and movement realism.
- **Stage 6**: vehicles and bikes.
- **Stage 7**: the human character.
- **Stage 8**: portfolio integration at the landmarks (was Stage 4).
- **Stage 9**: polish and verification.
