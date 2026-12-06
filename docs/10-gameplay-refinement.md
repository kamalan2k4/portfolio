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
- Music player: type-to-search (needs `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`), plays, closes, keeps playing. Done.
