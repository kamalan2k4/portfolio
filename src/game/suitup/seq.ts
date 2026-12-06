import { CatmullRomCurve3, type Object3D, type PerspectiveCamera, Vector3 } from "three";
import { chestTap } from "../human/scriptedPoses";
import type { BodyTargets } from "../rig/posing";
import { armourClank, hudBlip, nanoFlow, suitScore, titleChime } from "@/lib/music";
import { sfx } from "@/lib/sound";
import type { HeroId } from "../heroes";
import { rt, useGame } from "../state";
import { BAY_VIEW, DECK_Y, MARK } from "./bay";

/**
 * The suit-up and suit-off cinematics, as one timeline per kind:
 *  - iron-on:  drone flight to the Stark Tower armour bay, activation, separation, launch,
 *              the pieces fly to Kamalan and lock on in order (boots → helmet) under a 360° camera.
 *  - iron-off: the pieces detach helmet first and fly home to the bay.
 *  - nano-on:  a tap on the chest emblem; the nanotech suit flows out over the body.
 *  - nano-off: the suit flows back into the emblem.
 * Times are real seconds. Everything is skippable (Esc / Skip).
 */
export type SeqKind = "iron-on" | "iron-off" | "nano-on" | "nano-off";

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

const END: Record<SeqKind, number> = { "iron-on": IRON.end, "iron-off": IRON_OFF.end, "nano-on": NANO.end, "nano-off": NANO_OFF.end };
/** When the hero swaps: on completion for suit-ups, at once for suit-offs. */
const SWAP: Record<SeqKind, number> = { "iron-on": IRON.complete, "iron-off": 0, "nano-on": NANO.complete, "nano-off": 0 };
const SWAP_TO: Record<SeqKind, HeroId> = { "iron-on": "ironman", "iron-off": "human", "nano-on": "spiderman", "nano-off": "human" };

/** Beat start times; the HUD shows the beat's message (see SuitupHud). */
export const BEATS: Record<SeqKind, number[]> = {
  "iron-on": [0, IRON.idConfirmed, IRON.atBay + 0.4, IRON.separate, IRON.launch, IRON.cut + 0.6, IRON.complete],
  "iron-off": [0, 3.6],
  "nano-on": [0, NANO.spreadFrom, NANO.complete],
  "nano-off": [0, NANO_OFF.to],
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
  let k = 0;
  if (seq.kind === "nano-on") k = Math.min(1, Math.max(0, (t - 0.15) / 0.35)) * (1 - Math.min(1, Math.max(0, (t - NANO.spreadFrom - 0.5) / 0.6)));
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
  if (kind === "iron-off") sfx.gesture();
  return true;
}

/** Jumps to the end: the hero is in (or out of) the suit at once. */
export function skipSeq() {
  if (!seq.active) return;
  seq.t = END[seq.kind];
  seq.stop?.();
  seq.stop = null;
}

function finish() {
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
  const dt = Math.min(rawDt, 0.05);
  const before = seq.t;
  // Wait at the activation beat until the armour (or the suit) has loaded.
  const holdAt = seq.kind === "iron-on" ? IRON.separate - 0.2 : seq.kind === "nano-on" ? NANO.spreadFrom : 0;
  seq.t += dt;
  const ready = seq.kind.startsWith("iron") ? seq.ironReady : seq.nanoReady;
  if (!ready && before <= holdAt && seq.t > holdAt) seq.t = holdAt;
  const t = seq.t;
  rt.vel.set(0, 0, 0);
  seq.flash = Math.max(0, seq.flash - dt * 2.2);

  const beats = BEATS[seq.kind];
  let beat = 0;
  while (beat + 1 < beats.length && t >= beats[beat + 1]) beat++;
  if (beat !== seq.beat) {
    seq.beat = beat;
    useGame.getState().set({ seqBeat: beat });
    if (beat > 0) (seq.kind === "iron-on" ? hudBlip : titleChime)(beat % 2 === 1);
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
  if (seq.kind === "iron-off") {
    for (let g = 5; g >= 0; g--) if (before < IRON_OFF.releaseAt(g) && t >= IRON_OFF.releaseAt(g)) armourClank(0.6);
    if (before < 2.4 && t >= 2.4) sfx.whoosh(1.2);
  }
  if (seq.kind === "nano-on") {
    if (before < NANO.tap && t >= NANO.tap) sfx.gesture();
    if (before < NANO.spreadFrom && t >= NANO.spreadFrom) nanoFlow(NANO.spreadTo - NANO.spreadFrom + 0.2);
  }

  if (!seq.swapped && t >= SWAP[seq.kind]) {
    seq.swapped = true;
    useGame.getState().setHero(SWAP_TO[seq.kind]);
    if (seq.kind === "iron-on" || seq.kind === "nano-on") {
      seq.flash = seq.kind === "iron-on" ? 1 : 0.55;
      seq.locked = 6;
    }
  }
  if (t >= END[seq.kind]) finish();
  return true;
}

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
