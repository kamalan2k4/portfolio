import { type PerspectiveCamera, Vector3 } from "three";
import { buildings } from "../city/layout";
import { DECK, DOOR, rampY, starkDoor } from "../city/starkDoor";
import { film, resetFilm } from "../film";
import { HEROES, type HeroId } from "../heroes";
import { pad } from "../input";
import { loadGltf } from "../rig/model";
import { rt, useGame } from "../state";
import { SALUTE_DUR } from "../human/humanPoses";
import { DOCK } from "../suitup/dock";
import { seq, skipSeq, startSeq } from "../suitup/seq";
import { flightPath, PATH_LENGTH, ptS, speedAt } from "./starkPath";

/**
 * Iron Man trailer director: "A cinematic journey to Stark Tower", played in the game itself.
 *
 *   1  street level, a speck circling above the downtown towers;
 *   2  the camera lifts off after him, catches up, matches his speed, swings round to his side;
 *   3  the city run up the avenue (front ¾, a low pass with a roll, over the shoulder, wide);
 *   4  low and level along the street towards the tower;
 *   5  the curve from level flight to vertical, up the face (slow at the turn, tracking, wide);
 *   6  over the top and down onto the helipad, slowing, upright;
 *   7  the game's own docking sequence (gantry, arms, the armour into the bay), sped up between
 *      its key moments; the director waits for it to finish;
 *   8  Kamalan walks off the pad and down the ramp to the armour bay's door, the camera backing
 *      away low in front of him; a glance, a two-finger salute and a smile, and he goes in.
 *      Hold on the door.
 *
 * Silent, no text. Deterministic: everything follows the frame clock (record.mjs steps it), the
 * flight is one spline (starkPath.ts) and every shot is placed from where he is on it. Inputs
 * are ignored and the interface hidden while it plays; Escape ends it; the game is put back as
 * it was. Dev access: `?trailer=stark`, the debug panel, or `__hero.trailer.play()`.
 */

export const trailer = {
  active: false,
  preparing: false,
  /** Screen seconds since the start. */
  t: 0,
  /** The last frame has been shown (a recorder stops here). */
  done: false,
  scene: 0,
};

type Saved = { hero: HeroId; pos: Vector3; yaw: number; mode: typeof rt.mode; camYaw: number; camPitch: number };
const st = {
  s: 0,
  yaw: 0,
  /** Seconds since touchdown (−1 before). */
  touch: -1,
  /** Seconds into the walk (−1 before). */
  walk: -1,
  walkD: 0,
  walkFrom: new Vector3(),
  rolled: false,
  exiting: false,
  end: -1,
  saved: null as Saved | null,
};
const cam = { pos: new Vector3(), look: new Vector3(), fov: 50 };

const P = new Vector3();
const F = new Vector3();
const UP = new Vector3(0, 1, 0);
const tmp = new Vector3();
const tmp2 = new Vector3();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
const ease = (x: number) => {
  const k = clamp01(x);
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Inside (or within m of) a building's box. */
const solid = (q: Vector3, m = 1.2) => buildings.some((b) => q.x > b.minX - m && q.x < b.maxX + m && q.z > b.minZ - m && q.z < b.maxZ + m && q.y > b.bottom - m && q.y < b.top + m);
/** Pulls a camera position in towards its subject until it's clear of the buildings. */
function safe(subject: Vector3, c: Vector3) {
  if (!solid(c)) return c;
  for (let k = 0.95; k > 0.1; k -= 0.05) {
    tmp2.lerpVectors(subject, c, k);
    if (!solid(tmp2)) return c.copy(tmp2);
  }
  return c;
}

// ------------------------------------------------------------------ the flight
/** Slow motion (the world's clock rate) at distance s: the roll, the close pass, the turn upwards, the landing. */
function flightRate(s: number) {
  const dip = (centre: number, half: number, depth: number) => {
    const d = Math.abs(s - centre) / half;
    return d >= 1 ? 1 : 1 - (1 - depth) * (0.5 + 0.5 * Math.cos(Math.PI * d));
  };
  // The last couple of metres down onto the pad in slow motion.
  const landing = 1 - 0.5 * smooth((s - (PATH_LENGTH - 3)) / 2);
  return Math.min(dip(ptS(13) + 2, 16, 0.32), dip(ptS(15), 12, 0.5), dip(ptS(25) - 2, 15, 0.38), landing);
}

/** Hero frame on the path: position, horizontal forward and right. */
const fh = new Vector3();
const rh = new Vector3();
function flyTo(s: number, dW: number) {
  const u = s / PATH_LENGTH;
  flightPath.getPointAt(u, P);
  flightPath.getTangentAt(u, F);
  const v = speedAt(s);
  rt.pos.copy(P);
  rt.vel.copy(F).multiplyScalar(v);
  rt.mode = "fly";
  rt.grounded = false;
  const h = Math.hypot(F.x, F.z);
  let goal = h > 0.3 ? Math.atan2(-F.x, -F.z) : st.yaw;
  // Over the pad he turns to face along the docking walk (west).
  const settle = smooth((s - ptS(30)) / Math.max(1, ptS(32) - ptS(30)));
  if (settle > 0) goal = st.yaw + wrap(Math.PI / 2 - st.yaw) * settle;
  st.yaw += wrap(goal - st.yaw) * Math.min(1, dW * (settle > 0 ? 3 : 6));
  rt.yaw = st.yaw;
  fh.set(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
  rh.set(Math.cos(st.yaw), 0, -Math.sin(st.yaw));
}

/** Camera for the flight, by where he is along the path (shots cut on path marks). */
function flightCamera(s: number) {
  const p = P;
  const at = (x: number, y: number, z: number) => cam.pos.set(x, y, z);
  const lookHero = (dy = 0.9) => cam.look.copy(p).addScaledVector(UP, dy);
  if (s < ptS(4)) {
    // 1. Street level between the towers, looking up: something up there. The lens finds him.
    const k = s / ptS(4);
    at(-42.5 + Math.sin(k * 5) * 0.05, 1.5 + Math.sin(k * 7) * 0.03, 222);
    tmp.set(-25, 210, 300);
    cam.look.lerpVectors(tmp, tmp2.copy(p).addScaledVector(UP, 0.9), ease(k * 1.6));
    cam.fov = 34 - 10 * ease(k);
  } else if (s < ptS(10)) {
    // 2. Lifts off the street after him, catches up behind, then swings round to his right.
    const k = (s - ptS(4)) / (ptS(10) - ptS(4));
    const chase = tmp.copy(p).addScaledVector(fh, -5.5).addScaledVector(UP, 1.6);
    const orbit = smooth((k - 0.66) / 0.34) * (Math.PI / 2);
    if (orbit > 0) chase.copy(p).addScaledVector(fh, -Math.cos(orbit) * 5.5).addScaledVector(rh, Math.sin(orbit) * 5.5).addScaledVector(UP, 1.6 - orbit * 0.6);
    cam.pos.lerpVectors(tmp2.set(-42.5, 1.5, 222), chase, ease(k * 2.1));
    safe(p, cam.pos);
    lookHero();
    cam.fov = 30 + 18 * ease(k * 2);
  } else if (s < ptS(12)) {
    // 3a. Front three-quarter, racing ahead of him as he weaves.
    cam.pos.copy(p).addScaledVector(fh, 9).addScaledVector(rh, 3.2).addScaledVector(UP, 0.6);
    safe(p, cam.pos);
    lookHero();
    cam.fov = 46;
  } else if (s < ptS(14)) {
    // 3b. Low on the avenue: he dives, rolls right over the lens and climbs away.
    at(-42.5, 9, 46.5);
    lookHero();
    cam.fov = 48;
  } else if (s < ptS(16)) {
    // 3c. Over his shoulder, the facades flashing past.
    cam.pos.copy(p).addScaledVector(fh, -2.8).addScaledVector(rh, 1.0).addScaledVector(UP, 1.25);
    cam.look.copy(p).addScaledVector(fh, 25).addScaledVector(UP, 0.6);
    cam.fov = 58;
  } else if (s < ptS(19)) {
    // 3d. Wide from over the square: he banks into the cross street.
    at(-25, 24, -42);
    lookHero();
    cam.fov = 30;
  } else if (s < ptS(21)) {
    // 4a. Low behind him along the street, the tower rising ahead.
    cam.pos.copy(p).addScaledVector(fh, -5.5).addScaledVector(rh, -1.0).addScaledVector(UP, 0.2);
    cam.look.copy(p).addScaledVector(fh, 40).addScaledVector(UP, 9);
    cam.fov = 60;
  } else if (s < ptS(23)) {
    // 4b. Low on the street ahead of him, backing off slower than he flies: he closes on the lens.
    const k = (s - ptS(21)) / (ptS(23) - ptS(21));
    cam.pos.copy(p).addScaledVector(fh, 13 - 8 * k).addScaledVector(rh, 2.2);
    cam.pos.y = 3.2;
    lookHero();
    cam.fov = 46;
  } else if (s < ptS(28)) {
    // 5a–b. One move: side on and close through the turn from level flight to vertical (slow
    // motion), then rising with him, tracking from below as the face rushes past.
    const k = smooth((s - ptS(25)) / (ptS(27) - ptS(25)));
    tmp.set(-3.2 + 1.4 * k, -0.6 - 2.2 * k, 6.4 - 1.8 * k);
    cam.pos.copy(p).add(tmp);
    if (cam.pos.y < 2) cam.pos.y = 2;
    lookHero(1.1 + 0.3 * k);
    cam.fov = 50;
  } else if (s < ptS(29)) {
    // 5c. Wide, from high over the street: him going up past the deck's lip.
    at(52, 178, -50);
    lookHero();
    cam.fov = 24;
  } else {
    // 6. Beside the helipad: over the top, across, and down onto it.
    at(104, 157.2, -79.5);
    lookHero(1);
    cam.fov = 40;
  }
}

// ------------------------------------------------------------------ the docking
/** Speed of the docking's clock: brisk between its key moments, near real time on the helmet and the chest. */
function dockRamp(t: number) {
  if (t < DOCK.unfoldTo) return 2.6;
  if (t < 5.1) return 1.9;
  if (t < 5.95) return 1.4;
  if (t < 7.15) return 2.1;
  if (t < 7.9) return 1.4;
  if (t < DOCK.walkTo) return 3.0;
  return 5.0;
}

// ------------------------------------------------------------------ the walk in
const WALK_SPEED = 1.5;
const GLANCE = 0.9;
const SALUTE_AT = 1.15;
/** The walk: west off the pad, down the ramp, through the bay's door and a step inside. */
const DOOR_AT = new Vector3();
const INSIDE = new Vector3();
function walkLegs() {
  DOOR_AT.set(DOOR.x, DECK, DOOR.z);
  INSIDE.set(DOOR.x - 1.25, DECK, DOOR.z - 0.3);
  return st.walkFrom.distanceTo(tmp2.copy(DOOR_AT).setY(st.walkFrom.y));
}
function walkPoint(d: number, leg: number, out: Vector3) {
  if (d <= leg) out.lerpVectors(st.walkFrom, DOOR_AT, d / leg);
  else out.lerpVectors(DOOR_AT, INSIDE, Math.min(1, (d - leg) / DOOR_AT.distanceTo(INSIDE)));
  out.y = out.x > DOOR.x ? rampY(out.x) : DECK;
  return out;
}
function stepWalk(dt: number) {
  const t = (st.walk += dt);
  const leg = walkLegs();
  const v = WALK_SPEED * smooth(t / 0.7) * (st.walkD > leg ? 0.75 : 1);
  st.walkD += v * dt;
  const prev = tmp.copy(rt.pos);
  walkPoint(st.walkD, leg, rt.pos);
  const dx = rt.pos.x - prev.x;
  const dz = rt.pos.z - prev.z;
  if (dx * dx + dz * dz > 1e-8) st.yaw += wrap(Math.atan2(-dx, -dz) - st.yaw) * Math.min(1, dt * 6);
  rt.yaw = st.yaw;
  rt.vel.set(dx / Math.max(dt, 1e-4), 0, dz / Math.max(dt, 1e-4));
  rt.mode = "ground";
  rt.grounded = true;

  // Camera: low, three-quarter, in front of him to his left, backing away as he comes down the
  // ramp. It can't follow him into the bay, so it eases out to the side of the ramp and watches
  // him go in, then holds on the door.
  const left = new Vector3(-Math.cos(st.yaw), 0, Math.sin(st.yaw));
  const fwd = new Vector3(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
  const want = new Vector3().copy(rt.pos).addScaledVector(fwd, 2.6).addScaledVector(left, 1.0).setY(rt.pos.y + 0.95);
  const rest = new Vector3(DOOR.x + 3.1, DECK + 0.8, DOOR.z + 2.9);
  const hold = smooth((st.walkD - leg + 4.0) / 2.8);
  want.lerp(rest, hold);
  if (t < 1 / 30 + 1e-6) cam.pos.copy(want);
  cam.pos.lerp(want, Math.min(1, dt * 5));
  const doorLook = new Vector3(DOOR.x - 0.6, DECK + 1.35, DOOR.z - 0.2);
  const heroLook = new Vector3().copy(rt.pos).addScaledVector(UP, 1.35);
  cam.look.lerpVectors(heroLook, doorLook, smooth((st.walkD - leg + 0.4) / 1.8));
  cam.fov = 34 + 12 * hold;

  // The glance, the salute and the smile.
  const toCam = new Vector3().subVectors(cam.pos, rt.pos);
  const ang = Math.atan2(toCam.dot(left), toCam.dot(fwd));
  const g = smooth((t - GLANCE) / 0.3) * (1 - smooth((t - GLANCE - 2.0) / 0.4));
  film.look = { turn: Math.max(-1, Math.min(1, ang)) * g, nod: 0.08 * g, tilt: -0.06 * g };
  film.salute = t >= SALUTE_AT && t < SALUTE_AT + SALUTE_DUR ? t - SALUTE_AT : null;
  film.smile = 0.8 * smooth((t - GLANCE - 0.15) / 0.35) * (1 - 0.7 * smooth((t - GLANCE - 2.1) / 0.5));

  // The doors open as he reaches them and close behind him.
  starkDoor.hold = st.walkD > leg + 0.95 ? 0 : st.walkD > leg - 2.6 ? 1 : 0;
  if (st.walkD > leg + 0.95 && st.end < 0) st.end = t + 1.2;
  return st.end > 0 && t >= st.end;
}

// ------------------------------------------------------------------ lifecycle
function applyCamera(camera: PerspectiveCamera) {
  camera.position.copy(cam.pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(cam.look);
  camera.fov = cam.fov;
  camera.updateProjectionMatrix();
}

function quietInput() {
  pad.move.x = pad.move.y = 0;
  pad.look.x = pad.look.y = 0;
  pad.jumpHeld = pad.sprint = pad.up = pad.down = pad.fireHeld = pad.altHeld = false;
  for (const k of Object.keys(pad.taps) as (keyof typeof pad.taps)[]) pad.taps[k] = 0;
}

const STYLE = `body.ku-trailer * { visibility: hidden !important; cursor: none !important; }
body.ku-trailer canvas { visibility: visible !important; }
body.ku-trailer nextjs-portal { display: none !important; }`;
function clean(on: boolean) {
  if (typeof document === "undefined") return;
  if (on && !document.getElementById("ku-trailer-style")) {
    const el = document.createElement("style");
    el.id = "ku-trailer-style";
    el.textContent = STYLE;
    document.head.appendChild(el);
  }
  document.body.classList.toggle("ku-trailer", on);
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === "Escape" && (trailer.active || trailer.preparing)) {
    e.preventDefault();
    e.stopPropagation();
    stopTrailer();
  }
};

/** Puts the first frame up (him circling, the street camera) and waits for every asset he needs. */
export async function prepareTrailer() {
  if (trailer.active || trailer.preparing) return;
  const g = useGame.getState();
  if (g.phase !== "play") throw new Error("the trailer plays from the game");
  if (seq.active) skipSeq();
  st.saved = { hero: g.hero, pos: rt.pos.clone(), yaw: rt.yaw, mode: rt.mode, camYaw: rt.camYaw, camPitch: rt.camPitch };
  trailer.preparing = true;
  trailer.done = false;
  window.addEventListener("keydown", onKey, true);
  window.dispatchEvent(new Event("ku:silence"));
  clean(true);
  g.set({ suitUi: "none", welcome: 0, fall: "none" });
  resetFilm();
  film.kinematic = true;
  film.camera = applyCamera;
  reset();
  await Promise.all([loadGltf(HEROES.ironman.model), loadGltf(HEROES.human.model)]).catch(() => {});
  if (!trailer.preparing) return;
  useGame.getState().set({ hero: "ironman" });
  // The model remounts, and the armour bay (the docking's pieces) has to be live.
  const t0 = performance.now();
  await new Promise<void>((done) => {
    const check = () => (performance.now() - t0 > 15000 || (seq.ironReady && performance.now() - t0 > 1500) || !trailer.preparing ? done() : setTimeout(check, 50));
    check();
  });
  if (!trailer.preparing) return;
  trailer.preparing = false;
}

function reset() {
  Object.assign(st, { s: 0, touch: -1, walk: -1, walkD: 0, rolled: false, exiting: false, end: -1 });
  flightPath.getTangentAt(0, F);
  st.yaw = Math.atan2(-F.x, -F.z);
  trailer.t = 0;
  trailer.scene = 1;
  starkDoor.hold = 0;
  starkDoor.open = 0;
  flyTo(0, 0);
  flightCamera(0);
}

/** Rolls from the first frame. */
export function startTrailer() {
  if (trailer.preparing) return;
  reset();
  film.kinematic = true;
  film.camera = applyCamera;
  trailer.active = true;
  trailer.done = false;
}

export async function playStarkTrailer() {
  await prepareTrailer();
  startTrailer();
}

/** Ends it (or abandons it) and puts the game back as it was. */
export function stopTrailer() {
  if (!trailer.active && !trailer.preparing) return;
  trailer.preparing = false;
  if (seq.active) {
    // Finish the docking first (its last step hands back the camera); then restore.
    skipSeq();
    st.exiting = true;
    trailer.active = true;
    return;
  }
  restore();
}

function restore() {
  trailer.active = false;
  trailer.preparing = false;
  resetFilm();
  starkDoor.hold = null;
  window.removeEventListener("keydown", onKey, true);
  clean(false);
  const s = st.saved;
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
  st.saved = null;
}

/** One frame of the trailer (called first thing in the game loop). */
export function stepTrailer(rawDt: number) {
  quietInput();
  if (trailer.preparing) {
    flyTo(0, 0);
    flightCamera(0);
    return;
  }
  if (!trailer.active) return;
  if (st.exiting) {
    if (!seq.active) restore();
    return;
  }
  if (trailer.done) {
    restore();
    return;
  }
  const dt = Math.min(rawDt, 0.05);
  trailer.t += dt;

  if (st.touch < 0) {
    // Scenes 1–6: the flight.
    const rate = flightRate(st.s);
    film.timeScale = rate;
    const dW = dt * rate;
    st.s = Math.min(PATH_LENGTH, st.s + speedAt(st.s) * dW);
    flyTo(st.s, dW);
    flightCamera(st.s);
    trailer.scene = st.s < ptS(4) ? 1 : st.s < ptS(10) ? 2 : st.s < ptS(19) ? 3 : st.s < ptS(23) ? 4 : st.s < ptS(29) ? 5 : 6;
    if (!st.rolled && st.s > ptS(13) - 6) {
      st.rolled = true;
      Object.assign(rt.stunt, { kind: 3, t: 0, dur: 0.75 });
    }
    if (st.s >= PATH_LENGTH - 1e-3) {
      st.touch = 0;
      rt.mode = "ground";
      rt.grounded = true;
      rt.vel.set(0, 0, 0);
    }
    return;
  }

  if (st.walk < 0 && !seq.active && st.touch < 0.45) {
    // Touchdown: knees give a little, he stands, and the pad takes over.
    st.touch += dt * film.timeScale!;
    film.pose = { iron: { crouch: 0.45 * Math.sin(Math.PI * clamp01(st.touch / 0.45)) }, rate: 12 };
    rt.vel.set(0, 0, 0);
    flightCamera(st.s);
    if (st.touch >= 0.45) {
      film.pose = null;
      film.kinematic = false;
      film.timeScale = 1;
      film.camera = null;
      if (!startSeq("iron-dock")) {
        // Shouldn't happen; go straight to the walk rather than stall.
        st.walk = 0;
      }
      trailer.scene = 7;
    }
    return;
  }

  if (seq.active) {
    // Scene 7: the docking, the game's own sequence and camera.
    film.seqRate = dockRamp(seq.t);
    return;
  }

  // Scene 8: out of the armour, the walk in.
  if (st.walk < 0) {
    st.walk = 0;
    st.walkD = 0;
    st.walkFrom.copy(rt.pos);
    st.yaw = rt.yaw;
    film.seqRate = 1;
    film.kinematic = true;
    film.timeScale = 1;
    film.camera = applyCamera;
    trailer.scene = 8;
  }
  if (stepWalk(dt)) trailer.done = true;
}
