import { CatmullRomCurve3, type Object3D, type PerspectiveCamera, Vector3 } from "three";
import { chestTap, suitWalk } from "../human/scriptedPoses";
import type { BodyTargets } from "../rig/posing";
import { armourClank, hudBlip, nanoFlow, suitScore, titleChime } from "@/lib/music";
import { sfx } from "@/lib/sound";
import type { HeroId } from "../heroes";
import { rt, useGame } from "../state";
import { BAY_VIEW, DECK_Y, MARK } from "./bay";
import { DOCK, dockRate, PAD, RING, strideAt, UNITS, walkAt, WALK } from "./dock";
import { surfaceBelow } from "../city/layout";
import { rescue } from "./rescue";
import { film } from "../film";

/**
 * The suit-up and suit-off cinematics, as one timeline per kind:
 *  - iron-on:  drone flight to the Stark Tower armour bay, activation, separation, launch,
 *              the pieces fly to Kamalan and lock on in order (boots → helmet) under a 360° camera.
 *  - iron-off: the pieces detach helmet first and fly home to the bay.
 *  - nano-on:  a tap on the chest emblem; the nanotech suit flows out over the body.
 *  - nano-off: the suit flows back into the emblem.
 *  - iron-dock: on the Stark Tower helipad, a gantry rises and its arms take the armour off
 *              piece by piece as he walks through it; the pieces return to chamber 03.
 *  - iron-catch / nano-catch: Kamalan falling off a height. Time is slowed; the Mark 85 streaks
 *              in from the tower and locks on around him in the air, and he flies out; or the
 *              nanotech flows over him mid-fall and he webs away (see rescue.ts).
 * Times are real seconds. Everything is skippable (Esc / Skip).
 */
export type SeqKind = "iron-on" | "iron-off" | "nano-on" | "nano-off" | "iron-dock" | "iron-catch" | "nano-catch";

export const IRON = {
  idConfirmed: 1.8,
  /** Drone camera arrives at the bay. */
  atBay: 3.6,
  separate: 6.2,
  launch: 7.6,
  /** Cut back to Kamalan. */
  cut: 9.1,
  /** Group g (0 boots … 5 helmet) locks at lockAt(g). */
  lockAt: (g: number) => 10.2 + 0.85 * g,
  complete: 15.0,
  end: 18.4,
};
export const IRON_OFF = { releaseAt: (g: number) => 0.8 + 0.42 * (5 - g), end: 5.4 };
export const NANO = { tap: 0.5, spreadFrom: 1.1, spreadTo: 3.7, complete: 4.1, end: 6.4, radius: 1.45 };
export const NANO_OFF = { from: 0.4, to: 2.6, end: 3.6 };
/** The mid-air catches: shorter, everything happening while he falls in slow motion. */
export const IRON_CATCH = { lockAt: (g: number) => 1.05 + 0.3 * g, complete: 2.95, end: 4.1 };
export const NANO_CATCH = { tap: 0.15, spreadFrom: 0.45, spreadTo: 1.7, complete: 1.95, end: 2.55, radius: 1.45 };
/** The nanotech timings for the running kind. */
export const nanoTimes = () => (seq.kind === "nano-catch" ? NANO_CATCH : NANO);
export const isCatch = (k: SeqKind) => k === "iron-catch" || k === "nano-catch";

export const END: Record<SeqKind, number> = { "iron-on": IRON.end, "iron-off": IRON_OFF.end, "nano-on": NANO.end, "nano-off": NANO_OFF.end, "iron-dock": DOCK.end, "iron-catch": IRON_CATCH.end, "nano-catch": NANO_CATCH.end };
/** When the hero swaps: on completion for suit-ups, at once for suit-offs (the armour pieces
 *  then cover Kamalan, revealed band by band as they come away). */
const SWAP: Record<SeqKind, number> = { "iron-on": IRON.complete, "iron-off": 0, "nano-on": NANO.complete, "nano-off": 0, "iron-dock": 0, "iron-catch": IRON_CATCH.complete, "nano-catch": NANO_CATCH.complete };
const SWAP_TO: Record<SeqKind, HeroId> = { "iron-on": "ironman", "iron-off": "human", "nano-on": "spiderman", "nano-off": "human", "iron-dock": "human", "iron-catch": "ironman", "nano-catch": "spiderman" };

/** Beat start times; the HUD shows the beat's message (see SuitupHud). */
export const BEATS: Record<SeqKind, number[]> = {
  "iron-on": [0, IRON.idConfirmed, IRON.atBay + 0.4, IRON.separate, IRON.launch, IRON.cut + 0.6, IRON.complete],
  "iron-off": [0, 3.6],
  "nano-on": [0, NANO.spreadFrom, NANO.complete],
  "nano-off": [0, NANO_OFF.to],
  "iron-dock": [0, DOCK.riseFrom, UNITS[0].at - 0.2, 11.2, DOCK.stored + 0.3],
  "iron-catch": [0, IRON_CATCH.lockAt(0) - 0.15, IRON_CATCH.complete],
  "nano-catch": [0, NANO_CATCH.spreadFrom, NANO_CATCH.complete],
};

export const seq = {
  active: false,
  kind: "iron-on" as SeqKind,
  t: 0,
  /** Assets the cinematics need are loaded (the armour pieces, the suit model). */
  ironReady: false,
  nanoReady: false,
  swapped: false,
  beat: -1,
  locked: 0,
  /** White flash on completion, 0..1. */
  flash: 0,
  /** Drone path, built from the camera position on the first frame. */
  path: null as CatmullRomCurve3 | null,
  stop: null as (() => void) | null,
  /** Docking: where he landed (the walk starts from here) and units released so far. */
  dockStart: new Vector3(),
  released: 0,
  dockPhase: 0,
  /** The catch: his velocity when it started (drift, and the direction he flies or webs off). */
  catchVel: new Vector3(),
};

export const seqActive = () => seq.active;

/** A fresh game: nothing half-played carries over from a previous visit or remount. */
export function resetSeq() {
  seq.stop?.();
  Object.assign(seq, { active: false, t: 0, swapped: false, beat: -1, locked: 0, flash: 0, path: null, stop: null });
}

/** The live avatar's scene (the nanotech suit masks it while flowing over it). */
export const avatar = { scene: null as Object3D | null };

/** The pose for everyone in the cinematic: the suit stance (and the emblem tap for the nanotech). */
export function seqTargets(clock: number): BodyTargets {
  const t = seq.t;
  if (seq.kind === "iron-dock") return dockPose(clock);
  let k = 0;
  if (seq.kind === "nano-on") k = Math.min(1, Math.max(0, (t - 0.15) / 0.35)) * (1 - Math.min(1, Math.max(0, (t - NANO.spreadFrom - 0.5) / 0.6)));
  // Mid-fall: the hand slaps the emblem at once.
  if (seq.kind === "nano-catch") k = Math.min(1, t / 0.15) * (1 - Math.min(1, Math.max(0, (t - NANO_CATCH.spreadFrom - 0.4) / 0.5)));
  if (seq.kind === "nano-off") k = Math.min(1, t / 0.3) * (1 - Math.min(1, Math.max(0, (t - 0.9) / 0.6)));
  return chestTap(clock, k);
}

/** Starts a cinematic. Returns false when it can't run here (then the caller quick-changes). */
export function startSeq(kind: SeqKind): boolean {
  if (seq.active) return false;
  if (rt.mode !== "ground" || !rt.grounded) return false;
  rt.vel.set(0, 0, 0);
  Object.assign(seq, { active: true, kind, t: 0, swapped: false, beat: -1, locked: 0, flash: 0, path: null });
  useGame.getState().set({ seq: kind, seqBeat: 0, seqLocked: 0 });
  seq.stop?.();
  seq.stop = kind === "iron-on" ? suitScore(IRON.end - 0.6, IRON.complete) : kind === "nano-on" ? suitScore(NANO.end - 0.4, NANO.complete, false) : null;
  if (kind === "nano-off") nanoFlow(NANO_OFF.to - NANO_OFF.from + 0.3, false);
  if (kind === "iron-off") {
    sfx.gesture();
    useGame.getState().set({ armour: "returning" });
  }
  if (kind === "iron-dock") {
    seq.dockStart.copy(rt.pos);
    seq.released = 0;
    seq.stop = suitScore(DOCK.end - 1, DOCK.stored, true);
    useGame.getState().set({ armour: "returning" });
  }
  return true;
}

/** The walking suit stance both Kamalan and the armour's target rig use while docking. */
export function dockPose(clock: number): BodyTargets {
  return suitWalk(clock, seq.dockPhase, strideAt(seq.t, seq.dockStart));
}

/**
 * Starts a mid-air catch (Kamalan falling). Unlike the other cinematics it runs in the air: the
 * hero keeps falling, slowed, while the suit goes on.
 */
export function startCatch(id: "ironman" | "spiderman"): boolean {
  if (seq.active) return false;
  const kind: SeqKind = id === "ironman" ? "iron-catch" : "nano-catch";
  seq.catchVel.copy(rt.vel);
  Object.assign(seq, { active: true, kind, t: 0, swapped: false, beat: -1, locked: 0, flash: 0, path: null });
  useGame.getState().set({ seq: kind, seqBeat: 0, seqLocked: 0, fall: "none", suitUi: "none" });
  seq.stop?.();
  seq.stop = kind === "iron-catch" ? suitScore(IRON_CATCH.end - 0.3, IRON_CATCH.complete) : suitScore(NANO_CATCH.end, NANO_CATCH.complete, false);
  if (kind === "iron-catch") {
    sfx.whoosh(1.4);
    useGame.getState().set({ armour: "deployed" });
  } else sfx.gesture();
  return true;
}

/** The catch moves him: a slow-motion fall that never reaches the ground, then the escape. */
function stepCatch(t: number, dt: number) {
  const iron = seq.kind === "iron-catch";
  const complete = iron ? IRON_CATCH.complete : NANO_CATCH.complete;
  const floor = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
  const h = rt.pos.y - floor;
  if (t < complete || !iron) {
    // Falling, slowed right down; paced so he still has air under him when the suit is on.
    const room = Math.max(0, h - 2.4);
    const left = Math.max(0.25, (iron ? complete : NANO_CATCH.end) - t);
    const vy = -Math.min(5.5, room / left);
    rt.pos.y = Math.max(floor + 0.05, rt.pos.y + vy * dt);
    rt.pos.x += seq.catchVel.x * 0.08 * dt;
    rt.pos.z += seq.catchVel.z * 0.08 * dt;
  } else {
    // Thrusters: he pulls out of the fall and climbs away.
    const u = Math.min(1, (t - complete) / 0.8);
    const fx = -Math.sin(rt.yaw);
    const fz = -Math.cos(rt.yaw);
    rt.pos.x += fx * 10 * u * dt;
    rt.pos.z += fz * 10 * u * dt;
    rt.pos.y += (-2 + 12 * u) * dt;
  }
}

/** Jumps to the end: the hero is in (or out of) the suit at once. */
export function skipSeq() {
  if (!seq.active) return;
  seq.t = END[seq.kind];
  seq.stop?.();
  seq.stop = null;
}

function finish() {
  if (seq.kind === "iron-off" || seq.kind === "iron-dock") useGame.getState().set({ armour: "stored" });
  if (seq.kind === "iron-catch") {
    // Out of the catch flying, heading on the way he fell.
    rt.mode = "fly";
    rt.grounded = false;
    rt.vel.set(-Math.sin(rt.yaw) * 14, 9, -Math.cos(rt.yaw) * 14);
    rescue.easeBack = 1.1;
  }
  if (seq.kind === "nano-catch") {
    // Falling again, suited: a web on the next frame (or a hero landing if there's nothing to hit).
    rt.mode = "air";
    rt.grounded = false;
    rt.jumps = 1;
    rt.vel.set(seq.catchVel.x * 0.6 - Math.sin(rt.yaw) * 6, -7, seq.catchVel.z * 0.6 - Math.cos(rt.yaw) * 6);
    rescue.webNext = true;
    rescue.easeBack = 1.1;
  }
  seq.active = false;
  seq.path = null;
  // Hand the camera back behind Kamalan.
  rt.camYaw = rt.yaw;
  rt.camPitch = -0.12;
  useGame.getState().set({ seq: null, seqBeat: -1, seqLocked: 0 });
}

/** Advances the cinematic; returns true while it owns the hero and the camera. */
export function stepSeq(rawDt: number): boolean {
  if (!seq.active) return false;
  // The docking lingers (slower time) on its most mechanical moments.
  const dt = Math.min(rawDt, 0.05) * (seq.kind === "iron-dock" ? dockRate(seq.t) : 1) * film.seqRate;
  const before = seq.t;
  // Wait at the activation beat until the armour (or the suit) has loaded.
  const holdAt = seq.kind === "iron-on" ? IRON.separate - 0.2 : seq.kind === "nano-on" ? NANO.spreadFrom : seq.kind === "iron-catch" ? 0.3 : seq.kind === "nano-catch" ? NANO_CATCH.tap : 0;
  seq.t += dt;
  const ready = seq.kind.startsWith("iron") ? seq.ironReady : seq.nanoReady;
  if (!ready && before <= holdAt && seq.t > holdAt) seq.t = holdAt;
  const t = seq.t;
  rt.vel.set(0, 0, 0);
  if (isCatch(seq.kind)) stepCatch(t, dt);
  seq.flash = Math.max(0, seq.flash - dt * 2.2);

  const beats = BEATS[seq.kind];
  let beat = 0;
  while (beat + 1 < beats.length && t >= beats[beat + 1]) beat++;
  if (beat !== seq.beat) {
    seq.beat = beat;
    useGame.getState().set({ seqBeat: beat });
    if (beat > 0) (seq.kind === "iron-on" || seq.kind === "iron-catch" ? hudBlip : titleChime)(beat % 2 === 1);
  }

  if (seq.kind === "iron-on") {
    if (before < IRON.separate && t >= IRON.separate) sfx.door();
    if (before < IRON.launch && t >= IRON.launch) sfx.whoosh(1.4);
    for (let g = 0; g < 6; g++) {
      if (before < IRON.lockAt(g) && t >= IRON.lockAt(g) && t < IRON.complete) {
        seq.locked = g + 1;
        useGame.getState().set({ seqLocked: g + 1 });
        armourClank(g === 5 ? 1.3 : 1);
        if (g === 5) sfx.gesture();
      }
    }
  }
  if (seq.kind === "iron-catch") {
    for (let g = 0; g < 6; g++) {
      if (before < IRON_CATCH.lockAt(g) && t >= IRON_CATCH.lockAt(g) && t < IRON_CATCH.complete) {
        seq.locked = g + 1;
        useGame.getState().set({ seqLocked: g + 1 });
        armourClank(g === 5 ? 1.3 : 1);
      }
    }
    if (before < IRON_CATCH.complete && t >= IRON_CATCH.complete) sfx.whoosh(1.6);
  }
  if (seq.kind === "nano-catch") {
    if (before < NANO_CATCH.spreadFrom && t >= NANO_CATCH.spreadFrom) nanoFlow(NANO_CATCH.spreadTo - NANO_CATCH.spreadFrom + 0.2);
  }
  if (seq.kind === "iron-off") {
    for (let g = 5; g >= 0; g--) if (before < IRON_OFF.releaseAt(g) && t >= IRON_OFF.releaseAt(g)) armourClank(0.6);
    if (before < 2.4 && t >= 2.4) sfx.whoosh(1.2);
  }
  if (seq.kind === "iron-dock") stepDock(before, t, dt);
  if (seq.kind === "nano-on") {
    if (before < NANO.tap && t >= NANO.tap) sfx.gesture();
    if (before < NANO.spreadFrom && t >= NANO.spreadFrom) nanoFlow(NANO.spreadTo - NANO.spreadFrom + 0.2);
  }

  if (!seq.swapped && t >= SWAP[seq.kind]) {
    seq.swapped = true;
    useGame.getState().setHero(SWAP_TO[seq.kind]);
    if (seq.kind === "iron-on" || seq.kind === "nano-on" || isCatch(seq.kind)) {
      seq.flash = seq.kind === "iron-on" || seq.kind === "iron-catch" ? 1 : 0.55;
      seq.locked = 6;
    }
    if (seq.kind === "iron-on" || seq.kind === "iron-catch") useGame.getState().set({ armour: "deployed" });
  }
  if (t >= END[seq.kind]) finish();
  return true;
}

/** Docking: the walk through the gantry, the lock releases and the storage cues. */
function stepDock(before: number, t: number, dt: number) {
  const prev = dockPos.copy(rt.pos);
  walkAt(t, seq.dockStart, rt.pos);
  // Face the way he's walking (west, along the path), turning smoothly.
  const dx = rt.pos.x - prev.x;
  const dz = rt.pos.z - prev.z;
  const goal = dx * dx + dz * dz > 1e-8 ? Math.atan2(-dx, -dz) : Math.atan2(-(WALK.to.x - WALK.from.x), -(WALK.to.z - WALK.from.z));
  rt.yaw += Math.atan2(Math.sin(goal - rt.yaw), Math.cos(goal - rt.yaw)) * Math.min(1, dt * 5);
  seq.dockPhase += Math.hypot(dx, dz) / 1.25;
  const cross = (at: number) => before < at && t >= at;
  if (cross(DOCK.recognised)) hudBlip(true);
  if (cross(DOCK.riseFrom)) sfx.door();
  if (cross(DOCK.riseTo)) armourClank(0.5);
  UNITS.forEach((u, i) => {
    if (cross(u.at)) {
      seq.released = i + 1;
      useGame.getState().set({ seqLocked: i + 1 });
      armourClank(u.group === 5 || u.group === 3 ? 1.2 : 0.8);
    }
  });
  if (cross(DOCK.tubeUp)) sfx.door();
  if (cross(DOCK.stored)) {
    armourClank(1);
    titleChime();
    // The registry: the Mark 85 is back in chamber 03, ready to deploy again.
    useGame.getState().set({ armour: "stored" });
  }
}
const dockPos = new Vector3();

// ---------------------------------------------------------------- camera

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const pos = new Vector3();
const look = new Vector3();
const markCentre = new Vector3(MARK.x, DECK_Y + 1.2, MARK.z);
const bayView = new Vector3(BAY_VIEW.x, BAY_VIEW.y, BAY_VIEW.z);

function buildPath(from: Vector3) {
  const hero = rt.pos;
  const high = Math.max(hero.y, DECK_Y) + 36;
  const pts = [from.clone(), new Vector3(hero.x, hero.y + 14, hero.z).lerp(from, 0.4), new Vector3((hero.x + bayView.x) / 2, high + 20, (hero.z + bayView.z) / 2), new Vector3(bayView.x + 6, DECK_Y + 16, bayView.z + 34), bayView.clone()];
  // Short hops (Kamalan is near the tower) don't need the big arc.
  if (hero.distanceTo(bayView) < 60) pts.splice(2, 1);
  return new CatmullRomCurve3(pts, false, "centripetal");
}

let dockFov = 46;
const padCentre = new Vector3(PAD.x, PAD.y + 1, PAD.z);
const ringCentre = new Vector3(RING.x, RING.y, RING.z);

/**
 * Docking shots (Scene 04), all from the pad's own geometry and the live hero:
 *  wide establishing → side on the gantry as he approaches → close on the helmet locks (slow)
 *  → side on the extraction arms → close on the chest coming away (slow) → a controlled orbit
 *  → close on Kamalan's face → wide final: him standing free, the armour flying into the bay.
 * Returns the follow rate (0 = cut).
 */
function dockCamera(t: number, hero: Vector3, fx: number, fz: number): number {
  const rx = -fz; // his right (x)
  const rz = fx;
  if (t < DOCK.walkFrom) {
    // Wide establishing shot of the helipad from the south-east, easing in.
    const u = ease(t / DOCK.walkFrom);
    pos.set(PAD.x + 11 - u * 2.5, PAD.y + 8 - u * 3, PAD.z + 13 - u * 3);
    look.copy(padCentre).lerp(ringCentre, u * 0.5);
    dockFov = 50;
    return t < 0.05 ? 0 : 2.5;
  }
  if (t < 5.0) {
    // Side on the gantry, him walking into frame.
    pos.set(RING.x + 1.2, PAD.y + 1.7, RING.z + 5.6);
    look.set((hero.x + RING.x) / 2, PAD.y + 1.3, RING.z);
    dockFov = 46;
    return 3;
  }
  if (t < 6.0) {
    // Close on the helmet's locks releasing.
    pos.set(hero.x + fx * 1.3 + rx * 0.9, hero.y + 1.85, hero.z + fz * 1.3 + rz * 0.9);
    look.set(hero.x, hero.y + 1.72, hero.z);
    dockFov = 38;
    return 4;
  }
  if (t < 7.1) {
    // Side angle on the extraction arms, from the north.
    pos.set(RING.x + 2.2, PAD.y + 1.6, RING.z - 4.8);
    look.set(hero.x, hero.y + 1.3, hero.z);
    dockFov = 46;
    return 3;
  }
  if (t < 8.0) {
    // Close, front three-quarter: the chest and back coming away.
    pos.set(hero.x + fx * 1.9 - rx * 1.1, hero.y + 1.25, hero.z + fz * 1.9 - rz * 1.1);
    look.set(hero.x, hero.y + 1.2, hero.z);
    dockFov = 40;
    return 4;
  }
  if (t < 10.5) {
    // A controlled orbit round him as the waist, legs and boots come off.
    const u = ease((t - 8) / 2.5);
    const a0 = Math.atan2(fx, fz);
    const a = a0 + 0.9 - u * 2.2;
    pos.set(hero.x + Math.sin(a) * 3.4, hero.y + 1.25 - u * 0.4, hero.z + Math.cos(a) * 3.4);
    look.set(hero.x, hero.y + 1.0 - u * 0.3, hero.z);
    dockFov = 46;
    return 3;
  }
  if (t < 12.0) {
    // Close on Kamalan, revealed.
    pos.set(hero.x + fx * 1.25 + rx * 0.25, hero.y + 1.68, hero.z + fz * 1.25 + rz * 0.25);
    look.set(hero.x, hero.y + 1.6, hero.z);
    dockFov = 36;
    return 3;
  }
  // Final: him standing free on the pad, the armour flying into the bay behind.
  const u = ease((t - 12) / 2.5);
  pos.set(hero.x + 3.4 + u * 1.2, hero.y + 2.0 + u * 0.8, hero.z + 6.4 + u * 1.5);
  look.set(hero.x - 2.2 - u * 3.2, hero.y + 1.2, hero.z + 0.3);
  dockFov = 48;
  return 2;
}

let catchFov = 50;

/**
 * The catches, filmed like a hero's rescue: a wide low angle as he falls with the pieces (or the
 * nanites) on the way, a crash-zoom in, an orbit round him as the suit closes, then a low
 * angle looking up as he escapes.
 */
function catchCamera(t: number, hero: Vector3, yaw: number, iron: boolean): number {
  const complete = iron ? IRON_CATCH.complete : NANO_CATCH.complete;
  const toTower = Math.atan2(MARK.x - hero.x, MARK.z - hero.z);
  if (iron && t < 1.0) {
    // Out in front of him (away from the wall he fell from) and below, looking up past him
    // towards the tower the armour comes from.
    const a = yaw + Math.PI + 0.45;
    const u = ease(t / 1.0);
    pos.set(hero.x + Math.sin(a) * (9 - u * 3), hero.y - 2.5 + u * 1.2, hero.z + Math.cos(a) * (9 - u * 3));
    look.set(hero.x + Math.sin(toTower) * 6 * (1 - u), hero.y + 1.6 + 4 * (1 - u), hero.z + Math.cos(toTower) * 6 * (1 - u));
    catchFov = 62 - u * 18;
    return t < 0.05 ? 0 : 5;
  }
  if (t < complete) {
    // Round him as it closes, rising from the boots to the head.
    const from = iron ? 1.0 : 0;
    const u = clamp01((t - from) / (complete - from));
    const a = yaw + (iron ? 0.4 : -0.7) + Math.PI * (iron ? 1.6 : 1.1) * ease(u);
    const r = (iron ? 3.6 : 2.2) - u * 0.6;
    pos.set(hero.x - Math.sin(a) * r, hero.y + 0.5 + u * 1.1, hero.z - Math.cos(a) * r);
    look.set(hero.x, hero.y + 0.6 + u * 0.8, hero.z);
    catchFov = iron ? 48 : 44;
    return t < from + 0.05 ? 0 : 6;
  }
  // The escape, from low and in front.
  const v = clamp01((t - complete) / 1.0);
  pos.set(hero.x - Math.sin(yaw) * 5 + Math.cos(yaw) * 1.5, hero.y - 1.2 - v * 1.5, hero.z - Math.cos(yaw) * 5 - Math.sin(yaw) * 1.5);
  look.set(hero.x, hero.y + 1.1, hero.z);
  catchFov = 50 + v * 8;
  return 3;
}

/** Keeps a catch shot off the street (he can be low by then). */
function clampCatch() {
  pos.y = Math.max(pos.y, surfaceBelow(pos.x, pos.z, pos.y + 1.5) + 0.6);
}

/** Points the camera for the running cinematic. Returns the field of view. */
export function seqCamera(camera: PerspectiveCamera, dt: number): void {
  const t = seq.t;
  const yaw = rt.yaw;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const hero = rt.pos;
  let fov = 46;
  let rate = 0; // 0 = place exactly
  if (seq.kind === "iron-on" && t < IRON.cut) {
    if (!seq.path) seq.path = buildPath(camera.position);
    if (t < IRON.atBay) {
      const u = ease(t / IRON.atBay);
      seq.path.getPointAt(u, pos);
      // Look from the hero to the bay as the flight turns.
      look.set(hero.x, hero.y + 1.2, hero.z).lerp(markCentre, ease(clamp01((t - 0.4) / 2.4)));
      fov = 55 - u * 9;
    } else if (t < IRON.launch) {
      // A slow push in on the chamber.
      const u = clamp01((t - IRON.atBay) / (IRON.launch - IRON.atBay));
      pos.set(bayView.x - u * 1.6, bayView.y - u * 0.5, bayView.z - u * 1.2);
      look.copy(markCentre);
      fov = 46 - u * 6;
    } else {
      // Tilt up to watch the components launch out of the roof.
      const u = ease((t - IRON.launch) / (IRON.cut - IRON.launch));
      pos.set(bayView.x - 1.6, bayView.y - 0.5 - u * 0.4, bayView.z - 1.2 + u * 1.5);
      look.set(markCentre.x, markCentre.y + u * 22, markCentre.z - u * 4);
      fov = 40 + u * 18;
    }
  } else if (seq.kind === "iron-on") {
    // Back at Kamalan: a 360° orbit that rises with the assembly, boots to helmet.
    const u = clamp01((t - IRON.cut) / (IRON.complete - IRON.cut));
    if (t < IRON.complete) {
      const a = yaw + Math.PI * 0.15 + Math.PI * 2 * ease(u);
      const r = 3.7 - u * 0.7;
      const h = 0.35 + u * 1.45;
      pos.set(hero.x + Math.sin(a) * r * -1, hero.y + h + (t < IRON.cut + 1 ? (IRON.cut + 1 - t) * 1.5 : 0), hero.z + Math.cos(a) * r * -1);
      look.set(hero.x, hero.y + 0.3 + u * 1.3 + (t < IRON.cut + 1.2 ? (IRON.cut + 1.2 - t) * 4 : 0), hero.z);
      fov = 50;
      rate = 6;
    } else {
      // The reveal: low and in front, looking up at the suit.
      const v = clamp01((t - IRON.complete) / 3);
      pos.set(hero.x + fx * (3.2 - v * 0.6) + fz * 0.6, hero.y + 0.7, hero.z + fz * (3.2 - v * 0.6) - fx * 0.6);
      look.set(hero.x, hero.y + 1.25, hero.z);
      fov = 44;
      rate = 4;
    }
  } else if (seq.kind === "iron-catch") {
    rate = catchCamera(t, hero, yaw, true);
    clampCatch();
    fov = catchFov;
  } else if (seq.kind === "nano-catch") {
    rate = catchCamera(t, hero, yaw, false);
    clampCatch();
    fov = catchFov;
  } else if (seq.kind === "iron-dock") {
    rate = dockCamera(t, hero, fx, fz);
    fov = dockFov;
  } else if (seq.kind === "iron-off") {
    const u = clamp01(t / IRON_OFF.end);
    const a = yaw + 0.6 - u * 1.2;
    pos.set(hero.x - Math.sin(a) * 4.2, hero.y + 1.2 + u * 0.6, hero.z - Math.cos(a) * 4.2);
    look.set(hero.x, hero.y + 1.3 + ease(clamp01((t - 1.2) / 2.5)) * 3, hero.z);
    fov = 50;
    rate = 4;
  } else {
    // Nanotech: close and in front, a slow half-orbit, then pull back to show the suit.
    const on = seq.kind === "nano-on";
    const u = clamp01(t / (on ? NANO.end : NANO_OFF.end));
    const a = yaw + (on ? -0.9 + u * 1.5 : 0.5 - u * 0.9);
    const r = on ? (t < NANO.spreadFrom ? 1.6 : 1.6 + ease(clamp01((t - NANO.spreadFrom) / 3)) * 1.6) : 2.6;
    const chest = on && t < NANO.spreadFrom + 0.6 ? 1.35 : 1.1;
    pos.set(hero.x - Math.sin(a) * r, hero.y + chest + 0.1, hero.z - Math.cos(a) * r);
    look.set(hero.x, hero.y + chest, hero.z);
    fov = 44;
    rate = 3;
  }
  if (rate === 0) camera.position.copy(pos);
  else camera.position.lerp(pos, 1 - Math.exp(-dt * rate));
  camera.lookAt(look);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
}
