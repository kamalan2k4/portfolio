import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { type PerspectiveCamera, Vector3 } from "three";
import type { DistrictId } from "@/content/types";
import { useWorld } from "@/world/store";
import { player } from "@/world/input";
import { cityPlacement } from "./city/CityDistricts";
import { collide, ISLAND_X, ISLAND_Z, onIsland, raycastBuildings, SKY_LIMIT, supportBelow, surfaceBelow } from "./city/layout";
import { beam, body, explode, fx, stepFx } from "./fx";
import type { HeroId } from "./heroes";
import { attachDesktopInput, pad, takeTap } from "./input";
import { GESTURES, isGesturing, ROLL_KIND } from "./human/humanPoses";
import { sfx, slowmoAudio, stopMix, updateMix } from "./audio";
import { rt, useGame } from "./state";
import { cars, heading, hitCars, hitCarsAlong, isBike, nearestCar, park, stepCars } from "./vehicles";
import { destinations } from "@/content/destinations";
import { landingCamera, stepLanding } from "./landing";
import { reducedMotion as suitMotion, stepSuitSwap, suitSwap } from "./suits";
import { seq, seqCamera, stepSeq } from "./suitup/seq";

const UP = new Vector3(0, 1, 0);
const v1 = new Vector3();
const v2 = new Vector3();
const camF = new Vector3();
const camR = new Vector3();
const look = new Vector3();
const camPos = new Vector3();
const target = new Vector3();

const G = 30;
const RADIUS = 0.45;
const HEIGHT = 1.8;

type Stats = { run: number; sprint: number; jump: number };
const STATS: Record<HeroId, Stats> = {
  spiderman: { run: 11, sprint: 21, jump: 15 },
  ironman: { run: 6, sprint: 10, jump: 8 },
  // Walks with a swagger; Shift to really run.
  human: { run: 3.6, sprint: 9, jump: 7.5 },
};

const randomStunt = (dur = 0.7) => {
  rt.stunt.kind = Math.floor(Math.random() * 4);
  rt.stunt.t = 0;
  rt.stunt.dur = dur;
  sfx.whoosh(0.8);
};

const stunt = (kind: number, dur: number) => {
  rt.stunt.kind = kind;
  rt.stunt.t = 0;
  rt.stunt.dur = dur;
};

let reducedMotion = false;
export const setReducedMotion = (on: boolean) => {
  reducedMotion = on;
  suitMotion.on = on;
};

/**
 * Cinematic slow motion: time drops to a crawl while the camera sweeps 360° around the hero.
 * Auto-triggered moments respect a longer cooldown than the stunt key, so it stays special.
 */
function cinematic(manual: boolean) {
  if (reducedMotion || rt.cine.t < 1 || rt.cine.cool > 0) return;
  rt.cine.t = 0;
  rt.cine.dur = 2.2;
  rt.cine.yaw0 = rt.camYaw;
  rt.cine.cool = manual ? 2.6 : 8;
  useGame.getState().set({ cinematic: true });
  slowmoAudio(true);
}

/** Q: each hero's signature stunt, framed by a cinematic. */
function signatureStunt(hero: HeroId) {
  const fwdX = -Math.sin(rt.yaw);
  const fwdZ = -Math.cos(rt.yaw);
  if (hero === "spiderman") {
    if (rt.mode === "swing" || rt.mode === "air" || rt.mode === "zip") {
      // Corkscrew out of the swing, with a kick of lift.
      rt.mode = "air";
      rt.vel.y = Math.max(rt.vel.y, 0) + 9;
      stunt(3, 1.0);
    } else if (rt.mode === "ground" || rt.mode === "wall") {
      // Standing backflip, high.
      rt.mode = "air";
      rt.grounded = false;
      rt.vel.set(-fwdX * 2, 14, -fwdZ * 2);
      stunt(1, 0.95);
    } else return;
    sfx.thwip();
  } else if (hero === "ironman") {
    if (rt.mode !== "fly") {
      rt.mode = "fly";
      rt.grounded = false;
      rt.vel.set(0, 16, 0);
      stunt(2, 1.1);
    } else {
      // Barrel roll with an afterburner punch.
      rt.vel.x += fwdX * 30;
      rt.vel.z += fwdZ * 30;
      stunt(3, 0.9);
    }
    sfx.repulsor();
  } else {
    if (rt.mode !== "ground") return;
    // Running front flip.
    rt.mode = "air";
    rt.grounded = false;
    rt.vel.x += fwdX * 3;
    rt.vel.z += fwdZ * 3;
    rt.vel.y = 9;
    stunt(0, 0.85);
  }
  sfx.whoosh(1.2);
  cinematic(true);
}

/** Finds a web anchor on a building ahead of and above the hero. */
function findAnchor(out: Vector3) {
  const origin = v1.copy(rt.pos).addScaledVector(UP, 1.5);
  for (const side of [0, 0.45, -0.45, 0.9, -0.9]) {
    const yaw = rt.camYaw + side;
    const d = v2.set(-Math.sin(yaw), 1.15, -Math.cos(yaw)).normalize();
    const hit = raycastBuildings(origin.x, origin.y, origin.z, d.x, d.y, d.z, 85);
    if (hit && hit.normal[1] < 0.5 && hit.point[1] > rt.pos.y + 5) {
      out.set(...hit.point);
      return true;
    }
  }
  // Open sky: anchor high ahead anyway, so swinging never dead-ends (it's a game).
  if (rt.pos.y < 140) {
    out.copy(rt.pos).add(v2.set(-Math.sin(rt.camYaw) * 20, 28, -Math.cos(rt.camYaw) * 20));
    return true;
  }
  return false;
}

function land(impact: number, hero?: HeroId) {
  const wasFlying = rt.mode === "fly";
  rt.grounded = true;
  rt.jumps = 0;
  if (rt.mode !== "drive") rt.mode = "ground";
  if (impact > 5) sfx.land(impact / (hero === "ironman" ? 18 : 26));
  // Iron Man's superhero landing: a hard, fast touchdown from flight.
  if (hero === "ironman" && wasFlying && impact > 16) {
    rt.landing = 1;
    explode(v1.copy(rt.pos).setY(rt.pos.y + 0.1), 0.5);
    cinematic(false);
  }
  if (impact > 20) {
    rt.landing = 1;
    rt.shake = Math.max(rt.shake, Math.min(1, impact / 40));
    if (impact > 32) explode(v1.copy(rt.pos).setY(rt.pos.y + 0.1), 0.35);
  }
}

/** Ledges up to this height are stepped onto; anything taller is a wall. */
const STEP = 0.6;
/** No sub-step moves further than this, so fast falls can't sink through a roof. */
const MAX_TRAVEL = 0.2;

/**
 * Character controller: sub-stepped, vertical first. Each sub-step
 *  1. moves vertically and lands on the highest surface that was below the feet *before* the
 *     move (so a fast fall onto a roof stops on the roof, at any height);
 *  2. moves horizontally and pushes out of walls with the capsule raised by STEP (so ledges
 *     below the knee are stepped onto, not walked into);
 *  3. keeps a grounded character on the ground over small drops, and lets it fall only once the
 *     footprint has really left the surface (a roof edge).
 */
function moveAndCollide(dt: number, hero: HeroId) {
  const travel = rt.vel.length() * dt;
  const n = Math.min(16, Math.max(1, Math.ceil(travel / MAX_TRAVEL)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const mode = rt.mode;
    subStep(h, hero);
    // Wall-crawl takes over from its own step; stop integrating this frame's leftover motion.
    if (rt.mode === "wall" && mode !== "wall") break;
  }
  // Ground heroes stay on the island; flyers stay in the sky dome.
  if (rt.mode !== "fly" && !onIsland(rt.pos.x, rt.pos.z)) {
    rt.pos.x = Math.max(-ISLAND_X + 1.2, Math.min(ISLAND_X - 1.2, rt.pos.x));
    rt.pos.z = Math.max(-ISLAND_Z + 1.2, Math.min(ISLAND_Z - 1.2, rt.pos.z));
  }
  const r = Math.hypot(rt.pos.x, rt.pos.z);
  if (r > SKY_LIMIT) rt.pos.multiplyScalar(SKY_LIMIT / r);
  rt.pos.y = Math.min(rt.pos.y, 420);
}

function subStep(h: number, hero: HeroId) {
  const prevY = rt.pos.y;
  const wasGrounded = rt.mode === "ground";

  // 1. Vertical.
  rt.pos.y += rt.vel.y * h;
  const floor = supportBelow(rt.pos.x, rt.pos.z, Math.max(prevY, rt.pos.y), STEP);
  if (rt.pos.y <= floor) {
    const impact = -rt.vel.y;
    rt.pos.y = floor;
    if (rt.vel.y < 0) rt.vel.y = 0;
    if (rt.mode === "fly") {
      // Iron Man touches down when he means to (descending, or slowly); otherwise he skims.
      if (pad.down || (impact > 1.5 && Math.hypot(rt.vel.x, rt.vel.z) < 10) || rt.vel.length() < 4) land(impact, hero);
    } else if (rt.mode !== "ground") land(impact, hero);
  }

  // 2. Horizontal, with the capsule raised by STEP so knee-high ledges are stepped onto.
  rt.pos.x += rt.vel.x * h;
  rt.pos.z += rt.vel.z * h;
  const c = collide(rt.pos.x, rt.pos.y + STEP, rt.pos.z, RADIUS, HEIGHT - STEP);
  if (c.hit) {
    rt.pos.x = c.x;
    rt.pos.z = c.z;
    const into = rt.vel.x * c.nx + rt.vel.z * c.nz;
    if (into < 0) {
      if (hero === "ironman" && rt.mode === "fly" && -into > 22) explode(v1.copy(rt.pos).addScaledVector(UP, 1), Math.min(1.2, -into / 40));
      rt.vel.x -= c.nx * into;
      rt.vel.z -= c.nz * into;
    }
    // The human vaults onto anything up to chest height he runs into.
    if (hero === "human" && rt.mode === "ground" && Math.hypot(rt.vel.x, rt.vel.z) > 2) {
      const top = surfaceBelow(rt.pos.x - c.nx * 0.7, rt.pos.z - c.nz * 0.7, rt.pos.y + 1.7);
      if (top > rt.pos.y + 0.25 && top <= rt.pos.y + 1.7) {
        rt.vel.y = Math.sqrt(2 * G * (top - rt.pos.y + 0.35));
        rt.vel.x -= c.nx * 2.5;
        rt.vel.z -= c.nz * 2.5;
        rt.mode = "air";
        rt.grounded = false;
        rt.stunt.kind = 4;
        rt.stunt.t = 0;
        rt.stunt.dur = 0.5;
      }
    }
    // Spider-Man sticks to walls he hits in the air (or runs into while sprinting).
    if (hero === "spiderman" && (rt.mode === "air" || rt.mode === "swing" || rt.mode === "zip" || (rt.mode === "ground" && pad.sprint && pad.move.y > 0))) {
      rt.mode = "wall";
      rt.wallNormal.set(c.nx, 0, c.nz);
      rt.vel.set(0, 0, 0);
      rt.yaw = Math.atan2(c.nx, c.nz);
      return;
    }
  }

  // 3. Stepping up, staying grounded, and leaving the surface.
  const under = supportBelow(rt.pos.x, rt.pos.z, rt.pos.y, STEP);
  if (rt.pos.y < under) {
    // Walked onto a step.
    rt.pos.y = under;
    if (rt.vel.y < 0) rt.vel.y = 0;
  } else if (wasGrounded && rt.mode === "ground") {
    const gap = rt.pos.y - under;
    if (gap <= 0.45 && rt.vel.y <= 0) rt.pos.y = under; // a kerb or a small drop: stay on your feet
    else if (gap > 0.05) {
      // The footprint left the surface: a real edge.
      rt.mode = "air";
      rt.grounded = false;
    }
  }
}

/** Desired horizontal velocity from the stick, relative to the camera. */
function wish(speed: number, out: Vector3) {
  out.set(0, 0, 0).addScaledVector(camF, pad.move.y).addScaledVector(camR, pad.move.x);
  const l = out.length();
  if (l > 1) out.divideScalar(l);
  return out.multiplyScalar(speed);
}

function faceToward(dx: number, dz: number, rate: number, dt: number) {
  if (dx * dx + dz * dz < 1e-4) return;
  const goal = Math.atan2(-dx, -dz);
  const diff = Math.atan2(Math.sin(goal - rt.yaw), Math.cos(goal - rt.yaw));
  rt.yaw += diff * Math.min(1, rate * dt);
}

function onFootStep(dt: number, hero: HeroId) {
  const s = STATS[hero];
  const speed = pad.sprint ? s.sprint : s.run;
  const w = wish(speed, v1);
  const accel = rt.mode === "ground" ? 14 : 3;
  rt.vel.x += (w.x - rt.vel.x) * Math.min(1, accel * dt);
  rt.vel.z += (w.z - rt.vel.z) * Math.min(1, accel * dt);
  if (w.lengthSq() > 0.01) faceToward(w.x, w.z, rt.mode === "ground" ? 12 : 5, dt);
  rt.vel.y -= G * dt;
  if (takeTap("jump")) {
    if (rt.mode === "ground") {
      rt.vel.y = s.jump * (pad.sprint ? 1.12 : 1);
      rt.mode = "air";
      rt.grounded = false;
      rt.jumps = 1;
      sfx.jump();
      if (hero === "ironman") {
        // Iron Man takes off instead of jumping.
        rt.mode = "fly";
        rt.vel.y = 12;
      }
    } else if (hero === "ironman") {
      rt.mode = "fly";
    }
  }
}

function swingStep(dt: number) {
  rt.vel.y -= G * dt;
  rt.vel.addScaledVector(wish(16, v1), dt);
  rt.vel.multiplyScalar(1 - 0.05 * dt);
  rt.ropeLength = Math.max(7, rt.ropeLength - 2.5 * dt);
  faceToward(rt.vel.x, rt.vel.z, 6, dt);
  // Rope constraint (applied after integration in the caller).
  if (!pad.jumpHeld || rt.pos.y > rt.anchor.y - 1.5) {
    // Release: carry the momentum, add a lift, throw a trick.
    rt.mode = "air";
    rt.vel.y = Math.max(rt.vel.y, 0) + 7;
    rt.vel.multiplyScalar(1.08);
    randomStunt();
    if (rt.vel.length() > 26 && Math.random() < 0.45) cinematic(false);
  }
}

function constrainRope() {
  v1.subVectors(rt.pos, rt.anchor);
  const len = v1.length();
  if (len > rt.ropeLength) {
    v1.divideScalar(len);
    rt.pos.copy(rt.anchor).addScaledVector(v1, rt.ropeLength);
    const radial = rt.vel.dot(v1);
    if (radial > 0) rt.vel.addScaledVector(v1, -radial);
  }
}

function flyStep(dt: number) {
  const boost = pad.sprint;
  const speed = boost ? 78 : 26;
  // Fly where the camera looks; strafe and climb on top.
  v1.set(0, 0, 0).addScaledVector(look, pad.move.y).addScaledVector(camR, pad.move.x * 0.8);
  v1.y += (pad.up ? 1 : 0) - (pad.down ? 1 : 0);
  if (v1.lengthSq() > 1) v1.normalize();
  v1.multiplyScalar(speed);
  const rate = boost ? 1.6 : 2.6;
  rt.vel.lerp(v1, Math.min(1, rate * dt));
  // Gentle hover bob when idle.
  if (v1.lengthSq() < 0.01) rt.vel.y += Math.sin(rt.clock * 2) * 0.15 * dt;
  if (Math.hypot(rt.vel.x, rt.vel.z) > 3) faceToward(rt.vel.x, rt.vel.z, 4, dt);
  else faceToward(-Math.sin(rt.camYaw), -Math.cos(rt.camYaw), 4, dt);
  // Ram: anything destructible in the way breaks, harder the faster he goes.
  const sp = rt.vel.length();
  if (sp > 25) {
    for (const p of hitCars(v2.copy(rt.pos).addScaledVector(UP, 1), 2.6, sp * 0.8)) explode(p, Math.min(1.5, sp / 50));
  }
  // Land by descending onto a surface.
  if (pad.down && rt.pos.y - surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y) < 0.4) land(Math.max(-rt.vel.y, rt.vel.length() * 0.6), "ironman");
}

function wallStep(dt: number) {
  const n = rt.wallNormal;
  // Climb with forward, shimmy sideways along the wall.
  const side = v1.set(n.z, 0, -n.x);
  rt.vel.set(0, pad.move.y * 9 * (pad.sprint ? 1.6 : 1), 0).addScaledVector(side, -pad.move.x * 6);
  rt.pos.addScaledVector(rt.vel, dt);
  // Stay pressed to the wall; if there is no wall any more, we reached the roof edge.
  rt.pos.addScaledVector(n, -0.08);
  const c = collide(rt.pos.x, rt.pos.y, rt.pos.z, RADIUS, HEIGHT);
  if (c.hit) {
    rt.pos.x = c.x;
    rt.pos.z = c.z;
  } else {
    rt.mode = "air";
    rt.vel.copy(n).multiplyScalar(-4).setY(9);
    randomStunt(0.6);
  }
  if (takeTap("jump")) {
    rt.mode = "air";
    rt.vel.copy(n).multiplyScalar(11).setY(11);
    rt.yaw = Math.atan2(-n.x, -n.z) + Math.PI;
    randomStunt();
  }
  const floor = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
  if (rt.pos.y <= floor && pad.move.y < 0) {
    rt.pos.y = floor;
    land(0);
  }
}

function zipStep(dt: number) {
  v1.subVectors(rt.zipTarget, rt.pos);
  const d = v1.length();
  rt.vel.copy(v1.divideScalar(Math.max(d, 1e-3))).multiplyScalar(58);
  faceToward(rt.vel.x, rt.vel.z, 10, dt);
  if (d < 2.2) {
    // Vault off the point.
    rt.mode = "air";
    rt.vel.multiplyScalar(0.25).setY(11);
    randomStunt();
  }
}

/** Physics rate: every movement mode integrates in steps of this size. */
const FIXED = 1 / 120;

/** One fixed physics step for the current movement mode. */
function physicsStep(h: number, hero: HeroId) {
  switch (rt.mode) {
    case "ground":
    case "air":
      onFootStep(h, hero);
      if (hero === "spiderman" && rt.mode === "air" && pad.jumpHeld && rt.vel.y < 4 && findAnchor(rt.anchor)) {
        rt.mode = "swing";
        rt.ropeLength = rt.pos.distanceTo(rt.anchor) * 0.92;
        sfx.thwip();
      }
      moveAndCollide(h, hero);
      break;
    case "swing":
      swingStep(h);
      moveAndCollide(h, hero);
      if (rt.mode === "swing") constrainRope();
      break;
    case "zip":
      zipStep(h);
      moveAndCollide(h, hero);
      break;
    case "wall":
      wallStep(h);
      break;
    case "fly":
      flyStep(h);
      moveAndCollide(h, hero);
      break;
    case "drive": {
      const c = cars[rt.car];
      if (c) {
        rt.pos.set(c.x, c.y, c.z);
        rt.yaw = c.yaw;
        rt.vel.copy(heading(c.yaw, v1)).multiplyScalar(c.speed);
      }
      break;
    }
  }
}

/** Point under the reticle (centre of the screen). */
function updateAim(camera: PerspectiveCamera) {
  camera.getWorldDirection(rt.aim);
  const hit = raycastBuildings(camera.position.x, camera.position.y, camera.position.z, rt.aim.x, rt.aim.y, rt.aim.z, 260);
  if (hit) rt.aimPoint.set(...hit.point);
  else rt.aimPoint.copy(camera.position).addScaledVector(rt.aim, 260);
}

let nextGesture = 0;

function attack(hero: HeroId, heavy: boolean) {
  if (hero === "human") {
    if (heavy) {
      // Dodge roll along the facing direction.
      if (rt.mode !== "ground" || (rt.attackKind === ROLL_KIND && rt.attackT < 0.6)) return;
      rt.vel.x += -Math.sin(rt.yaw) * 9;
      rt.vel.z += -Math.cos(rt.yaw) * 9;
      rt.stunt.kind = 0;
      rt.stunt.t = 0;
      rt.stunt.dur = 0.6;
      rt.attackKind = ROLL_KIND;
      rt.attackT = 0;
      sfx.whoosh(0.6);
    } else if (!isGesturing(rt.attackKind, rt.attackT)) {
      // Cycle through the signature moves.
      rt.attackKind = nextGesture;
      rt.attackT = 0;
      sfx.gesture();
      nextGesture = (nextGesture + 1) % GESTURES.length;
    }
    return;
  }
  if (hero === "ironman") {
    const from = heavy ? v1.copy(body.chest) : v1.copy(body.rightHand);
    if (!body.ready) from.copy(rt.pos).addScaledVector(UP, 1.4);
    beam(from, rt.aimPoint, heavy);
    if (heavy) sfx.unibeam();
    else sfx.repulsor();
    // Beams punch through every car along their path.
    for (const p of hitCarsAlong(from, rt.aimPoint, heavy ? 3.5 : 1.8, heavy ? 30 : 16)) explode(p, heavy ? 1.4 : 0.9);
    // Surface impacts are sparks; cars get the big blasts (above).
    explode(v2.copy(rt.aimPoint), heavy ? 0.45 : 0.15);
    rt.attackT = 0;
    rt.attackKind = heavy ? 1 : 0;
    if (heavy) rt.shake = Math.max(rt.shake, 0.6);
  } else if (hero === "spiderman" && rt.aimPoint.distanceTo(rt.pos) > 4) {
    rt.mode = "zip";
    sfx.thwip();
    rt.zipTarget.copy(rt.aimPoint).addScaledVector(rt.aim, -1.2);
    rt.grounded = false;
  }
}

/** Gameplay loop: input → hero physics/abilities → cars/effects → cinematic camera. */
export function HeroController() {
  const gl = useThree((s) => s.gl);
  const nearCarRef = useRef(false);
  const fireCooldown = useRef(0);
  const stepAcc = useRef(0);
  const physicsAcc = useRef(0);
  useEffect(() => stopMix, []);

  useEffect(() => attachDesktopInput(gl.domElement, () => useGame.getState().phase === "play" && useGame.getState().suitUi === "none" && !seq.active && useWorld.getState().overlay === "none"), [gl]);
  useEffect(() => {
    const onLock = () => useGame.getState().set({ locked: document.pointerLockElement === gl.domElement });
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, [gl]);

  useFrame((state, rawDt) => {
    const game = useGame.getState();
    const camera = state.camera as PerspectiveCamera;
    stepSeq(rawDt);
    const playing = game.phase === "play" && game.suitUi === "none" && !suitSwap.active && !seq.active && useWorld.getState().overlay === "none";
    stepSuitSwap(Math.min(rawDt, 0.05));
    if (takeTap("slowmo")) {
      game.toggleSlowmo();
      slowmoAudio(!game.slowmo);
    }
    // Cinematics run in real time; the world crawls underneath.
    rt.cine.cool = Math.max(0, rt.cine.cool - rawDt);
    if (rt.cine.t < 1) {
      rt.cine.t = Math.min(1, rt.cine.t + Math.min(rawDt, 0.05) / rt.cine.dur);
      if (rt.cine.t >= 1) {
        game.set({ cinematic: false });
        if (!useGame.getState().slowmo) slowmoAudio(false);
      }
    }
    const arriving = game.phase === "landing";
    const goalScale = rt.cine.t < 1 ? 0.18 : game.slowmo ? 0.28 : 1;
    rt.timeScale += (goalScale - rt.timeScale) * Math.min(1, rawDt * 8);
    // The arrival drives the hero and the clock itself.
    const dt = arriving ? stepLanding(rawDt) : Math.min(rawDt, 0.05) * rt.timeScale;
    if (arriving) rt.timeScale = dt / Math.max(1e-4, Math.min(rawDt, 0.05));
    rt.clock += dt;
    const hero = game.hero;

    // --- look ---
    const sens = 0.0026;
    rt.camYaw -= pad.look.x * sens;
    rt.camPitch = Math.max(-1.25, Math.min(0.9, rt.camPitch - pad.look.y * sens));
    const looked = pad.look.x !== 0 || pad.look.y !== 0;
    pad.look.x = pad.look.y = 0;
    rt.lookIdle = looked ? 0 : rt.lookIdle + rawDt;
    camF.set(-Math.sin(rt.camYaw), 0, -Math.cos(rt.camYaw));
    camR.set(-camF.z, 0, camF.x);
    look.set(-Math.sin(rt.camYaw) * Math.cos(rt.camPitch), Math.sin(rt.camPitch), -Math.cos(rt.camYaw) * Math.cos(rt.camPitch));

    if (playing) {
      // --- vehicles: enter / leave ---
      const near = rt.mode !== "drive" ? nearestCar(rt.pos, 9) : -1;
      if ((near >= 0) !== nearCarRef.current) {
        nearCarRef.current = near >= 0;
        game.set({ nearCar: near >= 0 });
      }
      const vi = rt.mode === "drive" ? rt.car : near;
      const vehicle = vi >= 0 && cars[vi] ? (isBike(cars[vi]) ? "bike" : "car") : null;
      if (vehicle !== game.vehicle) game.set({ vehicle });
      if (takeTap("car")) {
        if (rt.mode === "drive" && rt.car >= 0) {
          const c = cars[rt.car];
          park(c);
          rt.mode = "ground";
          rt.car = -1;
          heading(c.yaw + Math.PI / 2, v1);
          rt.pos.set(c.x + v1.x * 2, c.y, c.z + v1.z * 2);
          rt.vel.set(0, 0, 0);
          sfx.door();
        } else if (near >= 0) {
          rt.car = near;
          cars[near].state = "player";
          rt.mode = "drive";
          rt.camYaw = cars[near].yaw;
          sfx.door();
        }
      }

      // --- abilities ---
      fireCooldown.current -= dt;
      const autoFire = hero === "ironman" && pad.fireHeld && fireCooldown.current <= 0;
      if (rt.mode !== "drive") {
        if (takeTap("fire") || autoFire) {
          attack(hero, false);
          fireCooldown.current = 0.16;
        }
        if (takeTap("alt")) attack(hero, true);
      } else {
        takeTap("fire");
        takeTap("alt");
      }
      rt.attackT += dt;
      if (takeTap("stunt") && rt.mode !== "drive") signatureStunt(hero);
      if (takeTap("horn") && rt.mode === "drive") sfx.horn();

      // --- movement: fixed 120 Hz steps, so it plays the same at any frame rate ---
      physicsAcc.current = Math.min(physicsAcc.current + dt, FIXED * 10);
      while (physicsAcc.current >= FIXED) {
        physicsAcc.current -= FIXED;
        physicsStep(FIXED, hero);
      }
      if (takeTap("interact")) {
        const n = game.nearby;
        if (n) useWorld.getState().openPanel(n);
      }
    } else {
      // Keep taps from piling up while paused.
      takeTap("jump");
      takeTap("fire");
      takeTap("alt");
      takeTap("car");
      takeTap("interact");
      takeTap("stunt");
      takeTap("horn");
    }

    rt.stunt.t = Math.min(1, rt.stunt.t + dt / rt.stunt.dur);
    rt.landing = Math.max(0, rt.landing - dt * 1.6);
    fx.web.on = rt.mode === "swing" || rt.mode === "zip";
    fx.web.to.copy(rt.mode === "swing" ? rt.anchor : rt.zipTarget);
    stepCars(dt, rt.pos, rt.mode === "drive" && playing ? { throttle: pad.move.y, steer: pad.move.x, brake: pad.jumpHeld, boost: pad.sprint } : null, (p, power) => explode(p, power));
    stepFx(dt);
    rt.speed = rt.vel.length();

    // --- sound: footsteps, then the continuous mix ---
    if (rt.mode === "ground" && playing) {
      const h = Math.hypot(rt.vel.x, rt.vel.z);
      stepAcc.current += h * dt;
      const stride = hero === "ironman" ? 1.5 : hero === "human" ? (h < 4.5 ? 0.8 : 1.25) : 1.6;
      if (stepAcc.current > stride) {
        stepAcc.current = 0;
        sfx.step(hero === "ironman");
      }
    }
    const car = rt.mode === "drive" ? cars[rt.car] : null;
    const honker = nearestCar(rt.pos, 45, new Set(rt.car >= 0 ? [rt.car] : []), ["drive"]);
    updateMix({
      thrust: fx.thrust,
      driving: Boolean(car) && playing,
      bike: Boolean(car && isBike(car)),
      carSpeed: car?.speed ?? 0,
      throttle: pad.move.y,
      steer: pad.move.x,
      dt: rawDt,
      nearbyCar: honker >= 0 ? v2.set(cars[honker].x, cars[honker].y + 1, cars[honker].z) : null,
    });

    // Share position with the portfolio HUD (labels, map, district loading).
    player.x = rt.pos.x;
    player.z = rt.pos.z;
    player.yaw = rt.yaw;

    // --- nearby district (E to open) ---
    let nearby: DistrictId | null = null;
    for (const d of destinations) {
      // Near a district's entrance (or anywhere on its roof terrace, for heroes up high).
      const [x, z] = cityPlacement(d.id).viewpoint;
      if (Math.hypot(rt.pos.x - x, rt.pos.z - z) < 16 && rt.pos.y < 30) nearby = d.id;
    }
    if (nearby !== game.nearby) game.set({ nearby });
    if (rt.mode !== game.mode) game.set({ mode: rt.mode });

    // --- cinematic camera ---
    updateCamera(camera, rawDt, game.phase, hero, game.suitUi === "selector");
    if (playing) updateAim(camera);
  });

  return null;
}

const camState = { pos: new Vector3(0, 6, 30), fov: 62, roll: 0, orbit: 0 };

function updateCamera(camera: PerspectiveCamera, dt: number, phase: string, hero: HeroId, selecting = false) {
  const speed = rt.vel.length();
  if (phase !== "play" && phase !== "landing") {
    // Showcase / intro: slow orbit around the hero, low and heroic.
    camState.orbit += dt * (phase === "intro" ? 0.55 : 0.25);
    const r = phase === "intro" ? 4.2 + camState.orbit * 0.25 : 4.6;
    target.copy(rt.pos).addScaledVector(UP, 1.15);
    camPos.set(rt.pos.x + Math.sin(rt.yaw + Math.PI + camState.orbit) * r, rt.pos.y + 1.1 + Math.sin(camState.orbit * 0.6) * 0.3, rt.pos.z + Math.cos(rt.yaw + Math.PI + camState.orbit) * r);
    camState.pos.lerp(camPos, 1 - Math.exp(-dt * 3));
    camera.position.copy(camState.pos);
    camera.lookAt(target);
    camera.fov += (50 - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
    return;
  }
  camState.orbit = 0;
  if (seq.active) {
    seqCamera(camera, dt);
    camState.pos.copy(camera.position);
    camState.roll = 0;
    return;
  }
  if (selecting || suitSwap.active) {
    // The suit selector: in front of the hero, the suit hologram at his right (screen left of the panel).
    const fx = -Math.sin(rt.yaw);
    const fz = -Math.cos(rt.yaw);
    const rx = Math.cos(rt.yaw);
    const rz = -Math.sin(rt.yaw);
    const side = selecting ? 1 : 0;
    // Hero and hologram (2.1 m to his right) both sit left of centre, clear of the panel.
    target.set(rt.pos.x + rx * 0.25 * side, rt.pos.y + 1.1, rt.pos.z + rz * 0.25 * side);
    camPos.set(rt.pos.x + rx * 1.05 * side + fx * (selecting ? 5.6 : 3.6), rt.pos.y + 1.4, rt.pos.z + rz * 1.05 * side + fz * (selecting ? 5.6 : 3.6));
    camState.pos.lerp(camPos, 1 - Math.exp(-dt * 4));
    camera.position.copy(camState.pos);
    camera.lookAt(target);
    camera.fov += (46 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }
  if (phase === "landing") {
    const { fov, rate } = landingCamera(camPos, target);
    camState.pos.lerp(camPos, 1 - Math.exp(-dt * rate));
    camera.position.copy(camState.pos);
    if (rt.shake > 0) {
      const s = rt.shake * 0.3;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      rt.shake = Math.max(0, rt.shake - dt * 1.5);
    }
    camera.lookAt(target);
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
    return;
  }
  if (rt.cine.t < 1) {
    // 360° slow-motion sweep around the hero, low and close, easing in and out.
    const e = rt.cine.t < 0.5 ? 2 * rt.cine.t * rt.cine.t : 1 - (-2 * rt.cine.t + 2) ** 2 / 2;
    const a = rt.cine.yaw0 + Math.PI * 2 * e;
    const r = 4.6 - Math.sin(rt.cine.t * Math.PI) * 1.2;
    target.copy(rt.pos).addScaledVector(UP, 1.1);
    camPos.set(target.x + Math.sin(a) * r, target.y + 0.4 + Math.sin(rt.cine.t * Math.PI) * 0.8, target.z + Math.cos(a) * r);
    camPos.y = Math.max(camPos.y, surfaceBelow(camPos.x, camPos.z, camPos.y) + 0.3);
    camState.pos.lerp(camPos, 1 - Math.exp(-dt * 10));
    camera.position.copy(camState.pos);
    camera.lookAt(target);
    camera.fov += (48 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }
  // Auto-follow behind the direction of travel when the player isn't steering the camera.
  const moving = Math.hypot(rt.vel.x, rt.vel.z) > 6;
  if (rt.lookIdle > 1.2 && moving && (rt.mode === "swing" || rt.mode === "fly" || rt.mode === "drive" || rt.mode === "zip")) {
    const goal = Math.atan2(-rt.vel.x, -rt.vel.z);
    const diff = Math.atan2(Math.sin(goal - rt.camYaw), Math.cos(goal - rt.camYaw));
    rt.camYaw += diff * Math.min(1, dt * 1.5);
  }
  const riding = rt.mode === "drive" && rt.car >= 0 && isBike(cars[rt.car]);
  const baseDist = riding ? 5.6 : rt.mode === "drive" ? 8.5 : rt.mode === "fly" ? 6 + Math.min(6, speed * 0.06) : rt.mode === "swing" ? 7 : rt.mode === "wall" ? 6 : pad.sprint ? 5.2 : 4.4;
  const dist = baseDist * pad.zoom;
  const shoulder = (rt.mode === "fly" && speed > 30 ? 0 : rt.mode === "drive" ? 0 : 0.6) * Math.min(1, pad.zoom);
  target.copy(rt.pos).addScaledVector(UP, riding ? 1.45 : rt.mode === "drive" ? 1.6 : 1.55);
  camR.set(Math.cos(rt.camYaw), 0, -Math.sin(rt.camYaw));
  target.addScaledVector(camR, shoulder);
  look.set(-Math.sin(rt.camYaw) * Math.cos(rt.camPitch), Math.sin(rt.camPitch), -Math.cos(rt.camYaw) * Math.cos(rt.camPitch));
  camPos.copy(target).addScaledVector(look, -dist);
  // Keep the camera out of walls.
  v1.subVectors(camPos, target);
  const len = v1.length();
  v1.divideScalar(len);
  const hit = raycastBuildings(target.x, target.y, target.z, v1.x, v1.y, v1.z, len);
  if (hit) camPos.copy(target).addScaledVector(v1, Math.max(0.6, hit.dist - 0.3));
  camPos.y = Math.max(camPos.y, surfaceBelow(camPos.x, camPos.z, camPos.y) + 0.3);
  camState.pos.lerp(camPos, 1 - Math.exp(-dt * (rt.mode === "fly" ? 9 : 14)));
  camera.position.copy(camState.pos);
  // Shake from impacts and landings.
  if (rt.shake > 0) {
    const s = rt.shake * 0.35;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
    rt.shake = Math.max(0, rt.shake - dt * 1.8);
  }
  camera.lookAt(v2.copy(target).addScaledVector(look, 10));
  // Dutch tilt while swinging; speed widens the lens.
  const lateral = rt.vel.x * Math.cos(rt.camYaw) - rt.vel.z * Math.sin(rt.camYaw);
  const roll = rt.mode === "swing" ? Math.max(-0.25, Math.min(0.25, lateral * 0.012)) : rt.mode === "fly" ? Math.max(-0.15, Math.min(0.15, lateral * 0.004)) : 0;
  camState.roll += (roll - camState.roll) * Math.min(1, dt * 3);
  camera.rotateZ(camState.roll);
  const fov = (rt.timeScale < 0.9 ? 55 : 62) + Math.min(24, speed * (hero === "ironman" ? 0.3 : 0.45));
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}
