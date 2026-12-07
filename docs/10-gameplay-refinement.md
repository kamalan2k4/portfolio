# Gameplay refinement report

Brief: `Kamalan_Universe_Claude_Prompt.txt` (gameplay refinement, superhero mechanics, cinematics, stability, mobile motion controls). This report records the audit's root causes and each milestone's status. A milestone is marked done only after it was run, tested and committed.

## Audit: root causes (2026-12-06)

| Symptom | Root cause (file) |
| --- | --- |
| Characters slide or fall off a roof right after landing | `moveAndCollide` (HeroController) moves the full step, then runs the **horizontal** wall push-out first. A fast fall sinks below the roof top within one frame (30 m/s × 16 ms ≈ 0.5 m). `collide()` then sees the capsule inside the box and pushes it **sideways off the building**. `surfaceBelow` also only accepts surfaces within 0.6 m above the feet, so a deeper sink misses the roof entirely. Vertical resolution needs to come first, from the previous height, with sub-stepping. |
| Spider-Man flies instead of swinging | `findAnchor` fabricates an anchor 28 m up in **open sky** when no building is hit ("so swinging never dead-ends"). Release adds **+7 m/s up** and **×1.08 speed** every time. The rope also reels in 2.5 m/s, and stick input adds 16 m/s² of free thrust while swinging. Together these give a net energy gain on every swing, i.e. flight. |
| Webs attach to arbitrary points | The same fabricated sky anchor. Only the first raycast hit is used: there is no scoring for height, direction, clearance or trajectory. |
| Web origin | Drawn from `body.rightHand` (a skeletal point, correct), but always the right hand. No alternating hands. |
| Physics depends on frame rate | Variable `dt` (clamped to 50 ms), one integration step per frame, rope constraint applied once per frame. |
| Intro differs between visits | (1) `UniverseGateway` uses a **shortened RETURNING schedule** once `kcs-gateway-seen` is stored. (2) The OS "reduce motion" setting (common on phones) **silently skips** the fall, the landing and every suit cinematic. (3) The fall's clock starts on mount, **before the human model has loaded**: on slow devices the hero is missing for part of the fall. |
| Suit-up sometimes an abrupt swap | `chooseSuit` falls back to the 1.4 s quick-change when the hero isn't grounded (mid-air, any small hop), under reduced motion, or for suit-to-suit changes. It doesn't wait for a safe landing. |
| Iron Man's armour removal | `iron-off` flies the pieces back from wherever he is. There is no Stark Tower helipad sequence (no gantry, no robotic arms, no storage hand-off). |
| No perching, no in-play stunt shots beyond one generic 360° orbit | Only `cinematic()`: a single orbit shot with random triggers. There is no stunt director, eligibility rules, shot variety or perch system. |
| Caching | No service worker. Next.js serves content-hashed JS/CSS. GLBs in `/public` are served with Vercel's default caching. Persisted keys: `kcs-quality`, `kcs-motion`, `kcs-gateway-seen`, `kcs-sound`, `kcs-spotify`. **No transient cinematic state is persisted.** The repeat-visit differences come from the gateway-seen key and reduced motion, not from caches. |

## Milestones

1. **G1 Stability**: deterministic intro, fall asset gate, reduced-motion notice, lifecycle (hidden tab), reset on mount.
2. **G2 World physics**: sub-stepped character controller, vertical-first resolution, roof landings, edges, for every hero.
3. **G3 Spider-Man**: scored anchors on real geometry only, fixed-step pendulum, no free lift, web from the active hand, "no anchor" indication.
4. **G4 Signature behaviours**: rooftop perch (PERCH), landing roll / three-point landing, wall run.
5. **G5 Stunt director**: shared director (eligibility, cooldown, time scale, camera ownership), web-release slow motion with mid-air web shot, Iron Man boost, take-off and hero landing.
6. **G6 Transformations**: queue a request until a safe landing, suit-to-suit chains (off, then on), live-position targeting checks.
7. **G7 Stark Tower helipad**: landing zone, gantry and robotic arms, piece-by-piece removal, armour returns to its chamber, human playable on the pad.
8. **G8 Mobile motion controls**: sensor permission, screen-orientation correction, calibration, dead zone, sensitivity, Touch/Motion/Hybrid modes, onboarding, optional shake.
9. **G9 Diagnostics and polish**: dev-only debug panel (`?debug=1`), regression scripts, production build and deploy.

## Status

- **G1 Stability: done.**
  - The gateway plays the same full sequence on every visit; the shortened returning-visitor schedule is removed, and "Skip intro" stays.
  - The fall's clock waits for the falling hero to load and render, with an "Opening the portal…" line meanwhile. If the model fails, the fall plays without it.
  - When reduced motion is on, the gateway says the cinematics will be skipped and offers "Play the full cinematics".
  - Every mount resets the runtime, the time scale, the suit cinematic, the quick-change and input. Hiding the tab drops held input.
  - Test: `scripts/universe-stability.mjs` (5/5 pass: repeat visits 11.7 s / 11.0 s to ENTER, fall waits during a 6 s model delay, reduced-motion notice and opt-out).
- **G2 World physics: done.**
  - Movement runs at a fixed 120 Hz (an accumulator in `HeroController`), so it behaves the same at any frame rate.
  - The new controller (`moveAndCollide` → `subStep`) moves at most 0.2 m per sub-step and resolves **vertical first** from the previous height, so landings stop on roofs at any elevation.
  - The wall push-out uses the capsule raised by 0.6 m, so knee-high ledges are stepped onto.
  - Grounded characters stay down over drops of up to 0.45 m. `supportBelow` samples a small footprint, so you leave a roof only when you really pass its edge.
  - Iron Man touches down when descending or slow, and otherwise skims the surface.
  - Test: `scripts/universe-physics.mjs`, 28/28 pass: human, Spider-Man and Iron Man each land on a low roof (15 m) and a tall roof (171 m), stand without drifting (0.000 m), walk across without falling and fall past the edge. The human does the same on the Stark Tower deck (154 m).
- **G3 Spider-Man swing: done.**
  - Anchors come only from real building facades. Rays fan ahead and above along his heading, blended with the camera. Each hit is scored for being ahead of him, height above (about 24 m is ideal), distance (about 42 m), sideways angle and street clearance at the bottom of the arc. Sky, the ground, roof tops, anchors behind him and arcs that would hit the street are rejected. If nothing qualifies, no web fires: the reticle flashes "No anchor in range" and he falls.
  - The swing is a pendulum stepped at the fixed physics rate. Gravity and the rope constraint do the work. The stick only steers across the rope and gives a small pump through the low half of the arc, so there is no free lift. Speed is capped at 55 m/s. Near the street the rope reels in so the arc clears it.
  - Letting go keeps his velocity exactly as it is, with no added boost. Fast exits throw a trick that fits the exit angle.
  - Air control no longer brakes momentum, for every hero. Before, the air step pulled speed back toward run speed, or to zero with no input, which killed swing exits and long jumps.
  - Spider-Man sticks to a wall only on a fairly head-on hit. Brushing a facade at speed slides along it and the swing carries on.
  - The web leaves from the hand on the anchor's side (or alternates), and visibly shoots out over 0.12 s. The swing pose uses the same arm. The reticle turns aqua when it is on a building within zip range.
  - Test: `scripts/universe-swing.mjs`, 13/13 pass on two consecutive runs:
    - Open sky: no web is fabricated, "no anchor" is shown, gravity takes over.
    - Canyon: the anchor is on a facade ahead of him, and he swings through and rises.
    - The release adds no energy (+0.1 %), and he peaks below the anchor.
    - A 10 s chain links 6–10 swings, stays below 41 m, swing speed ≤ 51 m/s.
    - The same swing under 4× CPU throttling ends within 0.02–0.06 m of the unthrottled one.
- **G4 Signature behaviours: done.**
  - Hard landings depend on speed:
    - Fast: a forward roll that keeps 85 % of the speed, for Spider-Man and the human.
    - Slow (Spider-Man): a three-point landing with the pelvis dropped, held for about 0.35 s before he can move.
    - Iron Man keeps his own superhero landing.
  - Wall run: a glancing hit at 12 m/s or more on a wall at least 3 m taller than him runs along it. Gravity is light at first, forward input keeps the pace, and the body tips so the feet are on the facade. He peels off at the wall's end, after 1.8 s or below 7 m/s. Jump kicks off away from the wall.
  - Perch:
    - Standing still near the lip of a roof with a drop of 8 m or more shows **E Perch** (a **Perch** button on touch). The district's door keeps priority for E.
    - E snaps him to the lip, facing out, in a deep crouch with his head slowly scanning the skyline.
    - The camera opens on a low front three-quarter hero shot, then moves behind and above him to look over the city. Looking around hands the camera back.
    - Exits: jump (or pushing forward) dives off outwards, and holding jump turns the dive into a swing. Pulling back or E stands him up.
  - Test: `scripts/universe-signature.mjs`, 20/20 pass:
    - Three-point landing: plants, holds 0.00 m for 0.3 s, then runs.
    - Landing roll: rolls forward at 12.8 m/s.
    - Wall run: covers 24.9 m, ends by itself, and the kick-off leaves at 10 m/s.
    - Perch: no prompt mid-roof and a prompt at the edge, on the lip 0.22 m in and facing out, holds steady, stands up, and the dive turns into a swing.
  - Pose screenshots were reviewed (perch front and over-shoulder, wall run, landing). The perch hand hangs between the knees rather than touching the ledge.
- **G5 Stunt director: done.**
  - `src/game/stunts/director.ts` is the one owner of gameplay cinematics. Moments in play *request* a shot.
  - The director checks, in order: reduced motion, free play (no suit cinematic or selector), priority, the 9 s global cooldown, a per-shot cooldown, chance (so it isn't every swing), and a framing with clear space round the hero.
  - It then owns the camera and `rt.timeScale` for the shot and hands both back. Phase changes, suit cinematics, the selector and driving cancel a shot.
  - Slow motion goes through `rt.timeScale`, which the fixed-step physics and the animation share, so the simulation slows, not only the poses. Shots never change momentum.
  - Framings are relative to the hero and his direction of travel, and pulled in front of any building in the way.
  - **Spider-Man release** (fast release, after a chain of two or more swings):
    - Slow motion at the release, with one of four framings: side left, side right, low front three-quarter, high trailing.
    - A trick that finishes inside the slow motion (twist, backflip, or a relaxed open pose).
    - A mid-air web from the wrist to a real facade, only if one is in reach.
    - Back to speed as it goes taut, with the camera blending to a view behind him.
  - **Iron Man:**
    - Boost: afterburner from cruising speed, with a camera alongside and flared repulsors.
    - Aerial turn: a hard bank at speed, framed from outside the turn.
    - Heroic landing: a steep, fast descent goes slow-motion about half a second before impact. The superhero landing plays with a restrained impact (smaller than before), then he returns to speed.
    - Rooftop take-off: a low angle looking up as the repulsors lift him.
  - The Q stunt key plays the existing 360° orbit, even inside the automatic cooldown.
  - Not included from the brief's list: depth-of-field post-processing and motion trails. Audio sync is the existing slow-motion muffle with its in and out cues, plus a web "thwip" on the taut beat.
  - Test: `scripts/universe-stunts.mjs`, 20/20 pass on two consecutive runs:
    - Release: the chain is counted. The shot starts on a 30 m/s release, time drops to 0.22, and the physics slows too (3.7 m moved against 16.8 m at full speed). The mid-air web lands on a facade, the shot ends on time, and time and camera are handed back. A slow release doesn't trigger it.
    - Q orbit, cancellation by the selector, and reduced motion skipping shots.
    - Iron Man boost (down to 0.30, continuing at 75 m/s), turn, landing (0.25 before touchdown) and take-off.
  - Screenshots of the side and front framings, and of the wrist-and-web beat, were reviewed.
- **G6 Transformations: done.**
  - The transformation manager (`transform` in `src/game/suits.ts`) never swaps suits abruptly.
  - Queueing: a change requested when he isn't safely on his feet (mid-air, swinging, on a wall, flying, in a vehicle) is queued, and a HUD line says what's needed ("Land to change into…", "Leave the vehicle…"). Iron Man is guided to the island and straight down. The cinematic starts once he's grounded, any landing hold is over and no stunt shot is playing.
  - A perched hero steps back onto the roof and changes at once.
  - Suit to suit chains the two cinematics: the old suit comes off, then the new one goes on.
  - Picking your current suit cancels a queued change. Reduced motion keeps the quick holographic change (the user's explicit setting).
  - The cinematics follow the live position and facing (`rt.pos`, `rt.yaw`): armour flight targets, the nanotech root and the camera path. The checks confirm they play where he landed.
  - Test: `scripts/universe-transform.mjs`, 15/15 pass:
    - Mid-air: queued, no swap in the air, nano-on starts on landing with 0.000 m drift, ends as Spider-Man.
    - Spider-Man to Iron Man: nano-off, then iron-on, without moving.
    - Iron Man in flight to human: guided down with the HUD line, iron-off on the ground.
    - Cancel, the perch case, and the reduced-motion quick change.
    - The test skips through each cinematic once its start, kind and position are checked. The cinematics themselves are unchanged.
- **G7 Stark Tower helipad: done.**
  - Zone: landing Iron Man on the pad (`src/game/suitup/dock.ts`, radius 6.2 m on the deck's south-east edge) starts a 2.5 s countdown. The HUD shows "Stark helipad · armour removal in N · Space to keep flying". Taking off or leaving the pad cancels it, and it won't fire again until he has been more than 2 m clear of the pad. Reduced motion skips it.
  - The docking (`iron-dock`, 16.6 s):
    - The bay recognises the suit.
    - An extraction gantry (a steel ring with a light strip, `Gantry.tsx`) rises out of a slot in the pad and unfolds nine two-segment IK robotic arms, with two holographic diagnostic panels behind it.
    - He walks through the ring with a heavy armoured gait (`suitWalk`). Each arm reaches its unit, its gripper closes, and the unit is released and drawn out to the ring. It is then flown home on a curve into chamber 03, which opens for the pieces and closes behind the last.
    - Release order: helmet (5.4 s), right/left arm, torso, waist, legs, boots (10.3 s). The armour and the arms share one tip function, so a held piece stays in its gripper.
    - His body is revealed band by band as each group comes off. The lock-on glow is soft here (`uClipGlow`).
  - Slow motion on the helmet locks and the chest coming away. Eight camera beats: establishing, gantry side-on, arms, helmet close-up, chest, orbit, reveal, and a final shot of the Mark 85 reassembled in its chamber.
  - Armour registry (`armour` in state: stored / deployed / returning). Suit-up marks it deployed, suit-off and docking mark it returning, and storage marks it stored. The bay label follows it.
  - He ends as Kamalan, standing on the helipad and playable.
  - Test: `scripts/universe-helipad.mjs`, 13/13 pass:
    - countdown, cancel by take-off, and no repeat while he's still on the pad
    - the full 16.6 s docking played unskipped, with the release order and the gripper holding each piece
    - registry transitions, ending human on the pad, and control returning
  - Regression: transform, stability, physics, swing, signature and stunts all pass, and vitest passes (22). `scripts/universe-suits.mjs` dated from milestone 4 and waited 10 s for a swap that the later suit-up cinematic makes at 15 s. It now checks that the cinematic starts, then skips it, and it passes.
  - Known limits:
    - The walk stays on the pad. There are no stairs down into the tower, so he finishes on the helipad.
    - In the helmet close-up, the helmet's inner collar geometry reads as overexposed bright-yellow slabs under the lifted helmet.
- **G8 Mobile motion controls: done (validated in simulation only, see the note below).**
  - Architecture (`src/game/motion/`):
    - One central set of sensor listeners, outside React (`sensors.ts`). The pipeline:
      1. DeviceOrientation β/γ gives gravity in the device frame.
      2. Screen correction for portrait, both landscapes and upside-down.
      3. Tilt relative to the calibrated neutral.
      4. Frame-rate-independent filtering.
      5. Dead zone (4°) and full-input range (30°).
      6. Sensitivity and inversion.
      7. An ease-in ramp gives `motion.out`.
    - The compass (α) is never used, so it can't drift.
    - Readings are processed once a frame from the game loop. No React render happens per reading.
  - Calibration:
    - "Hold your phone comfortably" captures a steady 0.7 s window (standard deviation under 1.5°) as neutral. An unsteady hold is accepted after 3 s.
    - RECENTER CONTROLS sits as a button above the stick and in settings.
    - An orientation change, or a return after more than 10 s away, recalibrates on its own.
  - Character adapters (`adapters.ts`) feed the same fixed-step physics through one `ctl` layer:
    - Iron Man flying: left/right banks and curves the path. Forward pitches into a dive, back into a climb. Levelled out, he holds course and speed; he never stops, snaps or teleports.
    - Spider-Man airborne or swinging: tilt steers the swing and air control within the existing limits, leans the body, and biases the next anchor to that side. Forward tilt dives.
    - Spider-Man's back tilt is a pull-up that redirects speed, never adds it. It has a fixed budget per airborne phase (0.55 rad), so it can't become a glide. Webs still need a real facade.
    - Grounded heroes: tilt turns the heading while moving. In Motion mode, forward/back tilt walks; with no tilt he stands still. Rooftop support and collisions are unchanged.
    - Wall climb, wall run, perch and zip ignore the tilt, so there are no accidental dives.
    - The stick always wins where it's touched (predictable Hybrid priority).
    - The avatar leans and pitches with the tilt. The camera banks by the player's setting.
  - Stunt director:
    - Motion banking, dives and climbs drive the real physics, so the same director shots trigger when eligible. A hard bank at speed playing the iron-turn shot is tested.
    - During a shot, steering keeps 40% influence.
    - The stunt-frequency setting scales automatic shot chance (Off/Low/Normal/High). Manual shots always play.
  - Shake (opt-in, off by default): a double shake is two peaks over 17 m/s² of linear acceleration, 0.12–0.7 s apart, followed by a 2.5 s cooldown.
    - Iron Man in flight: a 1.4 s boost.
    - Spider-Man in the air: a trick when he isn't already mid-trick, with no added lift.
    - Ignored outside play and during shots.
  - Modes and UI (`hud/MotionUi.tsx`):
    - Control modes: Touch, Motion (the joystick steps aside, action buttons stay) and Hybrid (recommended, the default once enabled).
    - Touch devices get a one-time offer. Later visits get a "Tap to resume motion controls" chip, which recalibrates without replaying the tutorial.
    - The onboarding:
      1. YOUR DEVICE IS NOW YOUR CONTROLLER.
      2. Pilot interface, sensor detection and screen orientation.
      3. Calibration.
      4. FLIGHT CONTROLS ONLINE.
      5. Animated phone illustrations with instructions for the current hero.
      6. A live practice gauge that ticks left/right/forward/back while the hero stays put.
    - The onboarding is skippable at any point.
    - The settings block (the ⚙ button on touch, in Controls & settings) has: mode, recenter, horizontal/vertical sensitivity, smoothing, dead zone, full-tilt range, camera bank, inversions, shake and stunt frequency.
  - Permissions and lifecycle:
    - The iOS `requestPermission` is called inside the tap.
    - Sensor availability is verified by waiting for a real reading. Denied or missing sensors get a one-line explanation, touch stays fully working, and nothing is skipped.
    - Steering is suspended during every cinematic, menu and the onboarding. Afterwards stale input is cleared and control eases back in over 0.6 s.
    - Backgrounding neutralises input. Only preferences are saved (`ku.motion.v1`), never live input or calibration. Leaving the game detaches the listeners.
  - Tests:
    - `src/game/motion/motion.test.ts` (16 tests): gravity, all four screen rotations, wheel tilt not reading as pitch, dead zone and range, frame-rate-independent smoothing, shake versus walking and jolts, and every adapter case.
    - `scripts/universe-motion.mjs`, 46 checks on an emulated phone with simulated DeviceOrientation/DeviceMotion events through the real pipeline:
      - offer, onboarding and practice with no movement; neutral and dead zone
      - Hybrid versus Motion walking and steering; a rooftop crossing that falls only past the edge
      - Iron Man: neutral hold, left/right, dive, climb, both combined turns, gentle versus strong, the iron-turn shot, collisions, stick priority
      - shake off by default and the opt-in boost
      - Spider-Man: dive, pull-up limits (energy and altitude), swing steering, no web without an anchor
      - the suit cinematic and the helipad with steering suspended, then the ease-back
      - recenter, background/resume, orientation change, landscape (angle 90), revisit and resume, denied and unsupported sensors
    - All 46 checks passed on 5 of the last 7 runs. The two exceptions:
      - Two checks failed on test timing (a frame hitch counted as a jump, and drift measured after control had resumed). Both were fixed in the script.
      - One run missed the iron-turn shot once. The script now logs the director's refusal reason if it happens again.
    - Full regression (swing, signature, stunts, transform, helipad, physics, stability, suits) and vitest all pass.
  - **Not done: physical-device testing.** Validation used Chrome's mobile emulation with simulated sensor events. No real Android or iOS phone was used, so the iOS permission prompt, real sensor noise and the dead-zone/range tuning by hand still need a pass on actual devices.
- **G9 Diagnostics, regression and release: done.**
  - Developer diagnostics panel (`src/game/debug/`):
    - Opens only on a development build with `?debug=1` (for example `localhost:3200/?debug=1#explore`).
    - The check is constant-folded out of production builds. The built chunks contain none of the panel's code, and the production server ignores `?debug=1`; both are tested.
  - Live fields, updated per animation frame with no React renders: character, state, grounded, the ground surface (street, building # and roof height, landmark, Stark helipad, or height above it when airborne), position, velocity, physics step (8.33 ms fixed and sub-steps last frame), web anchor, web length, web tension (taut with radial speed, or slack by), cinematic and phase (dock stages named), stunt shot (or the last refusal reason), camera owner, time scale, asset loading per GLB, transformation, armour registry, motion status, app version, asset version and frame rate.
    - App version is the package version plus the commit, from `next.config` `env`: Vercel's SHA, or local git.
    - Asset version is the server's ETag and size for each hero model.
  - Scene overlays (toggles), all drawn from live runtime data:
    - building colliders within 60 m and the collision capsule
    - the ground ray
    - the last web search (every ray, red rejected / green qualified, and the valid facade hits, plus the reticle hit)
    - the rope and its constraint circle (orange when taut)
    - the perch point and the helipad zone (detection radius and pad)
    - recorded armour flight paths (the real trails of every piece in flight, for suit-up, suit-off and docking)
    - skeletal attachment points (head, spine, hips, forearms, hands, legs, feet)
  - Test: `scripts/universe-debug.mjs`, 17/17 on dev (panel hidden without the flag; every field checked against the runtime; web search recorded while swinging; docking phase, camera owner and armour state; 19 pieces' flight trails). `--prod` against `next start` also passes: no panel even with `?debug=1`.
  - Regression scripts (`node scripts/<name>.mjs <baseUrl> <outDir>`): `universe-stability`, `-physics`, `-swing`, `-signature`, `-stunts`, `-transform`, `-helipad`, `-suits`, `-motion` and `-debug`, plus vitest (38 tests).
  - Production build: `next build` compiles with no errors or warnings, and all routes generate. Against the production server (`next start`), stability passes and all 46 motion checks pass.
- **G10 Perch and falling poses: done.**
  - Perch sit: the edge is found on the building's own box, so he sits exactly on the lip (0.14 m in, clamped away from corners), facing out, legs over the drop with a slow swing, hands planted on the parapet. All three heroes can sit (E / Sit button); the pelvis is lowered by the seat height so he rests on the roof from every angle.
  - Leaving the perch: Spider-Man dives (hold to swing), Iron Man takes off, Kamalan slides off.
  - No more air-walking: stepping off a roof snaps into a fall pose (Kamalan flails; the suited heroes go into a skydive) instead of slowly blending the walk cycle.
  - Regression: signature (perch on the lip 0.14 m, facing out), transform, physics, stability and vitest pass.
- **G11 Falling rescue and the arrival parachute: done.**
  - Kamalan off a height (`src/game/suitup/rescue.ts`): his arc is followed forward to where it comes down, so a jump to the next roof doesn't count. If he'd hit faster than 26 m/s (about an 11 m drop), time slows to 0.14 and a **SUIT UP!** prompt appears: 1 / Iron Man, 2 / Spider-Man (buttons on touch), or T for the full selector, which pauses.
  - Iron Man (`iron-catch`): the Mark 85 pieces streak in from the tower's side of the sky and lock on around him in the air, boots to helmet, with lock rings and diagnostics. He's still falling slowly the whole time, never reaching the ground. Then the thrusters fire and he flies out.
  - Spider-Man (`nano-catch`): he slaps the emblem mid-fall, the nanotech flows over him, then a web fires at once and he swings away. If nothing is in range, he makes a suited landing.
  - Shots: a low angle looking up past him towards the tower, a crash-zoom, an orbit as the suit closes, then a low angle on the escape. Time eases back to full speed afterwards.
  - Landing unsuited from a lethal height is game over: he's face-down on the street, "NO SUIT. NO SECOND CHANCE.", the screen fades, and the game exits after about 4 s.
  - A suited hero's change requested mid-air still waits for the ground (G6). Only Kamalan falling changes in the air.
  - The arrival: he drops out of the portal, pulls a parachute at 58 m, and the canopy inflates (nine black and gold cells, lines to the toggles in his hands). He sinks at 8.5 m/s under a slow orbit shot, cuts away at 6.5 m (the canopy drifts off, folding and fading), and the slow motion and three-point landing follow. The parachute is only used in the arrival.
  - Tests: `scripts/universe-rescue.mjs` (21 checks: danger and slow-mo, the prompt, the Iron Man catch never touching the ground and flying out with 6 groups locked, the nanotech catch ending in a swing, a 6 m drop with no prompt, ignoring the prompt leading to game over and the game exiting); `universe-landing` (the parachute beats and an 8.5 m/s sink).
  - Updated regression: `universe-transform` (Kamalan mid-air now catches in the air; a suited hero still queues) and `universe-physics` (Kamalan is dropped onto roofs from a survivable 5 m). Signature, swing, stunts, helipad, motion, debug, stability and vitest all pass.
- **G12 Your own Spotify, inside the game: code done; going live needs the app's client ID (see below).**
  - `src/lib/spotify/` and `src/game/hud/MusicPlayer.tsx`:
    - Visitors connect their own Spotify with Authorization Code + PKCE in the browser. No secret is used.
    - Spotify's sign-in page can't be framed, so it opens in a small popup that hands the code back to `/spotify-callback` and closes itself. The game page never navigates.
    - Tokens refresh silently, and a reload restores the sign-in without a popup.
  - In the panel: the account name, log out, search (songs and playlists), the visitor's playlists, play a song (the rest of the results queue after it) or a whole playlist, add to queue, and now playing with art, a seekable progress bar, previous / play-pause / next, shuffle, repeat (off / all / one) and volume. With the panel closed, a mini player keeps previous / play-pause / next.
  - Playback is Spotify's Web Playback SDK. It runs as a device called "Kamalan's Universe" in this tab, and the music keeps playing through cinematics.
  - Spotify's own limits, shown honestly in the UI:
    - Playback inside another app needs **Premium**. Free accounts get a notice, search still works, and preview mode (the old embed) is offered.
    - While the app is in Spotify's development mode, only users added under User Management can sign in. Spotify returns an error for others, and the panel explains it.
  - Without `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` the player stays in preview mode: the embed and server search, as before. The embed's own buttons (such as "Get Spotify") are Spotify's and can open spotify.com.
  - To switch it on:
    - Create an app at developer.spotify.com, tick Web API and Web Playback SDK, and add the redirect URIs `https://kamalan-cs.vercel.app/spotify-callback` and `http://127.0.0.1:3200/spotify-callback`.
    - Set `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` in Vercel and `.env.local`, add your account (and any testers) under User Management, then redeploy.
  - Test: `scripts/universe-spotify.mjs`, 20 checks against **mocked** Spotify endpoints and a stand-in SDK (popup sign-in, PKCE exchange, device, playlists, search, play, pause/next/previous, seek, shuffle, repeat, queue, token on every call, mini player, reload restore, log out, free account). **Not yet tried against a real Spotify account**: no client ID or account was available here.
- **G13 Trailers: done (promo only, not on the site).**
  - Three one-minute cuts in `docs/trailers/` (Iron Man, Spider-Man, Kamalan), 1920×1080, 30 fps, H.264 + AAC, about 30–38 MB each. `.vercelignore` keeps them, and the recorder, out of deployments.
  - Each cut has the same structure:
    - A title-card cold open ("ONE CITY." / "ONE MAN." / the hero's line).
    - The portal drop and the parachute arrival.
    - Character selection and the suit-up.
    - The hero's own action montage.
    - The poster moment, then an end card.
  - The poster moment:
    - Iron Man holds his hover in front of the screen, and a crane over his shoulder reveals it from his angle. He answers it with the flat palm, then orbits round to finish with the screen behind him.
    - Spider-Man zips down upside down beside "I LIKE THIS.", waves, flips and makes a three-point landing. He then clings to the tower under the screen and answers it.
    - Kamalan strolls up, hands in pockets, and the screen fills the frame.
  - Swagger shots:
    - Iron Man: wave and hands-on-hips.
    - Spider-Man: the upside-down "hi", a front flip and the three-point landing.
    - Kamalan: gestures and the bike.
    - Kamalan's cut ends on the cliffhanger: the SUIT UP prompt, then the Mark 85 catching him in the air.
  - Pipeline (`scripts/trailer/`):
    - `record.mjs` drives Chrome at 1080p on a virtual clock (rAF, `performance.now` and `Date.now` are stepped), so every frame renders fully and every take is the same.
    - `shots.js` holds the shot list, the letterbox and title overlay, and the cameras.
    - `encode.py` repairs capture dropouts and merges cues from partial re-records.
    - `score.py` synthesises the score from the recorded cue points: drone, riser, kuthu-style drums, brass stabs and booms on the hits, and a harmonic-minor lead on the poster beats. No samples.
  - Game side: `src/game/film.ts` is a film-mode hook that is inert unless a script sets it. It lets a shot own the camera and clock, set a pose, draw a web line, or place the hero kinematically. Place labels hide while a shot owns the camera. No gameplay change: signature, physics, rescue, landing, stunts and vitest all pass.
- **G14 Music: mass & swag playlist (default player): done.**
  - Spotify doesn't allow its website or login page inside another site: open.spotify.com's `frame-ancestors` only lists Spotify's own domains, and accounts.spotify.com sends `X-Frame-Options: deny`. Its embed plays only 30-second previews when the visitor isn't signed in.
  - So the default player (`src/game/hud/MassPlayer.tsx`) is a curated list (`massTracks.ts`): five each from Tamil, Telugu and Kannada cinema, songs plus BGMs (Rolex Theme, Fear Theme). Every track is the label's own upload (Sony Music South, Sun TV, T-Series Telugu/Kannada, Aditya Music, Hombale Films), checked through YouTube oEmbed for channel, title and embedding. No official Kannada BGM upload was found, so Kannada is five songs.
  - Playback is YouTube's IFrame API on the privacy-enhanced host. It plays full length for every visitor with no sign-in. Our own controls: play/pause, previous/next, −10/+10 s, a seek bar, and shuffle. It moves on when a track ends and skips a track that's been taken down. Keys inside the player don't reach the game.
  - YouTube requires the player to be visible (at least 200 × 200) while it plays. With the list folded away the panel is the video plus the controls, and closing it pauses.
  - If `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` is ever set, "Use your Spotify instead" switches to the G12 Spotify player.
  - The Spotify-embed preview player and its server search route (`/api/spotify/search`, `SPOTIFY_CLIENT_SECRET`) are removed.
  - Test: `scripts/universe-music.mjs` (real YouTube, 15 checks).
- **G15 Your face on the human hero: done.**
  - `scripts/face/bake_face.py` bakes a front portrait onto the avatar's own head texture. It rasterises the head mesh's UVs to 3D positions and normals, then projects each texel into the photo through landmark-matched mapping (eyes, brows, hairline, nose, mouth, chin). Because the photo lands on the 3D head and isn't a decal, the face holds up from the front, three-quarter, side and above.
  - The tone is normalised: the photo's shading and features (brows, moustache, goatee, eyes) are kept as luminance ratios over a fair, warm skin tone. The blend fades out over an oval around the face and on surfaces turned away from the camera, so the sides and neck carry on in the same tone with no seam. The body's skin uses the same tone.
  - The source photo isn't in the repo, only the baked `public/models/kamalan-face.jpg`. Re-bake with `python scripts/face/bake_face.py <photo> [out]`.
  - In game (`src/game/rig/model.ts`, the `face` field on the human HeroDef), the head gets the baked map and the body the matching skin. The glasses keep their frames and their lenses are made nearly clear so the eyes read through. Only the texture changes; the head's 3D shape stays the avatar's.
  - Check: `scripts/face/preview.mjs <baseUrl> <outDir>` takes close-ups from six angles.
- **G16 Iron Man trailer director ("a cinematic journey to Stark Tower"): done.**
  - `src/game/trailer/starkTrailer.ts` is an in-game director for the 30–38 s cut, following the brief's eight scenes:
    1. Street level between the downtown towers, a speck circling above them that slips behind the buildings and back.
    2. The camera lifts off after him, catches up, matches his speed and swings round to his side.
    3. The run up the avenue: a front three-quarter shot, a low pass with a barrel roll, over the shoulder, and a wide.
    4. Low and level along the street towards the tower.
    5. The curve from level flight to vertical (slow motion at the turn), then tracking up the face, then a wide.
    6. The slow, upright landing on the helipad.
    7. The game's existing docking sequence: the director starts it and waits for it to finish. Its clock is only sped up between the key moments.
    8. The walk down to the armour bay, the camera backing away low in front of him: a glance, a two-finger salute and a smile, then in through the door. Hold.
  - How it's built:
    - The flight is one Catmull–Rom spline (`starkPath.ts`). Speed is set by distance along it, slow motion by the world clock's rate, yaw from the tangent. There are no teleports, and the path was checked to stay at least 3 m from every building box.
    - Shots cut on path marks, so every camera is placed from where he actually is.
    - It's deterministic: everything runs off the frame clock.
    - While it plays it preloads both models and the armour bay, ignores input, hides the interface, plays silent (the music player pauses on `ku:silence`), and restores the hero, position and camera when it ends or Escape is pressed.
    - Dev access: `?trailer=stark`, the debug panel button, or `__hero.trailer.play()`.
  - New in the game:
    - A sliding glass door in the armour bay's east wall, facing the helipad. It opens for whoever comes near.
    - A ramp from the pad, which stands 1.2 m above the deck, down to that door. Collision models it as four steps.
    - The human's two-finger salute (`saluteArm`): fingers to the brow, then a flick out.
    - The avatar's smile morph.
    - Film-hook additions: `seqRate`, `salute`, `smile`, `look`.
  - Recording: `scripts/trailer/record-stark.mjs`, then `encode.py --silent`. The output is `docs/trailers/stark-tower.mp4`, kept out of deploys like the others.
- **G17 Music back to Spotify's own player (user's choice): done.**
  - The YouTube "mass & swag" list (G14) is removed. YouTube requires its video to stay on screen, so it couldn't keep playing with the panel closed. The user preferred Spotify's player, which keeps playing in the background.
  - The default is `PreviewPlayer.tsx` again: Spotify's embed. It stays mounted off-screen when the panel closes, so the music carries on, with a play/pause chip by the Music button.
  - Pasting a Spotify song, album or playlist link plays it at once, no Enter needed. Song search works only if `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` are set on the server; otherwise the panel asks for a link.
  - Visitors signed in to Spotify in that browser hear full songs; everyone else hears Spotify's 30-second previews.
  - Test: `scripts/universe-music.mjs` (pick → closes → still playing 8 s later; pasted link plays).
- **G18 Spider-Man emotional trailer director: done.**
  - `src/game/trailer/spiderTrailer.ts` is an in-game director for a 59 s silent cut with no text, following the brief's eight scenes:
    1. Blue hour: a slow dolly in on him sitting on a ledge, his phone's glow on his face.
    2. A long-lens close-up that moves from profile to three-quarter. The phone goes off and is put away, then he slumps.
    3. He looks up, plants his hands, swings his legs back onto the roof, stands, looks back, then walks, jogs and runs.
    4. The rooftop run: rear tracking, a 2.4 s face close-up at 0.5×, a side profile, and a somersault from low on the roof.
    5. Feet at the lip, a wide side shot of the jump with slow motion at take-off, and a push in on his face mid-air. Then the landing roll, a vault over a rooftop air-con unit, and off the far roof.
    6. Four swings down a straight avenue, with webs to real walls on alternating sides. Velocity-matched frontal shots with Dutch angles, and slow motion at each release.
    7. The last release carries him up. His torso opens to the sky and his head goes back, at 0.3×.
    8. The lens above him, close on his face. His eyes leave it, he rolls away and falls into the lit avenue as the lens slows. Then black: no web, no landing.
  - Unmasked (`src/game/rig/unmask.ts`):
    - Kamalan's head (the baked face, hair, ears and glasses with clear lenses) is fitted rigidly to the suit's head bone. The suit's own head triangles are hidden.
    - The neck is blended between the head and spine bones on the CPU each frame, so deep nods bend inside the collar with no seam.
  - The face rig:
    - The avatar's head had only two morphs, mouthOpen and mouthSmile.
    - The rest are now built procedurally from the eye positions: inner brows up, brows down, heavy lids, blink and frown. Eye gaze rotates the eye meshes.
    - The director scripts a sad, tired expression with fixed, uneven blink times.
  - Mood poses (`moodPoses.ts`): sitting with the phone, slumping, swinging the legs back over, standing, a gait from walk to run, tuck, take-off, flight, landing, vault, swing, opening to the sky, falling away.
  - The route (`spiderRoute.ts`):
    - Two real roofs and the jump between them; the drop off the second roof into the avenue.
    - The swings are simulated at 240 Hz with the rope as a hard constraint, on anchors scored from the walls that face the avenue.
    - Gravity is 1.6 g while swinging so the arcs read at trailer speed; the final fall uses real gravity. Nothing passes through a building.
  - The look (`FilmLook.tsx`):
    - A blue-hour grade: deep blue-grey sky, a warm band low down, few stars, cool haze, cool key light.
    - Warm windows and amber street lights; a soft face fill.
    - Depth of field on his face, restrained bloom, a muted grade, grain and a vignette. All of it is put back afterwards.
    - In takes the web is thin and off-white.
  - Slow motion is the world clock's rate, eased between keyframes. Every camera is placed from his actual head (`body.head`).
  - New in the game: rooftop air-con units (`city/RoofUnits.tsx`, `roofUnitData.ts`), drawn and solid, on five roofs west of Times Square.
  - While it plays, input (including motion controls) is ignored, the interface is hidden and the music is paused. The game is restored when it ends or Escape is pressed.
  - Dev access: `?trailer=spider`, the debug panel button, or `__hero.spiderTrailer.play()`.
  - Recording: `scripts/trailer/record-spider.mjs` (with `--blur 2`), then `blend.py`, then `encode.py --silent`, giving `docs/trailers/spider-man-emotional.mp4`.
