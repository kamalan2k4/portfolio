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
