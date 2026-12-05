# Kamalan's Universe: plan and asset manifest

The home page becomes the start of one continuous story:

**gateway → dimensional fall → heroic landing in the city → explore as the human → suit up (Iron Man via Stark Tower, Spider-Man via nanotech) → explore suited.**

The portfolio content lives in the city's landmarks. A recruiter can always jump straight to it.

## Asset manifest (audited 2026-12-05)

### Human: `public/models/kamalan.glb`

- **Source**: the user's "Cool Man (rigged, free)", a Ready Player Me avatar.
- **Size**: 1.1 MB, 15.3k triangles, 10 meshes (head, eyes, teeth, hair, glasses, body, top, bottom, footwear).
- **Rig**: one skin of 67 joints with Mixamo names (no prefix), including full finger chains and the HeadTop_End bone.
- **Animations**: none. Animated procedurally by the existing direction-based pose solver (`src/game/rig`), so no re-rigging was needed. Verified: idle, walk, run, gestures, riding.
- **Scale and orientation**: metres, Y up, facing +Z (the rig convention).
- **Accessories**: the reference styling (lanyard and ID card, kaapu, earphones) is attached procedurally to bones; the model itself is unchanged.

### Iron Man: `public/dev-assets/heroes/ironman.glb` (Mark 85, gitignored)

- **Structure**: 10 skinned meshes split by **material** (silver, red, gold, arc reactor, lights, glass), not by armour component. All share a 66-joint Mixamo skeleton.
- **No animations.**
- **Separation workflow** (`src/game/suitup/separate.ts`):
  - Every triangle is assigned to the bone with the largest skin weight over its three vertices.
  - Bones map to components: helmet, chest, back, waist, shoulders, upper arms, forearms, gauntlets, thighs, shins, boots.
  - Chest and back are split about the torso's mean depth.
  - Each component becomes its own rigid mesh, baked in the rest pose with the same skinning transform the GPU uses (`applyBoneTransform`), in its bone's local space. The quantized GLB's bind matrices make the raw vertex positions unusable.
  - Result: 19 pieces in 6 groups.
- **Assembly**: pieces fly to the human's matching bones (bone-relative targets) and lock on in sequence. After the helmet closes, the skinned suit takes over in the same pose.
- **Limitation**: there are no separate inner mechanisms (hinges, opening panels), because the mesh has none. Open and close motions are approximated by splitting and rotating the pieces.

### Spider-Man: `public/dev-assets/heroes/spiderman.glb` (gitignored)

- A cloth suit, so no flying parts. The **nanotech suit-up** uses a shader mask:
  - The suit spreads over the body from the chest emblem with a glowing front edge.
  - Both rigs share the same pose, so the suit replaces the human exactly where it has spread.

### References

- **Fall reference** (image 8): a golden, cyan and violet vortex with speed streaks, floating islands with temples and waterfalls, and a light at the centre. The user also asked for a colourful fall.
- **Stark Tower** (image 4): already in the city (Stage 3).

### Audio

All sound was synthesised in WebAudio (pads, pulses, risers, impacts). After play-testing, the user asked for **no audio**: `SOUND_ON = false` in `src/lib/sound.ts` turns every effect, loop and score off, and the sound toggles are hidden. Flip it to bring the synth back.

Instead, the game has a **music player** (`src/game/hud/MusicPlayer.tsx`): a Spotify embed behind the "♪ Music" button. It plays a default playlist or any Spotify playlist, album or track link the visitor pastes (saved on the device as `kcs-spotify`). Signed-in Spotify users get full tracks; everyone else gets 30-second previews. Hiding the panel keeps the music playing, cinematics included.

## Experience state machine (`src/experience/state.ts`)

```
LOADING → GATEWAY_IDLE → GATEWAY_ACTIVATION → DIMENSIONAL_TRAVEL → HEROIC_LANDING → HUMAN_EXPLORATION
HUMAN_EXPLORATION ⇄ ARMOUR_SELECTION
  Iron Man: → TOWER_APPROACH → ARMOUR_ACTIVATION → ARMOUR_DEPLOYMENT → ARMOUR_FLIGHT → ARMOUR_ASSEMBLY → SYSTEM_INITIALISATION → SUITED_EXPLORATION
  Spider-Man: → NANO_SUITUP → SYSTEM_INITIALISATION → SUITED_EXPLORATION
SUITED_EXPLORATION → ARMOUR_REMOVAL → HUMAN_EXPLORATION
```

Every cinematic state:
- has a skip that jumps to its correct end state;
- owns its camera;
- blocks gameplay input.

## Navigation (kept simple)

- Every portfolio place has a readable **holo-panel** over it; **E** opens the place's content.
- **Map** (M) shows every place and fast-travels there, with links out to the CSBROS site and the blog. The product-city panel links to csbros.in too.
- The always-visible "Go to" bar was removed after play-testing (the user found it cluttered).
- **Quick access** (resume, projects, contact) is available at all times, from the gateway onwards.

## Milestones (each one is committed, pushed and deployed)

Status: **1–12 done** (2026-12-05).
- **Blog** (milestone 12; repo kamalan2k4/my-blogs, live at blogs-of-kamal.vercel.app):
  - Sticky glass header, hero with an animated ring, post and reading-time stats, collapsible About, search, and cards with reading time. Post dates are not shown anywhere (the user's choice); they stay in front matter only for ordering.
  - Post pages: reading progress, title header (the duplicate first heading is stripped), prev/next, and readable heading sizes on mobile.
  - Node pinned to 22.x in package.json, because Vercel dropped the project's Node 20 setting.
  - Plausible view counts don't work (invalid key); the user chose to leave it, and the cards hide the count.
- **End-to-end** (production): `scripts/ui-audit.mjs` (nine sizes) and `scripts/universe-enter.mjs` pass on kamalan-cs.vercel.app; mobile game HUD checked on a Pixel 7.
- **Lean pages and settings** (milestone 11):
  - `/resume` is a true one-pager: a two-sentence summary, six skills per line, three bullets per role, four projects in one line each, three achievements.
  - `/recruiter` shows three featured projects (linking to all of them), three bullets per role, and skills as one line per group (4,669 → 3,228 px).
  - Game settings live in the controls sheet (`?`): Quality (Auto/High/Balanced/Low) and Motion (System/Full/Reduced). They are saved on the device (`kcs-quality`, `kcs-motion`), honoured by `detectCapability`, and DPR and bloom change live.
  - No WebGL: the gateway still runs (2D canvas), and ENTER or `/#explore` shows the text fallback with recruiter mode at once.
  - Mobile: the speedometer was removed (it covered the touch controls), and the human's touch buttons are Jump / Move / Roll.
  - Play-test: `scripts/universe-fallbacks.mjs`.
- **Navigation** (milestone 10; `src/game/Wayfinding.tsx`):
  - Each place has a readable holo-panel (name, what's there, "press E"). It is drawn over buildings like an AR label, grows with distance and fades out beyond 150 m.
  - The "Go to" bar and arrow (`hud/Wayfinder.tsx`) were removed at the user's request; the map does fast travel.
- **Feedback round** (after milestone 11):
  - Audio off site-wide; Spotify music player in the game (see Audio).
  - The fall has no floating islands (vortex, streaks and the exit light only).
  - ENTER → fall goes through a dark violet fade (no white flash), and the game bundle preloads while the text sequence plays.
  - The ENTER button sits under the "Brace yourself" line in the page flow, with short-screen sizes; pointer cursors on every button and link (`globals.css`).
  - Play-tests: `scripts/ui-audit.mjs` (nine screen sizes: overlap, off-screen, cursor, overflow) and `scripts/universe-enter.mjs` (transition brightness, fall, music, map).
- **Suit cinematics** (milestones 5–9; `src/game/suitup/`):
  - `seq.ts`: one timeline per kind (iron-on 18.4 s, iron-off 5.4 s, nano-on 6.4 s, nano-off 3.6 s), with beats, cameras, sound cues, skip (Esc / button) and the hero swap.
  - `bay.ts` + `IronArmour.tsx`: the glass armour bay on the Stark Tower deck (five chambers; the Mark 85 in chamber 3, the rest vacant; "DEPLOYED" while worn). The pieces are cut at runtime from the Mark 85.
  - Iron-on: drone flight → chamber glass rises, gold light → exploded view → launch through the roof → bezier flight over the city to Kamalan's live position → locks in order (boots → helmet) under a 360° camera with diagnostics → flash, swap to the skinned suit → "ARMOUR ASSEMBLY COMPLETE / ALL SYSTEMS ONLINE / WELCOME BACK, KAMALAN".
  - Targets come from a hidden Iron Man rig posed in the same suit stance as Kamalan. Kamalan's body is clipped below the highest locked group, so he stays inside the armour.
  - Iron-off: helmet first, each piece pops off and flies back toward the tower; the body is revealed top-down.
  - `NanoSuit.tsx` + `avatarMask.ts`: a tap on the chest emblem, then the suit spreads from it (distance mask, blocky nanite edge glow) while the clothes are masked out. Nano-off is the reverse, back into the emblem.
  - The quick-change remains only for reduced motion, mid-air or in a vehicle, and suit-to-suit changes.
  - `hud/SuitupHud.tsx`: letterbox, messages, diagnostics and completion banner. `hud/HeroHud.tsx`: the Iron Man helmet HUD (altitude, thrust, arc ring) and the Spider-Man web corners with a spider-sense pulse near traffic.
  - Music: `suitScore`, `armourClank`, `nanoFlow`, `hudBlip` (synthesised).
  - Play-tests: `scripts/universe-ironman.mjs`, `scripts/universe-nano.mjs`.
- **Identity** (milestone 4; `src/game/suits.ts`, `hud/SuitUi.tsx`, `HoloSuit.tsx`):
  - After the landing: "Who will you be?" → Explore as Human / Suit Up.
  - The holographic suit selector (T, or the hero button in the HUD) projects the highlighted suit as a rotating hologram beside the hero.
  - Suits go on and off with a holographic quick-change (a scan ring sweeps up the body).
  - Play-test: `scripts/universe-suits.mjs`.
- **Gateway** (`src/components/universe`): 2D canvas cosmos, text sequence, energy gate, skip, motion toggle, quick access.
- **Fall** (`src/experience/DimensionalFall.tsx`): 10.6 s, seven shots, procedural vortex and streaks. The city grid inside the exit light is shaded. The floating islands were removed after play-testing.
- **Arrival** (`src/game/landing.ts`, `LandingFx.tsx`): portal, slow-motion drop, three-point landing, shockwave, cracks, welcome banner.
- **Score** (`src/lib/music.ts`): synthesised; currently off (`SOUND_ON`).
- **Play-test scripts**: `scripts/universe.mjs` (the whole opening) and `scripts/universe-landing.mjs`.

1. Cosmic gateway replaces the home page (text sequence, energy-gate button, skip, sound and reduced-motion toggles, quick access).
2. Dimensional fall: colourful vortex, floating islands, human falling pose, seven-shot camera timeline, synced score.
3. Portal exit, high fall, slow-motion three-point landing with shockwave, "WELCOME TO MY WORLD", control handed over.
4. Human exploration with the identity choice (Explore as Human or Suit Up) and the holographic suit selector (T).
5. Stark Tower armour facility: glass hall and transparent chambers (the Mark 85 bay is lit; empty bays are labelled vacant).
6. Activation: drone camera flight to the tower, then the chamber activates and the armour separates into its components.
7. Components fly to the human's live position along safe high corridors.
8. 360° assembly around the human (boots → legs → waist → torso → arms → helmet), HUD diagnostics, "WELCOME BACK, KAMALAN".
9. Spider-Man nanotech suit-up; suit removal (Iron Man pieces fly home, nano retracts); character-specific HUD.
10. Portfolio places with readable holo-panels, and the "Go to" navigation.
11. Resume page rebuilt lean; quality presets, reduced motion, mobile, no-WebGL fallback.
12. Blog site (kamalan2k4/my-blogs) UI upgrade; end-to-end tests; deploy.
