import { Euler, type PerspectiveCamera, Quaternion, Vector3 } from "three";
import { buildings } from "../city/layout";
import { film, resetFilm } from "../film";
import { body } from "../fx";
import { HEROES, type HeroId } from "../heroes";
import { pad } from "../input";
import { resetControls } from "../motion/adapters";
import { loadGltf } from "../rig/model";
import type { BodyTargets } from "../rig/posing";
import type { Expression } from "../rig/unmask";
import type { Vec3 } from "../rig/math";
import { rt, useGame } from "../state";
import { seq, skipSeq } from "../suitup/seq";
import * as P from "./moodPoses";
import { AC_UNIT, AIR_DT, JUMP, LAUNCH, RUN_A_FROM, ROOF_A, ROOF_B, SEAT, simulateAir, TAKEOFF } from "./spiderRoute";

/**
 * SpiderManEmotionalTrailerDirector — "Spider-Man: an emotional cinematic trailer", played in the
 * game itself (no audio, no text, no HUD), about 58 s:
 *
 *   1  blue hour; a slow wide dolly in on him sitting on the lip of a roof, unmasked, the phone in
 *      his gloved hands, head down, its glow on his face;
 *   2  closer, side profile turning to ¾ front: he switches it off, puts it away and slumps,
 *      elbows to his thighs, hands hanging between his knees;
 *   3  he lifts his head, plants his hands, swings his legs back onto the roof, stands, looks back
 *      once, and goes: walk, jog, run;
 *   4  the run across the roof (behind and above, his face from the front, side profile, a
 *      somersault from low down);
 *   5  the edge, the jump across the street (slow at the take-off), down onto the next roof in a
 *      roll, a vault, on;
 *   6  off the end of that roof into the avenue: the fall, the webs to its real walls, swing after
 *      swing on alternate sides, slow at each release;
 *   7  the last release: momentum carries him up, arms and chest open to the sky, head back;
 *   8  close beside his face, the skyline tilting with him; his eyes leave the lens, he turns
 *      away and falls away from it — cut to black.
 *
 * Kamalan's face (rig/unmask.ts) acts throughout: brows, lids, blinks, gaze, breath.
 * Deterministic: the action runs on its own clock (τ, game seconds) from fixed paths and a fixed
 * swing simulation; the screen clock is τ slowed by `rateAt(τ)`. Inputs are ignored, the HUD is
 * hidden, audio silenced, and the game restored afterwards. Escape ends it.
 * Dev access: `?trailer=spider`, the debug panel, or `__hero.spiderTrailer.play()`.
 */

export const spiderTrailer = {
  active: false,
  preparing: false,
  /** Screen seconds since the start. */
  t: 0,
  /** Action seconds since the start. */
  tau: 0,
  done: false,
  scene: 0,
};

// ------------------------------------------------------------------ helpers
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const sm = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const bell = (a: number, b: number, x: number) => (x <= a || x >= b ? 0 : Math.sin(((x - a) / (b - a)) * Math.PI));
const G = 9.81;
const pelvisH = () => body.pelvis || 0.95;
/** Vertical field of view (deg) for a full-frame lens of `mm`, framed 16:9. */
const lens = (mm: number) => (2 * Math.atan(10.125 / mm) * 180) / Math.PI;

// ------------------------------------------------------------------ the action clock (τ)
// Scenes 1–3 run in real time, from the seat.
const T_TAP = 7.3; // the screen goes off
const T_STOW = [7.85, 9.15] as const;
const T_SLUMP = [9.1, 10.9] as const;
const T_LIFT = [14.0, 15.0] as const;
const T_PLANT = [15.0, 15.5] as const;
const T_SWIVEL = [15.5, 16.75] as const;
const T_RISE = [16.85, 17.6] as const;
const T_GLANCE = [17.25, 18.05] as const;
const T_GO = 17.9;

/** The run across roof A: distance along it at τ (walk → jog → run), integrated once. */
const RUN_DIR = TAKEOFF.clone().sub(RUN_A_FROM).setY(0);
const RUN_LEN = RUN_DIR.length();
RUN_DIR.normalize();
const RUN_YAW = Math.atan2(-RUN_DIR.x, -RUN_DIR.z);
const runSpeed = (t: number) => (t < T_GO ? 0 : t < T_GO + 0.6 ? lerp(0, 1.4, sm(T_GO, T_GO + 0.6, t)) : t < T_GO + 1.4 ? lerp(1.4, 3.6, sm(T_GO + 0.6, T_GO + 1.4, t)) : lerp(3.6, 7.6, sm(T_GO + 1.4, T_GO + 2.4, t)));
const FLIP_AT = 18.4; // metres along A where the somersault starts
const FLIP_LEN = 4.6;
const FLIP_DUR = 0.72;
const STEP = 1 / 480;
type RunTable = { t: number[]; d: number[]; ph: number[] };
const runTable: RunTable = (() => {
  const out: RunTable = { t: [], d: [], ph: [] };
  let d = 0;
  let ph = 0;
  let flipT = -1;
  for (let t = 0; d < RUN_LEN + 1e-3; t += STEP) {
    out.t.push(t);
    out.d.push(d);
    out.ph.push(ph);
    let v = runSpeed(t);
    if (d >= FLIP_AT && flipT < 0) flipT = t;
    if (flipT >= 0 && t < flipT + FLIP_DUR) v = FLIP_LEN / FLIP_DUR;
    d = Math.min(RUN_LEN, d + v * STEP);
    // Stride grows with speed, so the feet don't slide: about 1.2 m walking, 2.6 m running.
    ph += (v * STEP) / (0.95 + 0.22 * v);
    if (d >= RUN_LEN) {
      out.t.push(t + STEP);
      out.d.push(RUN_LEN);
      out.ph.push(ph);
      break;
    }
  }
  return out;
})();
const T_TAKEOFF = runTable.t[runTable.t.length - 1];
const T_FLIP = runTable.t[runTable.d.findIndex((d) => d >= FLIP_AT)];
function runAt(t: number) {
  const i = Math.max(0, Math.min(runTable.t.length - 1, Math.floor(t / STEP)));
  return { d: runTable.d[i], ph: runTable.ph[i] };
}

// The jump, the roll, the run on B, the vault, the launch.
const T_LAND = T_TAKEOFF + JUMP.t;
const ROLL_DUR = 0.78;
const ROLL_LEN = 3.0;
const T_ROLLED = T_LAND + 0.12 + ROLL_DUR;
const B_SPEED = 8.0;
const B_FROM = JUMP.land.clone().addScaledVector(JUMP.dir, 0.4 + ROLL_LEN);
const B_DIR = LAUNCH.clone().sub(B_FROM).setY(0);
const B_LEN = B_DIR.length();
B_DIR.normalize();
const B_YAW = Math.atan2(-B_DIR.x, -B_DIR.z);
const VAULT_AT = B_FROM.z - (AC_UNIT.z + AC_UNIT.d / 2 + 1.5); // distance along B where the vault starts
const VAULT_LEN = 4.2;
const VAULT_DUR = 0.58;
const T_VAULT = T_ROLLED + VAULT_AT / B_SPEED;
const T_LAUNCH = T_VAULT + VAULT_DUR + (B_LEN - VAULT_AT - VAULT_LEN) / B_SPEED;

// The air: one fixed simulation from the launch.
const AIR = simulateAir(16);
const FIRE = AIR.events.fire.map((t) => T_LAUNCH + t);
const RELEASE = AIR.events.release.map((t) => T_LAUNCH + t);
const T_FINAL = RELEASE[RELEASE.length - 1];
function airAt(t: number) {
  const f = Math.max(0, (t - T_LAUNCH) / AIR_DT);
  const i = Math.min(AIR.samples.length - 2, Math.floor(f));
  const k = f - i;
  const a = AIR.samples[i];
  const b = AIR.samples[i + 1];
  return { p: a.p.clone().lerp(b.p, k), v: a.v.clone().lerp(b.v, k), anchor: a.anchor, hand: a.hand, swing: a.swing };
}

// ------------------------------------------------------------------ slow motion
/** World clock rate at action time τ (1 = real time). Smooth everywhere. */
const RATE: [number, number][] = [
  [0, 1],
  [19.0, 1],
  [19.55, 0.66], // rear tracking
  [19.95, 0.5], // his face, running
  [T_FLIP - 0.62, 0.5],
  [T_FLIP - 0.35, 0.55], // side profile
  [T_FLIP + 0.05, 0.45], // the somersault
  [T_FLIP + FLIP_DUR, 0.5],
  [T_FLIP + FLIP_DUR + 0.5, 0.72],
  [T_TAKEOFF - 0.5, 0.75],
  [T_TAKEOFF - 0.05, 0.36], // take-off
  [T_TAKEOFF + 0.35, 0.4],
  [T_TAKEOFF + 0.9, 0.55], // mid-air, towards his face
  [T_LAND - 0.1, 0.62],
  [T_ROLLED, 0.8],
  [T_VAULT - 0.2, 0.7],
  [T_VAULT + VAULT_DUR, 0.8],
  [T_LAUNCH - 0.4, 0.9],
  [T_LAUNCH + 0.1, 0.65], // off the roof
  [T_LAUNCH + 0.6, 1],
  // Each release: a short, smooth dip to half speed.
  ...RELEASE.slice(0, -1).flatMap((r): [number, number][] => [
    [r - 0.28, 1],
    [r - 0.04, 0.5],
    [r + 0.14, 0.5],
    [r + 0.42, 1],
  ]),
  [T_FINAL - 0.3, 0.55],
  [T_FINAL + 0.1, 0.3], // the last release
  [T_FINAL + 1.3, 0.3],
  [T_FINAL + 1.7, 0.27],
  [T_FINAL + 3.4, 0.25],
];
function rateAt(t: number) {
  if (t <= RATE[0][0]) return RATE[0][1];
  for (let i = 1; i < RATE.length; i++) {
    const [t1, r1] = RATE[i];
    if (t < t1) {
      const [t0, r0] = RATE[i - 1];
      return lerp(r0, r1, sm(t0, t1, t));
    }
  }
  return RATE[RATE.length - 1][1];
}
/** Screen time at τ (integrated once): scene boundaries and the end. */
const SCREEN = (() => {
  const out: number[] = [];
  let s = 0;
  const N = Math.ceil((T_FINAL + 4) / 0.01);
  for (let i = 0; i <= N; i++) {
    out.push(s);
    s += 0.01 / rateAt(i * 0.01);
  }
  return out;
})();
const screenAt = (t: number) => SCREEN[Math.max(0, Math.min(SCREEN.length - 1, Math.round(t / 0.01)))];
/** The end: six screen seconds into scene 8 (a fall, a turn away); then black. */
const S8_FROM = T_FINAL + 1.32;
const END_SCREEN = screenAt(S8_FROM) + 6.2;
const BLACK = 0.6;

// ------------------------------------------------------------------ the body at τ
type State = {
  pos: Vector3; // feet (the avatar root)
  yaw: number;
  pitch: number;
  roll: number;
  sink: number;
  pose: BodyTargets;
  head: { turn: number; nod: number; tilt: number };
  web: Vector3 | null;
  hand: "left" | "right";
  mode: typeof rt.mode;
  phone: { on: boolean; glow: number; hold: "both" | "right" };
  scene: number;
};
const S = { pos: new Vector3() } as State;
const tmpQ = new Quaternion();
const tmpE = new Euler();
const tmpV = new Vector3();
const UP = new Vector3(0, 1, 0);

/** A world direction in the character's (tilted) space, for aiming an arm. */
function toBody(dir: Vector3, yaw: number, pitch: number, roll: number): Vec3 {
  tmpQ.setFromEuler(tmpE.set(pitch, yaw + Math.PI, roll, "YXZ"));
  const v = dir.clone().applyQuaternion(tmpQ.invert());
  return [v.x, v.y, v.z];
}

function bodyAt(t: number, out: State = S): State {
  const ph = pelvisH();
  out.web = null;
  out.mode = "ground";
  out.hand = "right";
  out.phone = { on: false, glow: 0, hold: "both" };
  out.head = { turn: 0, nod: 0, tilt: 0 };
  out.pitch = 0;
  out.roll = 0;
  const breath = Math.sin(t * 1.55);
  if (t < T_GO) {
    // ---------------- scenes 1–3 on the lip
    const seatSink = ph - 0.1 * (HEROES.spiderman.height / 1.8);
    out.pos.copy(SEAT);
    out.yaw = Math.PI;
    out.sink = seatSink;
    out.scene = t < 7 ? 1 : t < T_LIFT[0] ? 2 : 3;
    if (t < T_STOW[1]) {
      out.phone = { on: true, glow: 1 - sm(T_TAP, T_TAP + 0.3, t), hold: t < T_STOW[0] ? "both" : "right" };
    }
    // The pose, phase by phase.
    if (t < T_TAP - 0.4) out.pose = P.sitPhone(t, breath);
    else if (t < T_STOW[0]) out.pose = P.sitPhoneOff(t, breath, bell(T_TAP - 0.4, T_TAP + 0.35, t));
    else if (t < T_SLUMP[0]) out.pose = P.sitStow(t, breath, sm(T_STOW[0], T_STOW[1], t));
    else if (t < T_PLANT[0]) out.pose = P.mixPose(P.sitStow(t, breath, 1), P.sitSlump(t, breath), sm(T_SLUMP[0], T_SLUMP[1], t));
    else if (t < T_SWIVEL[0]) out.pose = P.mixPose(P.sitSlump(t, breath), P.sitPlant(t), sm(T_PLANT[0], T_PLANT[1], t));
    else if (t < T_SWIVEL[1]) {
      // Swinging the legs back over: knees up, turning on the seat half a turn to face the roof.
      const k = sm(T_SWIVEL[0], T_SWIVEL[1], t);
      out.pose = P.mixPose(P.mixPose(P.sitPlant(t), P.sitTuck(), sm(T_SWIVEL[0], T_SWIVEL[0] + 0.45, t)), P.sitKnees(), sm(T_SWIVEL[1] - 0.35, T_SWIVEL[1], t));
      out.yaw = Math.PI - Math.PI * k;
      out.sink = seatSink - 0.03 * bell(T_SWIVEL[0], T_SWIVEL[1], t);
    } else if (t < T_RISE[0]) {
      out.pose = P.sitKnees();
      out.yaw = 0;
    } else {
      // Up onto his feet, the root easing forward over them.
      const k = sm(T_RISE[0], T_RISE[1], t);
      out.yaw = 0;
      out.pose = P.rise(k);
      out.pos.z = lerp(SEAT.z, RUN_A_FROM.z, k);
      out.pos.x = lerp(SEAT.x, RUN_A_FROM.x, k);
      out.sink = lerp(seatSink, 0.03, sm(T_RISE[0], T_RISE[1] + 0.1, t));
      if (t > T_RISE[1]) out.pose = P.stand(t);
    }
    // Head: down to the screen; the long look; hanging; up; the look back.
    const nod = t < T_TAP ? 0.62 : t < T_SLUMP[0] ? lerp(0.62, 0.32, sm(T_TAP, T_TAP + 0.8, t)) : t < T_LIFT[0] ? lerp(0.32, 0.72, sm(T_SLUMP[0], T_SLUMP[1], t)) : lerp(0.72, -0.08, sm(T_LIFT[0], T_LIFT[1], t));
    out.head = { turn: 0.08 * Math.sin(t * 0.3), nod: t > T_SWIVEL[0] ? lerp(-0.08, 0.1, sm(T_SWIVEL[0], T_RISE[0], t)) - 0.12 * sm(T_RISE[0], T_RISE[1], t) : nod, tilt: t < T_LIFT[0] ? 0.08 : 0 };
    if (t > T_GLANCE[0]) out.head.turn = 1.05 * bell(T_GLANCE[0], T_GLANCE[1], t);
    out.scene = t < 7 ? 1 : t < T_LIFT[0] ? 2 : 3;
    return out;
  }
  if (t < T_TAKEOFF) {
    // ---------------- scenes 3–4: the run across A
    const { d, ph: phase } = runAt(t);
    out.pos.copy(RUN_A_FROM).addScaledVector(RUN_DIR, d);
    out.pos.y = ROOF_A.top;
    out.yaw = RUN_YAW;
    const v = runSpeed(t);
    const k = clamp01((v - 1.4) / 6.2);
    const g = P.gait(phase, k);
    out.pose = g.pose;
    out.sink = 0.03 + 0.05 * k + g.bounce;
    out.head = { turn: 0, nod: -0.3 * k + 0.04, tilt: 0 };
    out.scene = t < 19 ? 3 : 4;
    // The somersault: up, a full forward turn tucked, and back into the stride.
    if (t >= T_FLIP && t < T_FLIP + FLIP_DUR) {
      const f = (t - T_FLIP) / FLIP_DUR;
      out.pos.y += 4 * 0.85 * f * (1 - f);
      const turn = sm(0.08, 0.9, f);
      out.pitch = turn * Math.PI * 2;
      out.pose = P.mixPose(g.pose, P.tuck(), bell(0, 1, f) ** 0.6);
      out.sink = 0.05 + 0.35 * bell(0, 1, f);
      out.head = { turn: 0, nod: 0.4 * bell(0, 1, f), tilt: 0 };
      out.mode = "air";
    }
    // The last strides towards the lip: arms start to drive.
    if (t > T_TAKEOFF - 0.18) out.pose = P.mixPose(g.pose, P.takeoff(), sm(T_TAKEOFF - 0.18, T_TAKEOFF, t));
    return out;
  }
  if (t < T_LAND) {
    // ---------------- scene 5: across the street
    const f = t - T_TAKEOFF;
    out.pos.copy(TAKEOFF).addScaledVector(JUMP.dir, JUMP.vh * f);
    out.pos.y = ROOF_A.top + JUMP.vy * f - 0.5 * G * f * f;
    out.yaw = Math.atan2(-JUMP.dir.x, -JUMP.dir.z);
    const k = f / JUMP.t;
    out.pose = P.mixPose(P.mixPose(P.takeoff(), P.flight(f * 1.4), sm(0.02, 0.3, k)), P.landing(0), sm(0.72, 0.98, k));
    out.pitch = 0.12 * bell(0, 1, k) - 0.08 * sm(0.75, 1, k);
    out.sink = 0.1;
    out.head = { turn: 0, nod: -0.05 + 0.3 * sm(0.6, 1, k), tilt: 0 };
    out.mode = "air";
    out.scene = 5;
    return out;
  }
  if (t < T_ROLLED) {
    // ---------------- the landing and the forward roll
    const f = t - T_LAND;
    const absorb = clamp01(f / 0.12);
    const r = clamp01((f - 0.12) / ROLL_DUR);
    const along = 0.4 * absorb + ROLL_LEN * (1 - (1 - r) ** 1.6);
    out.pos.copy(JUMP.land).addScaledVector(JUMP.dir, along);
    out.pos.y = ROOF_B.top;
    out.yaw = Math.atan2(-JUMP.dir.x, -JUMP.dir.z);
    out.pose = r <= 0 ? P.landing(absorb) : P.mixPose(P.mixPose(P.landing(1), P.tuck(), sm(0, 0.2, r)), P.gait(0.25, 1).pose, sm(0.8, 1, r));
    out.pitch = sm(0.05, 0.92, r) * Math.PI * 2;
    out.sink = lerp(0.1, ph - 0.42, absorb) * (1 - sm(0.82, 1, r)) + 0.08 * sm(0.82, 1, r);
    out.head = { turn: 0, nod: 0.5 * bell(0, 1, r), tilt: 0 };
    out.scene = 5;
    return out;
  }
  if (t < T_LAUNCH) {
    // ---------------- the run on B, the vault, the launch
    const f = t - T_ROLLED;
    let d = f * B_SPEED;
    const tv = t - T_VAULT;
    if (tv > 0) d = VAULT_AT + Math.min(VAULT_LEN, (tv / VAULT_DUR) * VAULT_LEN) + Math.max(0, tv - VAULT_DUR) * B_SPEED;
    d = Math.min(B_LEN, d);
    out.pos.copy(B_FROM).addScaledVector(B_DIR, d);
    out.pos.y = ROOF_B.top;
    out.yaw = B_YAW;
    const phase = 0.25 + d / (0.95 + 0.22 * B_SPEED);
    const g = P.gait(phase, 1);
    out.pose = g.pose;
    out.sink = 0.08 + g.bounce;
    out.head = { turn: 0, nod: -0.28, tilt: 0 };
    if (tv > 0 && tv < VAULT_DUR) {
      // Over the unit: the left hand on it, the body tipped, legs together to the right.
      const k = tv / VAULT_DUR;
      out.pose = P.vault(k);
      out.pos.y += (AC_UNIT.h + 0.25) * bell(0, 1, k) ** 0.8;
      out.roll = 0.55 * bell(0.05, 0.95, k);
      out.sink = 0.2 + 0.25 * bell(0, 1, k);
      out.head = { turn: 0.1, nod: 0.1, tilt: 0 };
    }
    if (t > T_LAUNCH - 0.2) out.pose = P.mixPose(g.pose, P.takeoff(), sm(T_LAUNCH - 0.2, T_LAUNCH, t));
    out.scene = 5;
    return out;
  }
  // ---------------- scenes 6–8: the air
  const a = airAt(t);
  out.mode = "air";
  out.pos.copy(a.p);
  const hv = Math.hypot(a.v.x, a.v.z);
  out.yaw = hv > 0.5 ? Math.atan2(-a.v.x, -a.v.z) : B_YAW;
  out.sink = 0;
  const final = t >= T_FINAL;
  if (a.anchor) {
    // On the web: the body hangs along the line, the web arm reaching up it.
    const dir = tmpV.copy(a.anchor).sub(a.p).normalize();
    const f = new Vector3(-Math.sin(out.yaw), 0, -Math.cos(out.yaw));
    const r = new Vector3(Math.cos(out.yaw), 0, -Math.sin(out.yaw));
    const fireK = sm(0, 0.18, t - FIRE[a.swing]);
    out.pitch = Math.atan2(dir.dot(f), dir.y) * fireK * 0.9;
    out.roll = Math.atan2(dir.dot(r), dir.y) * fireK * 0.9;
    out.web = a.anchor;
    out.hand = a.hand ?? "right";
    out.mode = "swing";
    const aim = toBody(dir, out.yaw, out.pitch, out.roll);
    out.pose = P.swing(out.hand, aim);
    out.head = { turn: 0, nod: -0.1 - 0.4 * out.pitch, tilt: -0.3 * out.roll };
  } else if (!final) {
    // Between webs (and the drop off the roof): legs gathered, arms out, the body upright-ish.
    const since = Math.min(...RELEASE.filter((x) => x <= t).map((x) => t - x), t - T_LAUNCH);
    const k = sm(0, 0.25, since);
    const pose0 = t - T_LAUNCH < 0.3 ? P.takeoff() : P.swing(AIR.samples[Math.max(0, Math.floor((t - T_LAUNCH) / AIR_DT) - 30)].hand ?? "right", [0, 1, 0.3]);
    out.pose = P.mixPose(pose0, P.flight(t * 1.2), k * 0.85);
    out.pitch = 0.25 * k + Math.atan2(-a.v.y, 20) * 0.3;
    out.head = { turn: 0, nod: -0.15, tilt: 0 };
  } else {
    // ---------------- 7 & 8: let go; opening to the sky; then turning away, falling.
    const f = t - T_FINAL;
    const open = sm(0.05, 0.9, f);
    out.pose = P.mixPose(P.openSky(open, t), P.fallAway(t), sm(1.9, 2.8, f));
    // Torso tips back to face the sky as he rises; later rolls away from the lens.
    out.pitch = lerp(0.1, -1.2, sm(0.0, 1.3, f)) + 0.45 * sm(2.15, 3.0, f);
    out.roll = -1.9 * sm(2.1, 3.05, f);
    out.yaw += 0.35 * sm(2.1, 3.0, f);
    out.head = { turn: -0.5 * sm(1.85, 2.4, f), nod: lerp(-0.1, -0.5, sm(0.2, 1.1, f)) + 0.35 * sm(1.4, 1.8, f) + 0.2 * sm(2.2, 2.9, f), tilt: 0.12 * sm(1.9, 2.6, f) };
  }
  out.scene = t < T_FINAL ? 6 : t < S8_FROM ? 7 : 8;
  return out;
}

// ------------------------------------------------------------------ the face at τ
/** Fixed blink times (seconds of τ) — tired, uneven. */
const BLINKS = (() => {
  const out: number[] = [];
  let x = 1.3;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (x < 80) {
    out.push(x);
    x += 2.6 + rnd() * 2.4;
  }
  return out;
})();
function blinkAt(t: number, slow = 1) {
  let b = 0;
  for (const x of BLINKS) {
    const d = t - x;
    if (d < -0.3) break;
    const dur = 0.2 * slow;
    if (d > 0 && d < dur) b = Math.max(b, Math.sin((d / dur) * Math.PI));
  }
  return b;
}

function faceAt(t: number, st: State): Expression {
  const breath = 0.5 + 0.5 * Math.sin(t * 1.55);
  if (t < T_GO) {
    // Sad and still; heavier after the screen goes off; a breath of resolve as he looks up.
    const heavy = sm(T_TAP, T_SLUMP[1], t);
    const lift = sm(T_LIFT[0], T_LIFT[1] + 1.2, t);
    return {
      browInnerUp: lerp(0.55 + 0.35 * heavy, 0.35, lift),
      browDown: 0.15 + 0.3 * lift,
      lids: lerp(0.25 + 0.25 * heavy, 0.12, lift),
      frown: lerp(0.35 + 0.25 * heavy, 0.2, lift),
      mouthOpen: 0.03 + 0.05 * breath,
      blink: blinkAt(t, 1.3),
      // At the screen; past it into nothing; down at the roof; ahead.
      gazeY: t < T_TAP ? -0.22 : t < T_SLUMP[1] ? lerp(-0.22, -0.05, sm(T_TAP, T_TAP + 0.9, t)) : lerp(-0.18, 0.02, lift),
      gazeX: t < T_TAP ? 0.03 * Math.sin(t * 2.3) : 0.04 * Math.sin(t * 0.5) + 0.25 * bell(T_GLANCE[0], T_GLANCE[1], t),
    };
  }
  if (t < T_LAUNCH) {
    // Running: effort, breath through the mouth; the jump: wide open, then the impact.
    const air = st.mode === "air" ? 1 : 0;
    return {
      browInnerUp: 0.25,
      browDown: 0.45 - 0.2 * air,
      lids: 0.08,
      frown: 0.15,
      mouthOpen: 0.22 + 0.12 * Math.abs(Math.sin(t * 5.2)),
      blink: blinkAt(t, 0.8),
      gazeY: 0.02,
      gazeX: 0,
    };
  }
  if (t < T_FINAL) {
    return { browInnerUp: 0.3, browDown: 0.35, lids: 0.12, frown: 0.1, mouthOpen: 0.25 + 0.08 * breath, blink: blinkAt(t, 0.8), gazeY: 0.05, gazeX: 0 };
  }
  // Let go: the tension drains; tired eyes; lips parted; looking up; then away.
  const f = t - T_FINAL;
  const away = sm(1.8, 2.25, f);
  return {
    browInnerUp: 0.4 + 0.15 * sm(1.4, 2.6, f),
    browDown: 0.1 * (1 - sm(0, 0.8, f)),
    lids: lerp(0.15, 0.42, sm(0.3, 1.6, f)),
    frown: 0.12,
    mouthOpen: 0.2 + 0.08 * breath,
    blink: blinkAt(t, 1.6),
    // Up past the lens as he rises; at the lens (above him) as he hangs; then off it.
    gazeY: lerp(0.05, 0.3, sm(0.3, 1.0, f)) - 0.25 * sm(1.25, 1.5, f) * (1 - away) - 0.1 * away,
    gazeX: -0.3 * away,
  };
}

// ------------------------------------------------------------------ cameras
const cam = { pos: new Vector3(), look: new Vector3(), fov: 40, roll: 0, focus: new Vector3(), bokeh: 2 };
const H = new Vector3();
const Hn = new Vector3();
const f3 = new Vector3();
const r3 = new Vector3();
const st2 = { pos: new Vector3() } as State;
const UPV = new Vector3(0, 1, 0);
/** The root the avatar last drew at (its head, body.head, is that frame's). */
const drawnAt = new Vector3();
let drawn = false;

/** Inside (or within m of) a building's box. */
const solid = (q: Vector3, m = 0.6) => buildings.some((b) => q.x > b.minX - m && q.x < b.maxX + m && q.z > b.minZ - m && q.z < b.maxZ + m && q.y > b.bottom - m && q.y < b.top + m);
/** Pulls a camera in towards its subject until it's clear of the buildings. */
function safe(subject: Vector3, c: Vector3) {
  if (!solid(c)) return c;
  for (let k = 0.95; k > 0.1; k -= 0.05) {
    tmpV.lerpVectors(subject, c, k);
    if (!solid(tmpV)) return c.copy(tmpV);
  }
  return c;
}
/** His head (approximately) at τ: pelvis + up the body. */
function headAt(t: number, out: Vector3) {
  const s = bodyAt(t, st2);
  const ph = pelvisH();
  out.copy(s.pos);
  out.y += ph - s.sink;
  // Body up axis after pitch/roll.
  tmpQ.setFromEuler(tmpE.set(s.pitch, s.yaw + Math.PI, s.roll, "YXZ"));
  out.addScaledVector(tmpV.set(0, 1, 0).applyQuaternion(tmpQ), 0.68);
  return out;
}
function frame(yaw: number) {
  f3.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  r3.set(Math.cos(yaw), 0, -Math.sin(yaw));
}
/** A point relative to (base, yaw): right, up, forward metres. */
function rel(base: Vector3, yaw: number, right: number, up: number, fwd: number, out: Vector3) {
  frame(yaw);
  return out.copy(base).addScaledVector(r3, right).addScaledVector(f3, fwd).setY(base.y + up);
}

function shoot(t: number) {
  const s = bodyAt(t);
  // His head: the avatar's own (last frame's offset from its root, moved to this frame's root);
  // the body model's estimate until it has drawn once.
  if (drawn && body.ready) H.copy(body.head).sub(drawnAt).add(s.pos);
  else headAt(t, H);
  cam.focus.copy(H);
  cam.roll = 0;
  UPV.set(0, 1, 0);
  const ph = pelvisH();
  const pelvis = tmpV.copy(s.pos).setY(s.pos.y + ph - s.sink).clone();

  if (t < 7) {
    // 1 — the wide, slow dolly in from out over the street, front-right of him (west), a touch
    // above his eyeline: him small on the lip, the drop below, the towers behind.
    const k = sm(0, 7, t) * 0.85 + (t / 7) * 0.15;
    rel(SEAT, Math.PI, lerp(5.4, 2.1, k), lerp(1.45, 1.05, k), lerp(7.2, 2.7, k), cam.pos);
    cam.look.copy(H).add(tmpV.set(0, -0.35, 0));
    cam.fov = lens(28);
    cam.bokeh = 1.2;
  } else if (t < T_LIFT[0]) {
    // 2 — closer: side profile (his left), turning to three-quarter front. Long lens, shallow.
    const k = sm(7, T_LIFT[0], t);
    const ang = lerp(Math.PI / 2 - 0.05, 0.62, k); // from his left side round towards his front
    frame(Math.PI);
    const d = lerp(2.0, 1.75, k);
    cam.pos.copy(H).addScaledVector(r3, -Math.sin(ang) * d).addScaledVector(f3, Math.cos(ang) * d);
    cam.pos.y = H.y - lerp(0.08, 0.34, sm(7, 11, t));
    cam.look.copy(H).add(tmpV.set(0, -0.06, 0));
    cam.fov = lens(85);
    cam.bokeh = 5.5;
  } else if (t < T_RISE[0]) {
    // 3a — he lifts his head and swings back over: a medium side-on from the roof, west of him.
    const k = sm(T_LIFT[0], T_RISE[0], t);
    cam.pos.set(SEAT.x - 3.6, ROOF_A.top + 1.05, SEAT.z - 0.9 - 0.4 * k);
    cam.look.copy(H).lerp(pelvis, 0.35);
    cam.fov = lens(40);
    cam.bokeh = 3;
  } else if (t < T_GO + 1.5) {
    // 3b — up, the look back, and away: from ahead of him on the roof, low, backing off.
    const k = sm(T_RISE[0], T_GO + 1.5, t);
    rel(RUN_A_FROM, RUN_YAW, -0.6, 0.75, lerp(4.2, 6.5, k), cam.pos);
    cam.look.copy(H).lerp(pelvis, 0.45);
    cam.fov = lens(35);
    cam.bokeh = 2.5;
  } else if (t < 19.92) {
    // 4a — rear tracking, elevated: him, the roof, the water tower, the city ahead.
    rel(s.pos, RUN_YAW, 1.3, 3.2, -5.8, cam.pos);
    cam.look.copy(s.pos).addScaledVector(f3, 6).setY(s.pos.y + 0.6);
    cam.fov = lens(28);
    cam.bokeh = 1.5;
  } else if (t < T_FLIP - 0.6) {
    // 4b — his face, running, the lens backing away in front of him (the key shot).
    rel(s.pos, RUN_YAW, 0.25, ph + 0.62, 2.35, cam.pos);
    cam.look.copy(H).add(tmpV.set(0, -0.08, 0));
    cam.fov = lens(58);
    cam.bokeh = 4.5;
  } else if (t < T_FLIP - 0.05) {
    // 4c — side profile, his left, tracking.
    rel(s.pos, RUN_YAW, -3.6, ph + 0.35, 0.3, cam.pos);
    cam.look.copy(pelvis).add(tmpV.set(0, 0.35, 0)).addScaledVector(f3, 0.3);
    cam.fov = lens(50);
    cam.bokeh = 3.5;
  } else if (t < T_FLIP + FLIP_DUR + 0.15) {
    // 4d — the somersault from down on the roof, ahead and to the side, up against the sky.
    const at = RUN_A_FROM.clone().addScaledVector(RUN_DIR, FLIP_AT + FLIP_LEN + 1.6);
    rel(at, RUN_YAW, 1.9, 0.25, 0, cam.pos);
    cam.look.copy(pelvis).add(tmpV.set(0, 0.4, 0));
    cam.fov = lens(24);
    cam.bokeh = 1.6;
  } else if (t < T_TAKEOFF - 0.06) {
    // 5a — his feet to the lip: the lens just out past the edge, low over the drop, looking back
    // at the parapet as his running feet arrive on it.
    rel(TAKEOFF, RUN_YAW, 0.9, 0.3, 1.4, cam.pos);
    rel(TAKEOFF, RUN_YAW, 0, 0.35, 0, cam.look).lerp(s.pos.clone().setY(s.pos.y + 0.4), 0.3);
    cam.fov = lens(40);
    cam.focus.copy(s.pos).add(tmpV.set(0, 0.4, 0));
    cam.bokeh = 3;
  } else if (t < T_TAKEOFF + 0.75) {
    // 5b — the wide side shot of the jump: from out in the street to the east, looking west
    // across the gap between the two roofs.
    cam.pos.set(-101.2, 47.4, 67.6);
    safe(H, cam.pos);
    cam.look.copy(pelvis).add(tmpV.set(0, 0.35, 0)).lerp(tmpV.set(-107.5, 43, 66), 0.12);
    cam.fov = lens(35);
    cam.bokeh = 1.0;
  } else if (t < T_LAND - 0.05) {
    // 5c — mid-air, the lens moves in on his face from ahead.
    const k = sm(T_TAKEOFF + 0.75, T_LAND - 0.05, t);
    const yaw = s.yaw;
    rel(H, yaw, lerp(1.4, 0.6, k), lerp(0.1, 0.05, k), lerp(4.2, 1.9, k), cam.pos);
    cam.pos.y = H.y + lerp(0.1, 0.02, k);
    cam.look.copy(H);
    cam.fov = lens(lerp(45, 70, k));
    cam.bokeh = 4;
  } else if (t < T_VAULT - 0.4) {
    // 5d — the landing and the roll: low on roof B, ahead and to his right.
    rel(B_FROM, B_YAW, 2.2, 0.3, 1.5, cam.pos);
    cam.look.copy(pelvis).add(tmpV.set(0, 0.2, 0));
    cam.fov = lens(28);
    cam.bokeh = 1.8;
  } else if (t < T_LAUNCH - 0.35) {
    // 5e — the vault, from the side (his left), tracking.
    rel(s.pos, B_YAW, -3.4, 0.9, 0.6, cam.pos);
    cam.look.copy(pelvis).add(tmpV.set(0, 0.2, 0));
    cam.fov = lens(35);
    cam.bokeh = 2.2;
  } else if (t < FIRE[0] + 0.55) {
    // 6a — off the roof into the avenue: from behind and above, the street's straight corridor ahead.
    // The lens leaves the roof after him, falling behind and above.
    const k = sm(T_LAUNCH - 0.2, T_LAUNCH + 0.8, t);
    rel(LAUNCH, B_YAW, 1.0, 2.4, -4.2, cam.pos).lerp(rel(H, s.yaw, 0.8, 1.6, -4.6, tmpV.clone()), k);
    safe(H, cam.pos);
    cam.look.copy(pelvis).lerp(tmpV.set(-126, 18, LAUNCH.z - 40), 0.3);
    cam.fov = lens(24);
    cam.bokeh = 1.2;
  } else if (t < RELEASE[0] + 0.3) {
    // 6b — velocity-matched, his face from the front, a Dutch tilt.
    rel(H, s.yaw, 0.5, 0.05, 2.1, cam.pos);
    cam.look.copy(H);
    cam.fov = lens(52);
    cam.roll = 0.2 - s.roll * 0.4;
    cam.bokeh = 4;
  } else if (t < FIRE[2] - 0.2) {
    // 6c — wide, from below and ahead of him in the avenue, matching his speed: a figure
    // between the walls, the corridor's lit floors streaming by.
    cam.pos.set(H.x + 1.8, Math.max(8, H.y - 3.2), H.z - 5.2);
    safe(H, cam.pos);
    cam.look.copy(H).add(tmpV.set(0, 0.2, -1));
    cam.fov = lens(28);
    cam.bokeh = 1;
  } else if (t < RELEASE[2] + 0.35) {
    // 6d — a tilted frontal close-up as the web arm fires; slow at the release.
    rel(H, s.yaw, -0.7, 0.25, 2.4, cam.pos);
    cam.look.copy(H).add(tmpV.set(0, 0.1, 0));
    cam.fov = lens(45);
    cam.roll = -0.24 - s.roll * 0.4;
    cam.bokeh = 3.5;
  } else if (t < T_FINAL - 0.25) {
    // 6e — side on, matching him, the walls streaming past.
    rel(H, s.yaw, 4.2, -0.3, 0.4, cam.pos);
    safe(H, cam.pos);
    cam.look.copy(H);
    cam.fov = lens(40);
    cam.roll = 0.1;
    cam.bokeh = 2.5;
  } else if (t < S8_FROM) {
    // 7 — the last release: close, three-quarter front, rising with him; the sky opens behind.
    const f = t - T_FINAL;
    const yaw = airAt(T_FINAL).v.x !== 0 ? Math.atan2(-airAt(T_FINAL).v.x, -airAt(T_FINAL).v.z) : s.yaw;
    // Below his eyeline as he rises, then up over him as he lies back (his face stays in it).
    rel(H, yaw, 1.15, lerp(-0.35, -0.6, sm(0, 0.5, f)) + 1.25 * sm(0.45, 1.3, f), lerp(1.55, 1.0, sm(0.5, 1.3, f)), cam.pos);
    cam.look.copy(H).add(tmpV.set(0, 0.05, 0));
    cam.fov = lens(lerp(55, 62, sm(0, 1.3, f)));
    cam.roll = -0.08;
    cam.bokeh = 5;
  } else {
    // 8 — above him, close, looking down into his face as he hangs at the top: the skyline tilted
    // with him. His eyes leave the lens; he rolls over, away; the lens slows and he falls away
    // into the lit avenue below. No web, no landing — black.
    const f = t - S8_FROM;
    const { yaw: yaw0, pitch: pitch0 } = bodyAt(S8_FROM, st2);
    // Where his face pointed as scene 8 began (back and up): the lens sits out along it.
    frame(yaw0);
    const offset = f3.clone().multiplyScalar(Math.cos(pitch0)).addScaledVector(UP, Math.sin(-pitch0)).normalize().multiplyScalar(1.35).addScaledVector(r3, 0.25);
    // The lens follows his head, then decelerates smoothly (its own clock slows to a tenth).
    const t0 = S8_FROM + 0.55;
    let u = t;
    if (t > t0) {
      u = t0;
      const n = 48;
      const h = (t - t0) / n;
      for (let i = 0; i < n; i++) u += h * lerp(1, 0.08, sm(0, 0.5, (i + 0.5) * h));
    }
    // headAt is the body model's head: carry the avatar's offset from it along.
    const est = headAt(t, new Vector3());
    headAt(u, Hn).add(H).sub(est);
    cam.pos.copy(Hn).add(offset);
    safe(H, cam.pos);
    // body.head is the head joint (at the neck): aim at the face, a little up the head.
    cam.look.copy(H).addScaledVector(tmpV.set(Math.sin(yaw0), 0.4, Math.cos(yaw0)).normalize(), 0.11);
    // Frame "up" is towards the top of his head (the view is near vertical).
    UPV.set(Math.sin(yaw0), 0.35, Math.cos(yaw0)).normalize();
    cam.fov = lens(lerp(55, 40, sm(0.8, 1.8, f)));
    cam.roll = -0.15 - s.roll * 0.25;
    cam.bokeh = lerp(5, 2.2, sm(0.7, 1.6, f));
  }
  return s;
}

function applyCamera(camera: PerspectiveCamera) {
  camera.position.copy(cam.pos);
  // Dutch tilt: roll the up vector about the view line.
  const view = tmpV.copy(cam.look).sub(cam.pos).normalize();
  camera.up.copy(UPV).applyAxisAngle(view, cam.roll);
  camera.lookAt(cam.look);
  camera.fov = cam.fov;
  camera.updateProjectionMatrix();
  film.dof = { focus: cam.focus, bokeh: cam.bokeh };
}

// ------------------------------------------------------------------ the frame
function place(t: number) {
  const s = shoot(t);
  rt.pos.copy(s.pos);
  drawnAt.copy(s.pos);
  drawn = true;
  rt.vel.set(0, 0, 0);
  rt.yaw = s.yaw;
  rt.mode = s.mode;
  rt.grounded = s.mode === "ground";
  rt.landing = 0;
  rt.stunt.t = 1;
  rt.webHand = s.hand;
  if (s.web) {
    const a = airAt(t);
    rt.webShot = clamp01((t - FIRE[a.swing]) / 0.1);
    rt.anchor.copy(s.web);
  }
  film.web = s.web;
  // `sink` lowers the pelvis from standing height (sitting, crouching, the stride's bounce).
  film.pose = { targets: s.pose, head: s.head, pitch: s.pitch, roll: s.roll, snap: true, sink: s.sink, rate: 30 };
  film.face = faceAt(t, s);
  film.phone = s.phone.on ? { glow: s.phone.glow, hold: s.phone.hold } : null;
  spiderTrailer.scene = s.scene;
}

// ------------------------------------------------------------------ lifecycle
type Saved = { hero: HeroId; pos: Vector3; yaw: number; mode: typeof rt.mode; camYaw: number; camPitch: number };
let saved: Saved | null = null;

function quietInput() {
  pad.move.x = pad.move.y = 0;
  pad.look.x = pad.look.y = 0;
  pad.jumpHeld = pad.sprint = pad.up = pad.down = pad.fireHeld = pad.altHeld = false;
  for (const k of Object.keys(pad.taps) as (keyof typeof pad.taps)[]) pad.taps[k] = 0;
  // Motion controls too: nothing they report reaches the hero or the lens while this plays.
  resetControls();
}

const STYLE = `body.ku-trailer * { visibility: hidden !important; cursor: none !important; }
body.ku-trailer canvas { visibility: visible !important; }
body.ku-trailer nextjs-portal { display: none !important; }
body.ku-trailer.ku-black { background: #000 !important; }
body.ku-trailer.ku-black canvas { visibility: hidden !important; }`;
function clean(on: boolean) {
  if (typeof document === "undefined") return;
  if (on && !document.getElementById("ku-spider-trailer-style")) {
    const el = document.createElement("style");
    el.id = "ku-spider-trailer-style";
    el.textContent = STYLE;
    document.head.appendChild(el);
  }
  document.body.classList.toggle("ku-trailer", on);
  if (!on) document.body.classList.remove("ku-black");
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === "Escape" && (spiderTrailer.active || spiderTrailer.preparing)) {
    e.preventDefault();
    e.stopPropagation();
    stopSpiderTrailer();
  }
};

function setUp() {
  resetFilm();
  film.kinematic = true;
  film.camera = applyCamera;
  film.unmask = true;
  film.grade = "blue-hour";
  film.timeScale = 1;
  drawn = false;
}

/** Puts the first frame up and waits for everything it needs (the suit, his head, the grade). */
export async function prepareSpiderTrailer() {
  if (spiderTrailer.active || spiderTrailer.preparing) return;
  const g = useGame.getState();
  if (g.phase !== "play") throw new Error("the trailer plays from the game");
  if (seq.active) skipSeq();
  saved = { hero: g.hero, pos: rt.pos.clone(), yaw: rt.yaw, mode: rt.mode, camYaw: rt.camYaw, camPitch: rt.camPitch };
  spiderTrailer.preparing = true;
  spiderTrailer.done = false;
  window.addEventListener("keydown", onKey, true);
  window.dispatchEvent(new Event("ku:silence"));
  clean(true);
  g.set({ suitUi: "none", welcome: 0, fall: "none" });
  setUp();
  spiderTrailer.t = 0;
  spiderTrailer.tau = 0;
  place(0);
  await Promise.all([loadGltf(HEROES.spiderman.model), loadGltf(HEROES.human.model)]).catch(() => {});
  if (!spiderTrailer.preparing) return;
  useGame.getState().set({ hero: "spiderman" });
  // The model remounts; the unmasked head builds on its first frame. Give it a moment.
  const t0 = performance.now();
  await new Promise<void>((done) => {
    const check = () => (performance.now() - t0 > 2500 || !spiderTrailer.preparing ? done() : setTimeout(check, 50));
    check();
  });
  if (!spiderTrailer.preparing) return;
  spiderTrailer.preparing = false;
}

export function startSpiderTrailer() {
  if (spiderTrailer.preparing) return;
  setUp();
  spiderTrailer.t = 0;
  spiderTrailer.tau = 0;
  spiderTrailer.done = false;
  spiderTrailer.active = true;
  place(0);
}

export async function playSpiderTrailer() {
  await prepareSpiderTrailer();
  startSpiderTrailer();
}

export function stopSpiderTrailer() {
  if (!spiderTrailer.active && !spiderTrailer.preparing) return;
  restore();
}

function restore() {
  spiderTrailer.active = false;
  spiderTrailer.preparing = false;
  resetFilm();
  window.removeEventListener("keydown", onKey, true);
  clean(false);
  const s = saved;
  if (s) {
    useGame.getState().set({ hero: s.hero });
    rt.pos.copy(s.pos);
    rt.vel.set(0, 0, 0);
    rt.yaw = s.yaw;
    rt.camYaw = s.camYaw;
    rt.camPitch = s.camPitch;
    rt.mode = s.mode === "fly" || s.mode === "ground" ? s.mode : "ground";
    rt.grounded = rt.mode === "ground";
    rt.timeScale = 1;
  }
  saved = null;
}

/** One frame (called first thing in the game loop). */
export function stepSpiderTrailer(rawDt: number) {
  quietInput();
  if (spiderTrailer.preparing) {
    place(0);
    return;
  }
  if (!spiderTrailer.active) return;
  if (spiderTrailer.done) {
    restore();
    return;
  }
  const dt = Math.min(rawDt, 0.05);
  spiderTrailer.t += dt;
  const rate = rateAt(spiderTrailer.tau);
  spiderTrailer.tau += dt * rate;
  film.timeScale = rate;
  if (spiderTrailer.t >= END_SCREEN) {
    // Cut to black, hold, end.
    document.body.classList.add("ku-black");
    spiderTrailer.scene = 9;
    if (spiderTrailer.t >= END_SCREEN + BLACK) spiderTrailer.done = true;
    return;
  }
  place(spiderTrailer.tau);
}

/** For checks: the timeline in screen seconds. */
export const SPIDER_TIMELINE = {
  takeoff: screenAt(T_TAKEOFF),
  flip: screenAt(T_FLIP),
  land: screenAt(T_LAND),
  vault: screenAt(T_VAULT),
  launch: screenAt(T_LAUNCH),
  fire: FIRE.map(screenAt),
  release: RELEASE.map(screenAt),
  final: screenAt(T_FINAL),
  s8: screenAt(S8_FROM),
  end: END_SCREEN,
  tau: { takeoff: T_TAKEOFF, flip: T_FLIP, land: T_LAND, vault: T_VAULT, launch: T_LAUNCH, final: T_FINAL },
};
