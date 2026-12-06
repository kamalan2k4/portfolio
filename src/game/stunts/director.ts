import { type PerspectiveCamera, Vector3 } from "three";
import { raycastBuildings, surfaceBelow } from "../city/layout";
import { slowmoAudio } from "../audio";
import { sfx } from "@/lib/sound";
import { rt, useGame } from "../state";

/**
 * Stunt director: the one owner of gameplay cinematics. Moments in play (a fast web release, an
 * Iron Man boost, a heroic landing...) *request* a shot. The director checks eligibility
 * (motion settings, phase, no suit cinematic, priority, cooldowns, chance, camera clearance),
 * then owns the camera and the time scale for the shot's length and hands both back.
 *
 * Time scaling goes through `rt.timeScale`, which the fixed-step physics and the avatar's
 * animation both use, so slow motion slows the simulation, not just the poses. Shots run on
 * real time. Momentum is never changed by a shot: it only frames what the physics does.
 */

export type ShotId = "orbit" | "swing-release" | "iron-boost" | "iron-turn" | "iron-land" | "iron-takeoff";

type ShotDef = {
  /** Real seconds. */
  dur: number;
  /** Higher pre-empts lower. */
  priority: number;
  /** Seconds before this shot may play again. */
  cool: number;
  /** Chance an eligible automatic request plays (manual ones always do). */
  chance: number;
  /** Camera framings to rotate through. */
  variants: number;
};

const SHOTS: Record<ShotId, ShotDef> = {
  orbit: { dur: 2.2, priority: 3, cool: 2.6, chance: 1, variants: 1 },
  "swing-release": { dur: 3.4, priority: 1, cool: 16, chance: 0.5, variants: 4 },
  "iron-boost": { dur: 1.6, priority: 1, cool: 14, chance: 0.4, variants: 2 },
  "iron-turn": { dur: 1.4, priority: 1, cool: 14, chance: 0.3, variants: 2 },
  "iron-land": { dur: 2.6, priority: 2, cool: 10, chance: 0.7, variants: 2 },
  "iron-takeoff": { dur: 1.8, priority: 1, cool: 16, chance: 0.6, variants: 2 },
};

/** Seconds between automatic shots of any kind, so they stay special. */
const GLOBAL_COOL = 9;

export const director = {
  active: null as ShotId | null,
  /** Real seconds into the active shot. */
  t: 0,
  variant: 0,
  last: {} as Partial<Record<ShotId, number>>,
  cool: {} as Partial<Record<ShotId, number>>,
  /** Off for reduced motion (the shots are skipped, gameplay is unchanged). */
  disabled: false,
  /** Dev and tests: ignore chance (still honours every other rule). */
  always: false,
  /** Automatic-shot chance multiplier (the player's stunt frequency; 0 turns them off). */
  frequency: 1,
  /** Shot state: the framing basis captured at the start (forward, right), the mid-air web
   *  shot's progress, the predicted landing point, and the boost glow. */
  fwd: new Vector3(0, 0, -1),
  right: new Vector3(1, 0, 0),
  turnSign: 1,
  webTried: false,
  webOk: false,
  tautAt: -1,
  landed: -1,
  ground: new Vector3(),
  thrust: 0,
  /** Count of shots started (diagnostics). */
  started: 0,
  /** The reason the last request was refused (diagnostics). */
  refused: "",
  /** Where the shot's camera is aiming from and at (diagnostics). */
  cam: new Vector3(),
  look: new Vector3(),
};

/** Hooks the controller provides: fire a web (returns false if no real anchor) and its state. */
export const stuntHooks = {
  shootWeb: (): boolean => false,
};

const v1 = new Vector3();
const v2 = new Vector3();
const camGoal = new Vector3();
const camBack = new Vector3();
const lookBack = new Vector3();
const lookGoal = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Whether any shot is playing (gameplay code reads this instead of poking the camera). */
export const shotActive = () => director.active !== null;

type Request = { manual?: boolean; force?: boolean };

/**
 * Asks for a shot. Returns true if it started. Rules, in order: motion setting, play phase,
 * nothing more important playing, cooldowns, chance, and a clear camera position.
 */
export function requestShot(id: ShotId, opts: Request = {}): boolean {
  const def = SHOTS[id];
  const g = useGame.getState();
  const refuse = (why: string) => {
    director.refused = `${id}: ${why}`;
    return false;
  };
  if (director.disabled) return refuse("reduced motion");
  if (g.phase !== "play" || g.seq || g.suitUi === "selector") return refuse("not in free play");
  if (director.active && SHOTS[director.active].priority >= def.priority && !opts.force) return refuse(`${director.active} is playing`);
  if (!opts.manual && rt.cine.cool > 0) return refuse("global cooldown");
  if ((director.cool[id] ?? 0) > 0 && !opts.force) return refuse("shot cooldown");
  if (!opts.manual && !director.always && director.frequency <= 0) return refuse("frequency off");
  if (!opts.manual && !director.always && Math.random() > def.chance * director.frequency) return refuse("chance");
  // Framing basis: the direction of travel (or facing, when slow).
  const hs = Math.hypot(rt.vel.x, rt.vel.z);
  if (hs > 2) director.fwd.set(rt.vel.x / hs, 0, rt.vel.z / hs);
  else director.fwd.set(-Math.sin(rt.yaw), 0, -Math.cos(rt.yaw));
  director.right.set(-director.fwd.z, 0, director.fwd.x);
  // Pick a framing different from last time that has room around the hero.
  let pick = -1;
  for (let k = 1; k <= def.variants; k++) {
    const v = ((director.last[id] ?? -1) + k) % def.variants;
    framing(id, v, 0.5, camGoal, lookGoal);
    if (clearance(camGoal) > 0.85) {
      pick = v;
      break;
    }
  }
  if (pick < 0) return refuse("no clear camera position");
  if (director.active) endShot(false);
  director.active = id;
  director.t = 0;
  director.variant = pick;
  director.last[id] = pick;
  director.cool[id] = def.cool;
  director.webTried = director.webOk = false;
  director.tautAt = -1;
  director.landed = -1;
  director.started++;
  director.refused = "";
  rt.cine.cool = opts.manual ? def.cool : GLOBAL_COOL;
  rt.cine.yaw0 = rt.camYaw;
  rt.cine.t = 0;
  rt.cine.dur = def.dur;
  g.set({ cinematic: true });
  slowmoAudio(true);
  return true;
}

/** Ends the active shot and restores gameplay (time scale returns via the controller). */
export function endShot(restoreAudio = true) {
  if (!director.active) return;
  director.active = null;
  director.thrust = 0;
  rt.cine.t = 1;
  useGame.getState().set({ cinematic: false });
  if (restoreAudio && !useGame.getState().slowmo) slowmoAudio(false);
}

/** Cancels on anything that invalidates the shot (phase change, suit cinematic, driving). */
export function cancelShot() {
  endShot();
}

/** Fraction of the camera path that is clear of buildings (1 = fully clear). */
function clearance(cam: Vector3) {
  v1.copy(rt.pos).addScaledVector(UP, 1);
  v2.subVectors(cam, v1);
  const len = v2.length();
  if (len < 1e-3) return 1;
  v2.divideScalar(len);
  const hit = raycastBuildings(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, len);
  return hit ? hit.dist / len : 1;
}

const ease = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/**
 * The time scale over a shot (real time t of dur): a quick drop into slow motion, a hold, and
 * a smooth return. Each shot sets its depth and timing.
 */
function scaleFor(id: ShotId, t: number): number {
  const d = director;
  switch (id) {
    case "orbit":
      return 1 - (1 - 0.18) * ease(t / 0.2) + (1 - 0.18) * ease((t - 1.95) / 0.25);
    case "swing-release": {
      // Into slow motion at the release, held through the trick and the new web, back to
      // speed as the web goes taut (or if no anchor was found).
      const into = 1 - 0.78 * ease(t / 0.3);
      const back = d.tautAt >= 0 ? ease((t - d.tautAt) / 0.6) : t > 2.6 ? ease((t - 2.6) / 0.6) : 0;
      return into + (1 - into) * back;
    }
    case "iron-boost":
      return 1 - 0.7 * ease(t / 0.15) + 0.7 * ease((t - 0.75) / 0.55);
    case "iron-turn":
      return 1 - 0.55 * ease(t / 0.2) + 0.55 * ease((t - 0.9) / 0.4);
    case "iron-land": {
      // Slow before impact, a beat on the landing, then back up.
      const into = 1 - 0.75 * ease(t / 0.2);
      const back = d.landed >= 0 ? ease((t - d.landed - 0.55) / 0.5) : t > 1.6 ? ease((t - 1.6) / 0.4) : 0;
      return into + (1 - into) * back;
    }
    case "iron-takeoff":
      return 1 - 0.65 * ease(t / 0.15) + 0.65 * ease((t - 0.8) / 0.6);
  }
}

/**
 * Camera framing for a shot at progress k (0..1): fills `pos` and `look`. Framings are relative
 * to the hero and the travel direction captured when the shot began, never to the world origin.
 */
function framing(id: ShotId, variant: number, k: number, pos: Vector3, look: Vector3) {
  const f = director.fwd;
  const r = director.right;
  const p = rt.pos;
  look.copy(p).addScaledVector(UP, 1);
  switch (id) {
    case "orbit": {
      const a = rt.cine.yaw0 + Math.PI * 2 * ease(k);
      const rad = 4.6 - Math.sin(k * Math.PI) * 1.2;
      pos.set(look.x + Math.sin(a) * rad, look.y + 0.4 + Math.sin(k * Math.PI) * 0.8, look.z + Math.cos(a) * rad);
      return 48;
    }
    case "swing-release": {
      // 0: side left, 1: side right, 2: low front three-quarter, 3: high and trailing.
      if (variant === 0 || variant === 1) {
        const s = variant === 0 ? -1 : 1;
        pos.copy(p).addScaledVector(r, s * 5.5).addScaledVector(f, 1.2).addScaledVector(UP, 1.2);
        look.addScaledVector(f, 1.5);
      } else if (variant === 2) {
        pos.copy(p).addScaledVector(f, 5).addScaledVector(r, 2.6).addScaledVector(UP, -0.6);
      } else {
        pos.copy(p).addScaledVector(f, -3).addScaledVector(r, 1.8).addScaledVector(UP, 5);
        look.addScaledVector(f, 4);
      }
      // The mid-air web: lean the frame a little towards the anchor (at most 0.8 m, so he
      // stays in frame however far away the building is).
      if (director.webOk) look.addScaledVector(v1.subVectors(rt.anchor, look).normalize(), 0.8);
      // Shot 05: from the taut web (or the end of the hold), blend back to a gameplay-like
      // view behind him along his live velocity, so the faster swing stays in frame.
      const from = director.tautAt >= 0 ? director.tautAt : 2.6;
      const back = ease((director.t - from) / 0.5);
      if (back > 0) {
        // Horizontal travel only: "behind" stays behind and above, like the gameplay camera.
        const hs = Math.hypot(rt.vel.x, rt.vel.z);
        if (hs > 1) v2.set(rt.vel.x / hs, 0, rt.vel.z / hs);
        else v2.copy(f);
        camBack.copy(p).addScaledVector(v2, -6.5).addScaledVector(UP, 2.2);
        lookBack.copy(p).addScaledVector(UP, 1).addScaledVector(v2, 3);
        pos.lerp(camBack, back);
        look.lerp(lookBack, back);
      }
      return director.webOk ? 42 : 46;
    }
    case "iron-boost": {
      const s = variant === 0 ? 1 : -1;
      pos.copy(p).addScaledVector(r, s * 3.2).addScaledVector(f, 0.8 - k * 1.5).addScaledVector(UP, 0.4);
      look.addScaledVector(f, 2);
      return 50 + k * 14;
    }
    case "iron-turn": {
      // Outside the turn, a little behind: the bank and the stabilising thrusters.
      pos.copy(p).addScaledVector(r, -director.turnSign * 4.2).addScaledVector(f, -2).addScaledVector(UP, 1);
      return 50;
    }
    case "iron-land": {
      // Low front three-quarter at the landing spot, looking up at the descent.
      const s = variant === 0 ? 1 : -1;
      pos.copy(director.ground).addScaledVector(f, 5.2).addScaledVector(r, s * 2.6).addScaledVector(UP, 0.7);
      look.lerp(v1.copy(director.ground).addScaledVector(UP, 0.9), 0.35);
      return 46;
    }
    case "iron-takeoff": {
      // Low and close, looking up as the repulsors lift him.
      const s = variant === 0 ? 1 : -1;
      pos.copy(p).addScaledVector(f, 3.4).addScaledVector(r, s * 2.2).addScaledVector(UP, 0.2 - Math.min(rt.vel.y, 12) * 0.05);
      pos.y = Math.max(pos.y, surfaceBelow(pos.x, pos.z, p.y + 1) + 0.3);
      look.addScaledVector(UP, 0.8 + k * 1.2);
      return 52;
    }
  }
}

/**
 * Advances the active shot (real time). Returns the time scale it wants, or null when no shot
 * is playing. Also runs the shot's beats (the mid-air web, landing and taut-web cues).
 */
export function stepDirector(rawDt: number): number | null {
  for (const k of Object.keys(director.cool) as ShotId[]) director.cool[k] = Math.max(0, (director.cool[k] ?? 0) - rawDt);
  rt.cine.cool = Math.max(0, rt.cine.cool - rawDt);
  const id = director.active;
  if (!id) return null;
  const def = SHOTS[id];
  director.t += Math.min(rawDt, 0.05);
  const t = director.t;
  rt.cine.t = Math.min(0.999, t / def.dur);
  if (id === "swing-release") {
    // Shot 04: a new web from the wrist to a real building, if there is one in reach.
    if (!director.webTried && t > 1.45) {
      director.webTried = true;
      director.webOk = stuntHooks.shootWeb();
    }
    // Shot 05: back to speed as the line goes taut.
    if (director.webOk && director.tautAt < 0 && rt.webShot >= 1) {
      director.tautAt = t;
      sfx.thwip();
    }
  } else if (id === "iron-land") {
    if (director.landed < 0 && rt.mode === "ground") director.landed = t;
    // He pulled up instead of landing: let it go.
    if (director.landed < 0 && t > 1.8) director.t = Math.max(director.t, def.dur - 0.4);
  } else if (id === "iron-boost") {
    director.thrust = 1 - ease((t - 0.9) / 0.6);
  }
  const scale = scaleFor(id, t);
  if (t >= def.dur) {
    endShot();
    return null;
  }
  return scale;
}

/**
 * Drives the camera while a shot plays (collision-safe: pulled in front of any building between
 * the hero and the framing). Returns false when no shot owns the camera.
 */
export function directorCamera(camera: PerspectiveCamera, camPos: Vector3, dt: number): boolean {
  const id = director.active;
  if (!id) return false;
  const def = SHOTS[id];
  const k = director.t / def.dur;
  const fov = framing(id, director.variant, k, camGoal, lookGoal);
  // Collision-safe: never through a wall.
  v1.copy(rt.pos).addScaledVector(UP, 1);
  v2.subVectors(camGoal, v1);
  const len = v2.length();
  v2.divideScalar(Math.max(len, 1e-3));
  const hit = raycastBuildings(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, len);
  if (hit) camGoal.copy(v1).addScaledVector(v2, Math.max(0.8, hit.dist - 0.3));
  camGoal.y = Math.max(camGoal.y, surfaceBelow(camGoal.x, camGoal.z, camGoal.y + 0.5) + 0.3);
  // Ease in from wherever the gameplay camera was, and out towards it at the end.
  const following = id === "swing-release" && (director.tautAt >= 0 || director.t > 2.6);
  const rate = following ? 9 : k > 0.85 ? 3 : id === "orbit" ? 10 : 5;
  camPos.lerp(camGoal, 1 - Math.exp(-dt * rate));
  camera.position.copy(camPos);
  camera.lookAt(lookGoal);
  director.cam.copy(camPos);
  director.look.copy(lookGoal);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
  return true;
}
