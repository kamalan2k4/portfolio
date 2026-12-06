import { Vector3 } from "three";
import { create } from "zustand";
import type { DistrictId } from "@/content/types";
import type { HeroId } from "./heroes";

/** "fall" = the dimensional travel cinematic (its own canvas); "landing" = the arrival over the city. */
export type Phase = "select" | "intro" | "fall" | "landing" | "play";
export type Mode = "ground" | "air" | "swing" | "zip" | "wall" | "wallrun" | "perch" | "fly" | "drive";

type GameState = {
  hero: HeroId;
  phase: Phase;
  slowmo: boolean;
  /** A cinematic slow-motion orbit is playing (letterbox bars). */
  cinematic: boolean;
  locked: boolean;
  /** UI-visible mirrors of runtime state; updated only when they change. */
  mode: Mode;
  nearby: DistrictId | null;
  nearCar: boolean;
  /** Spider-Man is at a high roof edge he can perch on (E / PERCH). */
  canPerch: boolean;
  /** Kind of the vehicle nearby (or being driven), for prompts. */
  vehicle: "car" | "bike" | null;
  /** Arrival banner: 0 hidden, 1 "WELCOME TO MY WORLD", 2 with "Explore it your way". */
  welcome: 0 | 1 | 2;
  /** Identity UI: the first "who will you be" choice, or the holographic suit selector (T). */
  suitUi: "none" | "choice" | "selector";
  /** The suit highlighted in the selector (projected as a hologram). */
  suitFocus: HeroId;
  /** A suit-up / suit-off cinematic is playing, its beat (message) and armour groups locked. */
  seq: "iron-on" | "iron-off" | "nano-on" | "nano-off" | "iron-dock" | "iron-catch" | "nano-catch" | null;
  /** Kamalan's fall off a height: "danger" = time slows and the suit-up prompt shows;
   *  "down" = he hit the ground unsuited (game over, then the game exits). */
  fall: "none" | "danger" | "down";
  /** Armour registry: where the Mark 85 is (stored in chamber 03, worn, or on its way back). */
  armour: "stored" | "deployed" | "returning";
  /** Helipad docking countdown (s left; 0 = none) — jump to cancel and keep flying. */
  dockIn: number;
  /** A suit change waiting for a safe place to stand. */
  suitPending: HeroId | null;
  seqBeat: number;
  seqLocked: number;
  setHero: (h: HeroId) => void;
  setPhase: (p: Phase) => void;
  toggleSlowmo: () => void;
  set: (s: Partial<GameState>) => void;
};

export const useGame = create<GameState>()((set) => ({
  hero: "spiderman",
  phase: "select",
  slowmo: false,
  cinematic: false,
  locked: false,
  mode: "ground",
  nearby: null,
  nearCar: false,
  canPerch: false,
  vehicle: null,
  welcome: 0,
  suitUi: "none",
  suitFocus: "ironman",
  seq: null,
  fall: "none",
  armour: "stored",
  dockIn: 0,
  suitPending: null,
  seqBeat: -1,
  seqLocked: 0,
  setHero: (hero) => set({ hero }),
  setPhase: (phase) => set({ phase }),
  toggleSlowmo: () => set((s) => ({ slowmo: !s.slowmo })),
  set: (s) => set(s),
}));

/** Per-frame hero and camera state. Mutable on purpose: it changes every frame. */
export const rt = {
  pos: new Vector3(0, 0, 10),
  vel: new Vector3(),
  /** Facing (radians about +Y; 0 faces -Z, i.e. north into the city). */
  yaw: 0,
  mode: "ground" as Mode,
  grounded: true,
  anchor: new Vector3(),
  ropeLength: 0,
  zipTarget: new Vector3(),
  wallNormal: new Vector3(),
  /** Air stunt: kind and progress (0..1), applied as a whole-body rotation. */
  stunt: { kind: 0, t: 1, dur: 0.7 },
  jumps: 0,
  landing: 0,
  /** Seconds since the last attack, for poses and effects. */
  attackT: 9,
  attackKind: 0,
  aim: new Vector3(0, 0, -1),
  aimPoint: new Vector3(),
  camYaw: 0,
  camPitch: -0.12,
  lookIdle: 0,
  shake: 0,
  timeScale: 1,
  /** Cinematic: progress 0..1 (real time), the orbit's start angle, and the cooldown before the next. */
  cine: { t: 1, dur: 2.2, yaw0: 0, cool: 0 },
  /** Car being driven, when mode is "drive". */
  car: -1,
  speed: 0,
  clock: 0,
  /** Spider-Man's web: the hand that fired it, a retry cooldown, a "no anchor" flash (s), the
   *  shot's travel (0 → 1 as the line reaches the anchor), and whether the reticle is on a building. */
  webHand: "right" as "left" | "right",
  webCool: 0,
  webFail: 0,
  webShot: 1,
  aimHit: false,
  /** Energy per kg (v²/2 + g·y) at the last web release, for the regression checks. */
  releaseE: 0,
  /** Seconds of physics since the current web attached (advanced per fixed step). */
  webT: 0,
  /** Perch: the outward edge direction and seconds perched. Wall run: seconds on the wall. */
  perchOut: new Vector3(0, 0, -1),
  perchT: 0,
  wallRunT: 0,
  /** Swings linked without touching down, and when the last web was let go (rt.clock). */
  chain: 0,
  releasedAt: -9,
};

export function resetRuntime(x = 0, z = 10) {
  rt.pos.set(x, 0, z);
  rt.vel.set(0, 0, 0);
  rt.yaw = 0;
  rt.mode = "ground";
  rt.grounded = true;
  rt.stunt.t = 1;
  rt.jumps = 0;
  rt.landing = 0;
  rt.attackT = 9;
  rt.camYaw = 0;
  rt.camPitch = -0.12;
  rt.shake = 0;
  rt.car = -1;
  rt.cine.t = 1;
  rt.cine.cool = 0;
  rt.timeScale = 1;
  rt.ropeLength = 0;
  rt.webCool = 0;
  rt.webFail = 0;
  rt.webShot = 1;
  rt.lookIdle = 0;
  rt.perchT = 0;
  rt.wallRunT = 0;
  rt.chain = 0;
  rt.releasedAt = -9;
}

/** A ground roll after a fast, hard landing (stunt kind 0 played on the ground). */
export const isGroundRoll = () => rt.mode === "ground" && rt.stunt.t < 1 && rt.stunt.kind === 0;
