import type { PerspectiveCamera, Vector3 } from "three";
import type { BodyTargets } from "./rig/posing";
import type { SpiderPoseName } from "./rig/spiderPoses";
import type { Expression } from "./rig/unmask";

/**
 * Film mode: a hook for recording trailers (scripts/trailer). Inert unless a script sets it.
 * While set, a shot can own the camera, the clock, the hero's pose and orientation, the web
 * line, and move the hero kinematically (physics paused) so a take is the same every time.
 */
export type FilmPose = {
  /** Exact limb targets from the shot (overrides the weights). */
  targets?: BodyTargets;
  /** Spider-style pose weights (also drives the human and Iron Man off the flight path). */
  weights?: Partial<Record<SpiderPoseName, number>>;
  /** Iron Man's own poses (wave / cheer / hips hands / crouch / flight). */
  iron?: Partial<Record<"flight" | "brake" | "talk" | "cheer" | "hipsHands" | "wave" | "crouch", number>>;
  /** Seconds into the "this" hand (flat palm, palm down: "I like this") on the right arm. */
  likeThis?: number;
  /** Hands in pockets (the human's swagger), 0..1. */
  pockets?: number;
  phase?: number;
  head?: { turn: number; nod: number; tilt: number };
  /** Whole-body orientation about the pelvis (radians) and how fast it follows. */
  pitch?: number;
  roll?: number;
  snap?: boolean;
  /** Pelvis lowered by this (m). */
  sink?: number;
  rate?: number;
};

export const film = {
  /** Physics paused: the shot places the hero itself each frame. */
  kinematic: false,
  timeScale: null as number | null,
  camera: null as ((camera: PerspectiveCamera, dt: number) => void) | null,
  pose: null as FilmPose | null,
  /** Draw the web line from his hand to here. */
  web: null as Vector3 | null,
  /** Speed of the suit cinematics' own clock (speed ramps in a take). */
  seqRate: 1,
  /** Seconds into the human's two-finger salute, layered over his walk (null: none). */
  salute: null as number | null,
  /** The human's smile, 0..1. */
  smile: 0,
  /** Head turn / nod / tilt layered over locomotion (a glance at the lens). */
  look: null as { turn: number; nod: number; tilt: number } | null,
  /** Spider-Man without the mask: Kamalan's own head on the suit (src/game/rig/unmask.ts). */
  unmask: false,
  /** His face while unmasked: brows, lids, blink, mouth, gaze. */
  face: null as Expression | null,
  /** The look of a take: a colour grade, depth of field, grain (null: the game's own). */
  grade: null as null | "blue-hour",
  /** Depth of field: where the lens focuses and how soft the rest goes. */
  dof: null as { focus: Vector3; bokeh: number } | null,
  /** The phone in Spider-Man's hands (glow 0..1: its screen light on his face). */
  phone: null as { glow: number; hold: "both" | "right" } | null,
};

export function resetFilm() {
  Object.assign(film, { kinematic: false, timeScale: null, camera: null, pose: null, web: null, seqRate: 1, salute: null, smile: 0, look: null, unmask: false, face: null, grade: null, dof: null, phone: null });
}
