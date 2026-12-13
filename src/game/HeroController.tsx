import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { type PerspectiveCamera, Vector3 } from "three";
import type { DistrictId } from "@/content/types";
import { useWorld } from "@/world/store";
import { player } from "@/world/input";
import { cityPlacement } from "./city/CityDistricts";
import { buildings, collide, ISLAND_X, ISLAND_Z, onIsland, raycastBuildings, SKY_LIMIT, supportBelow, surfaceBelow } from "./city/layout";
import { beam, body, explode, fx, stepFx } from "./fx";
import type { HeroId } from "./heroes";
import { attachDesktopInput, pad, takeTap } from "./input";
import { GESTURES, isGesturing, ROLL_KIND } from "./human/humanPoses";
import { sfx, slowmoAudio, stopMix, updateMix } from "./audio";
import { rt, useGame } from "./state";
import { cars, heading, hitCars, hitCarsAlong, isBike, nearestCar, park, stepCars } from "./vehicles";
import { destinations } from "@/content/destinations";
import { landingCamera, stepLanding } from "./landing";
import { reducedMotion as suitMotion, stepSuitSwap, stepTransform, suitSwap, transform } from "./suits";
import { seq, seqCamera, startSeq, stepSeq } from "./suitup/seq";
import { stepTrailer, trailer } from "./trailer/starkTrailer";
import { spiderTrailer, stepSpiderTrailer } from "./trailer/spiderTrailer";
import { film } from "./film";
import { enterDanger, fallTimeScale, goDown, impactSpeed, inDanger, LETHAL, rescue } from "./suitup/rescue";
import { HEROES } from "./heroes";
import { loadGltf } from "./rig/model";
import { onHelipad, PAD } from "./suitup/dock";
import { cancelShot, director, directorCamera, requestShot, stepDirector, stuntHooks } from "./stunts/director";
import { ctl, updateControls } from "./motion/adapters";
import { addHit, addRay, beginRays, diag } from "./debug/diag";
import { STUNT_FREQ, useMotionPrefs } from "./motion/prefs";
import { motion, stepMotion, takeShake } from "./motion/sensors";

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
diag.radius = RADIUS;
diag.height = HEIGHT;

type Stats = { run: number; sprint: number; jump: number };
const STATS: Record<HeroId, Stats> = {
  spiderman: { run: 11, sprint: 21, jump: 15 },
  ironman: { run: 6, sprint: 10, jump: 8 },
  // Walks with a swagger; Shift to really run.
  human: { run: 3.6, sprint: 9, jump: 7.5 },
};

const stunt = (kind: number, dur: number) => {
  rt.stunt.kind = kind;
  rt.stunt.t = 0;
  rt.stunt.dur = dur;
};

export const setReducedMotion = (on: boolean) => {
  suitMotion.on = on;
  // Reduced motion skips the stunt shots; the moves themselves still happen.
  director.disabled = on;
  if (on) cancelShot();
};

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
  requestShot("orbit", { manual: true });
}

/** Web reach and the useful anchor height band above the hand. */
const WEB_RANGE = 90;
const MIN_ABOVE = 6;
const anchorDir = new Vector3();
/** The search fan: yaw offsets (rad) and ray slopes (rise per metre) from shallow to steep. */
const SIDES = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8, 1.0, -1.0];
const RISES = [0.3, 0.5, 0.75, 1.05, 1.5, 2.2];
const hitP = new Vector3();

/**
 * Web targeting: fans rays ahead and above (towards where he's moving, or the camera when
 * slow) against the buildings, and scores every facade hit for height, distance, direction and
 * swing clearance. Only real building surfaces qualify: no sky, no ground, no roof tops (you
 * can't swing from a floor). Returns false when nothing suitable is in range; he then falls.
 */
function findAnchor(out: Vector3) {
  const origin = v1.copy(rt.pos).addScaledVector(UP, 1.5);
  const hs = Math.hypot(rt.vel.x, rt.vel.z);
  // Heading: where he's travelling, blended with where the camera looks.
  const moveYaw = Math.atan2(-rt.vel.x, -rt.vel.z);
  const camW = hs > 6 ? 0.35 : 1;
  // Blend the two forward vectors (forward = (-sin yaw, -cos yaw)), then back to a yaw.
  const bx = camW * -Math.sin(rt.camYaw) + (1 - camW) * -Math.sin(moveYaw);
  const bz = camW * -Math.cos(rt.camYaw) + (1 - camW) * -Math.cos(moveYaw);
  const baseYaw = Math.atan2(-bx, -bz);
  const fwdX = -Math.sin(baseYaw);
  const fwdZ = -Math.cos(baseYaw);
  const ground = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
  let best = -Infinity;
  if (diag.on) beginRays();
  for (const side of SIDES) {
    const yaw = baseYaw + side;
    for (const rise of RISES) {
      const d = anchorDir.set(-Math.sin(yaw), rise, -Math.cos(yaw)).normalize();
      const hit = raycastBuildings(origin.x, origin.y, origin.z, d.x, d.y, d.z, WEB_RANGE);
      if (diag.on) {
        const r = hit ? hit.dist : WEB_RANGE;
        addRay(origin.x, origin.y, origin.z, origin.x + d.x * r, origin.y + d.y * r, origin.z + d.z * r, false);
      }
      // Facades (and the undersides of overhangs) only.
      if (!hit || hit.normal[1] > 0.5) continue;
      hitP.set(...hit.point);
      if (hitP.y < 1) continue; // the ground plane
      const above = hitP.y - origin.y;
      if (above < MIN_ABOVE || hit.dist < 10) continue;
      // Clearance: the bottom of the arc must stay off the street.
      const rope = hit.dist * 0.97;
      const bottom = hitP.y - rope;
      const clear = bottom - ground;
      if (clear < 1.5) continue;
      // Prefer: 12–40 m above, 20–60 m away, ahead of the travel direction, not wildly sideways.
      const dx = hitP.x - origin.x;
      const dz = hitP.z - origin.z;
      const flat = Math.hypot(dx, dz) || 1;
      const forward = dx * fwdX + dz * fwdZ;
      const ahead = forward / flat;
      if (ahead < 0.15) continue; // never behind him
      // Far enough down the street that the arc carries him forward, not into the wall beside him.
      if (diag.on && diag.rays.length) {
        diag.rays[diag.rays.length - 1].ok = true;
        addHit(hitP);
      }
      const score = ahead * 2 + Math.min(forward, 36) / 10 - Math.abs(above - 24) / 12 - Math.abs(hit.dist - 42) / 25 - Math.abs(side - ctl.anchorBias) * 0.6 + Math.min(clear, 12) / 12;
      if (score > best) {
        best = score;
        out.copy(hitP);
      }
    }
  }
  return best > -Infinity;
}

/** Fires a web: attaches to a scored anchor, or flags "no anchor" and lets gravity win. */
function shootWeb(): boolean {
  if (rt.webCool > 0) return false;
  if (!findAnchor(rt.anchor)) {
    rt.webCool = 0.4;
    rt.webFail = 0.9;
    return false;
  }
  // Alternate hands: the one on the anchor's side, or swap from the last.
  const rightX = Math.cos(rt.yaw);
  const rightZ = -Math.sin(rt.yaw);
  const side = (rt.anchor.x - rt.pos.x) * rightX + (rt.anchor.z - rt.pos.z) * rightZ;
  rt.webHand = Math.abs(side) > 4 ? (side > 0 ? "right" : "left") : rt.webHand === "right" ? "left" : "right";
  rt.mode = "swing";
  rt.ropeLength = rt.pos.distanceTo(rt.anchor) * 0.97;
  rt.webShot = 0;
  rt.webCool = 0.25;
  rt.webT = 0;
  // Swings linked without touching down build a chain (for the release cinematic).
  rt.chain = rt.clock - rt.releasedAt < 1.6 ? rt.chain + 1 : 1;
  sfx.thwip();
  return true;
}

function land(impact: number, hero?: HeroId) {
  const wasFlying = rt.mode === "fly";
  // Kamalan, unsuited, from a height he can't survive: the end of the game.
  if (hero === "human" && impact > LETHAL && rt.mode !== "drive" && useGame.getState().phase === "play" && !seq.active) {
    rt.grounded = true;
    rt.jumps = 0;
    rt.mode = "ground";
    rt.landing = 0;
    explode(v1.copy(rt.pos).setY(rt.pos.y + 0.1), 0.3);
    goDown();
    return;
  }
  rt.grounded = true;
  rt.jumps = 0;
  if (rt.mode !== "drive") rt.mode = "ground";
  if (impact > 5) sfx.land(impact / (hero === "ironman" ? 18 : 26));
  // Iron Man's superhero landing: a hard, fast touchdown from flight.
  if (hero === "ironman" && wasFlying && impact > 16) {
    rt.landing = 1;
    // A restrained impact: dust and a ring, no crater.
    explode(v1.copy(rt.pos).setY(rt.pos.y + 0.1), 0.32);
  }
  rt.chain = 0;
  if (impact > 20) {
    rt.shake = Math.max(rt.shake, Math.min(1, impact / 40));
    if (impact > 32) explode(v1.copy(rt.pos).setY(rt.pos.y + 0.1), 0.35);
  }
  // Hard landings: fast ones roll out forward and keep running; slow ones plant a three-point
  // landing and hold it for a beat before he can move.
  const hs = Math.hypot(rt.vel.x, rt.vel.z);
  const hard = hero === "human" ? 15 : 20;
  if (impact > hard && hero !== "ironman") {
    if (hs > (hero === "human" ? 5 : 10)) {
      stunt(0, hero === "human" ? 0.7 : 0.55);
      rt.landing = 0;
      rt.vel.x *= 0.85;
      rt.vel.z *= 0.85;
    } else if (hero === "spiderman") {
      rt.landing = 1.4;
      rt.vel.x = rt.vel.z = 0;
    } else rt.landing = 1;
  } else if (impact > 20) rt.landing = 1;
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
    // Spider-Man sticks to walls he hits in the air (or runs into while sprinting), but only
    // fairly head-on: brushing a facade at speed slides along it and the swing carries on.
    const hs = Math.hypot(rt.vel.x, rt.vel.z); // along the wall (the into-wall part is gone)
    const headOn = into < 0 && -into > 0.6 * Math.hypot(hs, into);
    const sticky = hero === "spiderman" && (rt.mode === "air" || rt.mode === "swing" || rt.mode === "zip" || (rt.mode === "ground" && ctl.sprint && ctl.move.y > 0));
    // A glancing hit at speed on a tall wall: run along it.
    if (sticky && !headOn && hs >= 12 && wallTop(c.nx, c.nz) > rt.pos.y + 3) {
      rt.mode = "wallrun";
      rt.grounded = false;
      rt.wallNormal.set(c.nx, 0, c.nz);
      rt.wallRunT = 0;
      rt.vel.y = Math.min(8, Math.max(rt.vel.y, 3));
      sfx.whoosh(0.6);
      return;
    }
    if (sticky && (headOn || hs < 6)) {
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
  out.set(0, 0, 0).addScaledVector(camF, ctl.move.y).addScaledVector(camR, ctl.move.x);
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
  const speed = ctl.sprint ? s.sprint : s.run;
  const w = wish(speed, v1);
  // Planted in a hero landing: hold it for a beat before moving off.
  if (rt.mode === "ground" && rt.landing > 0.55) w.set(0, 0, 0);
  if (rt.mode === "ground") {
    rt.vel.x += (w.x - rt.vel.x) * Math.min(1, 14 * dt);
    rt.vel.z += (w.z - rt.vel.z) * Math.min(1, 14 * dt);
  } else {
    // Air control steers and can build up to run speed, but never brakes momentum he already
    // has (a swing exit or a long jump carries on).
    const before = Math.hypot(rt.vel.x, rt.vel.z);
    rt.vel.x += w.x * 3 * dt;
    rt.vel.z += w.z * 3 * dt;
    const after = Math.hypot(rt.vel.x, rt.vel.z);
    const cap = Math.max(before, speed);
    if (after > cap) {
      rt.vel.x *= cap / after;
      rt.vel.z *= cap / after;
    }
  }
  if (w.lengthSq() > 0.01) faceToward(w.x, w.z, rt.mode === "ground" ? 12 : 5, dt);
  rt.vel.y -= G * dt;
  if (takeTap("jump")) {
    if (rt.mode === "ground") {
      rt.vel.y = s.jump * (ctl.sprint ? 1.12 : 1);
      rt.mode = "air";
      rt.grounded = false;
      rt.jumps = 1;
      sfx.jump();
      if (hero === "ironman") {
        // Iron Man takes off instead of jumping; from a rooftop it can be a shot.
        rt.mode = "fly";
        rt.vel.y = 12;
        if (rt.pos.y > 8) requestShot("iron-takeoff");
      }
    } else if (hero === "ironman") {
      rt.mode = "fly";
    }
  }
}

/** Swing tuning: steering and pumping forces stay small next to gravity; no free lift. */
const SWING_STEER = 7;
const SWING_PUMP = 5;
const SWING_MAX = 55;
const ropeDir = new Vector3();
const tang = new Vector3();

/**
 * Pendulum swing at the fixed physics rate: gravity pulls him through the arc and the rope (a
 * distance constraint, applied after the move) turns the fall into forward speed. Input only
 * steers sideways and pumps along the arc's low half; it can't hold him up or add altitude.
 */
function swingStep(dt: number) {
  rt.webT += dt;
  rt.vel.y -= G * dt;
  ropeDir.subVectors(rt.anchor, rt.pos);
  const len = ropeDir.length();
  ropeDir.divideScalar(Math.max(len, 1e-4));
  const below = ropeDir.y > 0.2; // he's under the anchor (low half of the arc)
  // Steering: the stick's sideways part, perpendicular to the rope.
  const w = wish(1, v1);
  tang.copy(w).addScaledVector(ropeDir, -w.dot(ropeDir));
  rt.vel.addScaledVector(tang, SWING_STEER * dt);
  // Pumping: pushing forward along his own motion through the bottom of the arc.
  const sp = rt.vel.length();
  if (below && ctl.move.y > 0 && sp > 1 && sp < 34) rt.vel.addScaledVector(v2.copy(rt.vel).divideScalar(sp), SWING_PUMP * ctl.move.y * dt);
  // Air drag, and a hard cap.
  rt.vel.multiplyScalar(1 - 0.02 * dt);
  if (sp > SWING_MAX) rt.vel.multiplyScalar(SWING_MAX / sp);
  faceToward(rt.vel.x, rt.vel.z, 6, dt);
  // Near the street: reel in so the bottom of the arc clears it.
  const ground = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
  if (rt.anchor.y - rt.ropeLength < ground + 2) rt.ropeLength = Math.max(6, rt.ropeLength - 9 * dt);
  // Let go (button released) or the rope went slack over the top: momentum carries on.
  // The release cinematic's mid-air web holds until the shot hands control back.
  const held = pad.jumpHeld || director.active === "swing-release" || rt.clock < rescue.holdUntil;
  if (!held || rt.pos.y > rt.anchor.y - 1) releaseWeb();
}

/** Releases the web: velocity is kept as it is (no added lift); fast exits throw a fitting trick. */
function releaseWeb() {
  rt.mode = "air";
  rt.webCool = 0.18;
  rt.releasedAt = rt.clock;
  const sp = rt.vel.length();
  rt.releaseE = (sp * sp) / 2 + G * rt.pos.y;
  if (sp > 18) {
    // Rising out of the swing: a backflip or twist; flat and fast: a forward flip.
    const kind = rt.vel.y > 8 ? 1 : rt.vel.y > 2 ? 3 : 0;
    stunt(kind, 0.75);
    sfx.whoosh(0.8);
  }
  // The signature release: fast, out of a real swing, after a chain of them. The director
  // decides (cooldowns, chance, camera room). The trick is shortened to finish in slow motion
  // before the next web; one framing in four holds a relaxed open pose instead of a flip.
  if (sp > 30 && rt.webT > 0.6 && rt.chain >= 2 && rt.vel.y > -2 && requestShot("swing-release")) {
    const trick = [3, 1, -1, 3][director.variant];
    if (trick < 0) rt.stunt.t = 1;
    else stunt(trick, 0.32);
  }
}

function constrainRope() {
  v1.subVectors(rt.pos, rt.anchor);
  const len = v1.length();
  if (len > rt.ropeLength) {
    v1.divideScalar(len);
    rt.pos.copy(rt.anchor).addScaledVector(v1, rt.ropeLength);
    // Remove only the outward (stretching) part of the velocity: the swing keeps its energy.
    const radial = rt.vel.dot(v1);
    if (radial > 0) rt.vel.addScaledVector(v1, -radial);
  }
}

/**
 * Iron Man's tilt flight: the heading turns with the bank (applied to the camera yaw), and
 * pitch sets the climb angle along it. Levelled out he holds his course at cruise; from a
 * hover, a forward tilt eases him into a dive forward and a back tilt lifts him straight up.
 */
function tiltFlight(out: Vector3) {
  const p = ctl.pitch;
  const cruising = Math.hypot(rt.vel.x, rt.vel.z) > 6;
  if (!cruising && p < 0) out.set(0, -p, 0);
  else if (cruising || p > 0.05) {
    const ang = p > 0 ? -p * 0.95 : -p * 0.8;
    out.copy(camF).multiplyScalar(Math.cos(ang)).addScaledVector(UP, Math.sin(ang));
    if (!cruising) out.multiplyScalar(p);
  } else out.set(0, 0, 0);
}

/**
 * Spider-Man's tilt in the air. Forward: a steeper, aerodynamic descent (gravity-like, no
 * speed from nowhere). Back: a pull-up that turns some forward speed into climb, keeping the
 * total speed the same, so it can't become flight.
 */
const PULL_BUDGET = 0.55; // rad of velocity redirection per airborne phase
function tiltAir(dt: number) {
  if (ctl.dive > 0 && rt.vel.y < 6) rt.vel.y -= ctl.dive * 6 * dt;
  // A fixed redirection budget per airborne phase: a real pull-up, never a sustained glide.
  if (ctl.pull > 0 && rt.vel.y < 5 && ctl.pullUsed < PULL_BUDGET) {
    const h = Math.hypot(rt.vel.x, rt.vel.z);
    if (h > 2) {
      const sp = Math.hypot(h, rt.vel.y);
      const turn = Math.min(PULL_BUDGET - ctl.pullUsed, ctl.pull * 2.2 * dt);
      ctl.pullUsed += turn;
      const ang = Math.min(0.6, Math.atan2(rt.vel.y, h) + turn);
      const nh = sp * Math.cos(ang);
      rt.vel.x *= nh / h;
      rt.vel.z *= nh / h;
      rt.vel.y = sp * Math.sin(ang);
    }
  }
}

function flyStep(dt: number) {
  const boost = ctl.sprint;
  let speed = boost ? 78 : 26;
  // Fly where the camera looks; strafe and climb on top.
  v1.set(0, 0, 0).addScaledVector(look, ctl.move.y).addScaledVector(camR, ctl.move.x * 0.8);
  if (ctl.flight) tiltFlight(v1);
  v1.y += (pad.up ? 1 : 0) - (pad.down ? 1 : 0);
  if (transform.pending) {
    // A suit change is waiting: guide him to the island, then straight down to land on it.
    if (!onIsland(rt.pos.x, rt.pos.z)) v1.set(-rt.pos.x, 0, -rt.pos.z);
    else v1.set(0, -1, 0);
    speed = 22;
  }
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

/**
 * Helipad docking: Iron Man standing on the Stark Tower helipad after a landing starts a short
 * countdown, then the dismantling sequence. Taking off (jump) cancels it, and it won't offer
 * again until he has left the pad.
 */
const DOCK_DELAY = 2.5;
const dockWatch = { t: 0, suppressed: false };
function stepHelipad(rawDt: number, hero: HeroId) {
  const g = useGame.getState();
  const here = onHelipad(rt.pos.x, rt.pos.y, rt.pos.z);
  if (!here && Math.hypot(rt.pos.x - PAD.x, rt.pos.z - PAD.z) > PAD.r + 2) dockWatch.suppressed = false;
  const ready = hero === "ironman" && here && rt.mode === "ground" && rt.grounded && rt.landing <= 0.3 && !seq.active && !suitSwap.active && !director.active && !suitMotion.on && g.suitUi === "none" && !transform.pending;
  if (dockWatch.t > 0 && (rt.mode === "fly" || !here || hero !== "ironman")) {
    // Took off (or left): cancelled; don't offer again until he's off the pad.
    dockWatch.t = 0;
    dockWatch.suppressed = true;
  } else if (ready && !dockWatch.suppressed) {
    dockWatch.t += rawDt;
    if (dockWatch.t >= DOCK_DELAY) {
      dockWatch.t = 0;
      dockWatch.suppressed = true;
      startSeq("iron-dock");
    }
  } else if (!ready) dockWatch.t = 0;
  const left = dockWatch.t > 0 ? Math.ceil(DOCK_DELAY - dockWatch.t) : 0;
  if (left !== g.dockIn) g.set({ dockIn: left });
}

/** Iron Man's in-play shots, checked once a frame. */
const ironWatch = { sprint: false, heading: 0, turnFor: 0 };
function ironShots(rawDt: number) {
  const sp = rt.vel.length();
  const hs = Math.hypot(rt.vel.x, rt.vel.z);
  const heading = Math.atan2(rt.vel.x, rt.vel.z);
  const turn = Math.atan2(Math.sin(heading - ironWatch.heading), Math.cos(heading - ironWatch.heading)) / Math.max(rawDt * rt.timeScale, 1e-3);
  ironWatch.heading = heading;
  if (rt.mode === "fly") {
    // Boost: hitting the afterburner from cruising speed.
    if (ctl.sprint && !ironWatch.sprint && sp > 12 && sp < 45) requestShot("iron-boost");
    // A hard, sustained bank at speed.
    ironWatch.turnFor = hs > 28 && Math.abs(turn) > 1.3 ? ironWatch.turnFor + rawDt : 0;
    if (ironWatch.turnFor > 0.25) {
      director.turnSign = Math.sign(turn);
      if (requestShot("iron-turn")) ironWatch.turnFor = 0;
    }
    // Heroic landing: dropping fast and steeply onto a surface about half a second away.
    const ground = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
    const tti = (rt.pos.y - ground) / Math.max(1e-3, -rt.vel.y);
    if (rt.vel.y < -16 && hs < 10 && tti > 0.2 && tti < 0.6 && onIsland(rt.pos.x, rt.pos.z)) {
      director.ground.set(rt.pos.x + rt.vel.x * tti, ground, rt.pos.z + rt.vel.z * tti);
      requestShot("iron-land");
    }
  }
  ironWatch.sprint = ctl.sprint;
}

function wallStep(dt: number) {
  const n = rt.wallNormal;
  // Climb with forward, shimmy sideways along the wall. Right is the screen's right: the
  // along-wall direction that points the same way as the camera's right vector.
  const side = v1.set(n.z, 0, -n.x);
  if (side.dot(camR) < 0) side.negate();
  rt.vel.set(0, ctl.move.y * 9 * (ctl.sprint ? 1.6 : 1), 0).addScaledVector(side, ctl.move.x * 6);
  rt.pos.addScaledVector(rt.vel, dt);
  // Stay pressed to the wall; if there is no wall any more, we reached the roof edge.
  rt.pos.addScaledVector(n, -0.08);
  const c = collide(rt.pos.x, rt.pos.y, rt.pos.z, RADIUS, HEIGHT);
  if (c.hit) {
    rt.pos.x = c.x;
    rt.pos.z = c.z;
  } else {
    rt.mode = "air";
    // Over the top of the wall: vault onto the roof.
    rt.vel.copy(n).multiplyScalar(-4).setY(9);
    stunt(4, 0.6);
  }
  if (takeTap("jump")) {
    rt.mode = "air";
    rt.vel.copy(n).multiplyScalar(11).setY(11);
    rt.yaw = Math.atan2(-n.x, -n.z) + Math.PI;
    // Kicking off the wall: a backflip away from it.
    stunt(1, 0.7);
    sfx.whoosh(0.8);
  }
  const floor = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);
  if (rt.pos.y <= floor && ctl.move.y < 0) {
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
    stunt(0, 0.7);
    sfx.whoosh(0.8);
  }
}

/** Height of the building just behind a wall contact (n points out of the wall). */
const wallTop = (nx: number, nz: number) => surfaceBelow(rt.pos.x - nx * 0.8, rt.pos.z - nz * 0.8, 2000);

/** Wall run: the longest run, and the speed below which he peels off. */
const WALLRUN_MAX = 1.8;
const WALLRUN_MIN_SPEED = 7;

/**
 * Wall run: momentum carries him along the facade under reduced gravity, feet on the wall. He
 * peels off when the wall ends, when he slows down or after WALLRUN_MAX; jump kicks off it.
 */
function wallRunStep(dt: number) {
  const n = rt.wallNormal;
  rt.wallRunT += dt;
  // Along the wall only: drop any part of the velocity into or out of it.
  const out = rt.vel.x * n.x + rt.vel.z * n.z;
  rt.vel.x -= n.x * out;
  rt.vel.z -= n.z * out;
  let hs = Math.hypot(rt.vel.x, rt.vel.z);
  // Holding forward keeps the pace up; otherwise friction slows him.
  const keep = ctl.move.y > 0.3 ? 0.04 : 0.35;
  rt.vel.x *= 1 - keep * dt;
  rt.vel.z *= 1 - keep * dt;
  hs = Math.hypot(rt.vel.x, rt.vel.z);
  // Light gravity at first (he runs a gentle arc), full gravity as the run ends.
  rt.vel.y -= G * (rt.wallRunT < 1.1 ? 0.22 : 0.7) * dt;
  faceToward(rt.vel.x, rt.vel.z, 10, dt);
  rt.pos.addScaledVector(rt.vel, dt);
  // Stay pressed to the wall; no wall any more means its end or a corner.
  rt.pos.addScaledVector(n, -0.06);
  const c = collide(rt.pos.x, rt.pos.y, rt.pos.z, RADIUS, HEIGHT);
  const floor = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y + STEP);
  if (rt.pos.y <= floor) {
    rt.pos.y = floor;
    land(Math.max(0, -rt.vel.y));
    return;
  }
  if (!c.hit) {
    // Off the end (or over the top): carry the speed into the air with a little hop.
    rt.pos.addScaledVector(n, 0.06);
    rt.mode = "air";
    rt.vel.y = Math.max(rt.vel.y, 3);
    return;
  }
  rt.pos.x = c.x;
  rt.pos.z = c.z;
  if (takeTap("jump")) {
    // Kick off: away from the wall and up, keeping the run's speed.
    rt.mode = "air";
    rt.vel.addScaledVector(n, 10);
    rt.vel.y = 10;
    stunt(3, 0.7);
    sfx.whoosh(0.9);
    rt.webCool = 0.2;
    return;
  }
  if (rt.wallRunT > WALLRUN_MAX || hs < WALLRUN_MIN_SPEED) {
    // Peel off.
    rt.mode = "air";
    rt.vel.addScaledVector(n, 3);
  }
}

/** A perchable roof edge near Spider-Man: where to crouch and which way is out. */
const edge = { ok: false, out: new Vector3(), at: new Vector3(), drop: 0, scan: 0 };
const PERCH_MIN_DROP = 8;
/** How far inside the lip his hips sit (the thighs reach out over the drop). */
const SEAT_IN = 0.14;

/** Looks for a drop of PERCH_MIN_DROP or more within 1.4 m of his feet. */
function findEdge() {
  const { x, z, y } = rt.pos;
  let ox = 0;
  let oz = 0;
  let hits = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    for (const r of [0.7, 1.4]) {
      if (y - surfaceBelow(x + dx * r, z + dz * r, y + 0.3) >= PERCH_MIN_DROP) {
        ox += dx;
        oz += dz;
        hits++;
        break;
      }
    }
  }
  if (!hits || hits > 10) return false;
  const l = Math.hypot(ox, oz);
  if (l < 1e-3) return false;
  edge.out.set(ox / l, 0, oz / l);
  // Square to the facade: the roof is a box, so snap "out" to the side it points at and seat
  // him on that exact lip (hips just inside it, thighs over the drop).
  const b = buildings.find((b) => !b.hidden && x >= b.minX - 0.05 && x <= b.maxX + 0.05 && z >= b.minZ - 0.05 && z <= b.maxZ + 0.05 && Math.abs(b.top - y) < 0.3);
  if (b) {
    const sides: [number, number, number][] = [
      [1, 0, b.maxX - x],
      [-1, 0, x - b.minX],
      [0, 1, b.maxZ - z],
      [0, -1, z - b.minZ],
    ];
    let best: [number, number, number] | null = null;
    for (const sd of sides) {
      if (sd[2] > 1.6) continue;
      const lipX = sd[0] ? (sd[0] > 0 ? b.maxX : b.minX) : x;
      const lipZ = sd[1] ? (sd[1] > 0 ? b.maxZ : b.minZ) : z;
      if (y - surfaceBelow(lipX + sd[0] * 1.5, lipZ + sd[1] * 1.5, y) < PERCH_MIN_DROP) continue;
      if (!best || sd[0] * ox + sd[1] * oz > best[0] * ox + best[1] * oz) best = sd;
    }
    if (!best) return false;
    edge.out.set(best[0], 0, best[1]);
    // Along the lip, keep clear of the corners.
    const ax = best[0] ? (best[0] > 0 ? b.maxX : b.minX) - best[0] * SEAT_IN : Math.max(b.minX + 0.6, Math.min(b.maxX - 0.6, x));
    const az = best[1] ? (best[1] > 0 ? b.maxZ : b.minZ) - best[1] * SEAT_IN : Math.max(b.minZ + 0.6, Math.min(b.maxZ - 0.6, z));
    edge.at.set(ax, b.top, az);
    edge.drop = b.top - surfaceBelow(ax + best[0] * 1.6, az + best[1] * 1.6, b.top);
    return edge.drop >= PERCH_MIN_DROP;
  }
  // No box under him (a sculpted landmark): walk out to the lip.
  let t = 0;
  while (t < 1.6 && surfaceBelow(x + edge.out.x * (t + 0.05), z + edge.out.z * (t + 0.05), y + 0.3) > y - 0.3) t += 0.05;
  edge.at.set(x + edge.out.x * Math.max(0, t - SEAT_IN), y, z + edge.out.z * Math.max(0, t - SEAT_IN));
  edge.drop = y - surfaceBelow(x + edge.out.x * (t + 1.5), z + edge.out.z * (t + 1.5), y);
  return edge.drop >= PERCH_MIN_DROP;
}

function startPerch() {
  rt.mode = "perch";
  rt.grounded = true;
  rt.vel.set(0, 0, 0);
  rt.pos.copy(edge.at);
  rt.perchOut.copy(edge.out);
  rt.perchT = 0;
  rt.yaw = Math.atan2(-edge.out.x, -edge.out.z);
  rt.lookIdle = 9; // let the perch shot frame him until the player looks around
}

/**
 * Perched on the edge: crouched, facing out. Jump (or pushing forward) dives off, and holding
 * jump turns the dive into a swing; pulling back or E stands him up on the roof.
 */
function perchStep(dt: number, hero: HeroId) {
  rt.perchT += dt;
  rt.vel.set(0, 0, 0);
  const o = rt.perchOut;
  if (takeTap("jump") || (ctl.move.y > 0.6 && rt.perchT > 0.6)) {
    if (hero === "ironman") {
      // Pushes off the ledge and lights the repulsors.
      rt.mode = "fly";
      rt.grounded = false;
      rt.vel.set(o.x * 8, 7, o.z * 8);
      sfx.whoosh(1);
      return;
    }
    if (hero === "human") {
      // Slides forward off the ledge and drops.
      rt.mode = "air";
      rt.grounded = false;
      rt.vel.set(o.x * 3.5, 1.5, o.z * 3.5);
      sfx.whoosh(0.6);
      return;
    }
    rt.mode = "air";
    rt.grounded = false;
    rt.vel.set(o.x * 9, 4.5, o.z * 9);
    stunt(0, 0.85);
    sfx.whoosh(1);
    // Let the dive read before a held jump fires the web.
    rt.webCool = 0.5;
    return;
  }
  if (ctl.move.y < -0.5 && rt.perchT > 0.3) standUp();
}

function standUp() {
  rt.mode = "ground";
  rt.pos.addScaledVector(rt.perchOut, -0.55);
}

/** Physics rate: every movement mode integrates in steps of this size. */
const FIXED = 1 / 120;
diag.fixed = FIXED;

/** One fixed physics step for the current movement mode. */
stuntHooks.shootWeb = () => {
  rt.webCool = 0;
  return shootWeb();
};

function physicsStep(h: number, hero: HeroId) {
  switch (rt.mode) {
    case "ground":
    case "air":
      onFootStep(h, hero);
      if (hero === "spiderman" && rt.mode === "air") tiltAir(h);
      // Holding jump in the air fires a web, when there's something to attach to.
      if (hero === "spiderman" && rt.mode === "air" && pad.jumpHeld && rt.vel.y < 4) shootWeb();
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
    case "wallrun":
      wallRunStep(h);
      break;
    case "perch":
      perchStep(h, hero);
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
  rt.aimHit = !!hit;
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
  } else if (hero === "spiderman" && rt.aimHit && rt.aimPoint.distanceTo(rt.pos) > 4 && rt.aimPoint.distanceTo(rt.pos) < 120) {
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

  useEffect(() => attachDesktopInput(gl.domElement, () => useGame.getState().phase === "play" && useGame.getState().suitUi === "none" && !seq.active && !trailer.active && !trailer.preparing && !spiderTrailer.active && !spiderTrailer.preparing && useWorld.getState().overlay === "none"), [gl]);
  useEffect(() => {
    const onLock = () => useGame.getState().set({ locked: document.pointerLockElement === gl.domElement });
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, [gl]);

  useFrame((state, rawDt) => {
    const game = useGame.getState();
    const camera = state.camera as PerspectiveCamera;
    // A trailer take drives the hero and the camera before anything else moves.
    if (trailer.active || trailer.preparing) stepTrailer(rawDt);
    if (spiderTrailer.active || spiderTrailer.preparing) stepSpiderTrailer(rawDt);
    stepSeq(rawDt);
    const playing = game.phase === "play" && game.suitUi === "none" && !suitSwap.active && !seq.active && game.fall !== "down" && useWorld.getState().overlay === "none";
    stepSuitSwap(Math.min(rawDt, 0.05));
    if (takeTap("slowmo")) {
      game.toggleSlowmo();
      slowmoAudio(!game.slowmo);
    }
    // Stunt shots run in real time and own the time scale while they play; the world (physics
    // and animation alike) crawls underneath. Anything that invalidates a shot cancels it.
    if (director.active && (game.phase !== "play" || seq.active || suitSwap.active || rt.mode === "drive" || game.suitUi === "selector")) cancelShot();
    const shotScale = stepDirector(rawDt);
    const arriving = game.phase === "landing";
    // A fall Kamalan won't survive slows the world right down while he suits up.
    const fallScale = fallTimeScale(rawDt);
    if (film.timeScale !== null) rt.timeScale = film.timeScale;
    else if (shotScale !== null) rt.timeScale = shotScale;
    else if (fallScale !== null) rt.timeScale += (fallScale - rt.timeScale) * Math.min(1, rawDt * 12);
    else rt.timeScale += ((game.slowmo ? 0.28 : 1) - rt.timeScale) * Math.min(1, rawDt * 8);
    // The arrival drives the hero and the clock itself.
    // Physics is fixed-step and sub-stepped, so a slow frame (down to 10 fps) can be caught up in
    // full instead of slowing the whole game down.
    const dt = arriving ? stepLanding(rawDt) : Math.min(rawDt, 0.1) * rt.timeScale;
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

    // --- device tilt: suspended during cinematics, menus and the onboarding; eases back in ---
    stepMotion(Math.min(rawDt, 0.1), playing && !motion.hold);
    director.frequency = STUNT_FREQ[useMotionPrefs.getState().stunts];
    // Stunt shots keep a gentle share of the steering while time crawls.
    updateControls(hero, rt.mode, useMotionPrefs.getState().mode, Math.hypot(rt.vel.x, rt.vel.z), director.active ? 0.4 : 1, Math.min(rawDt, 0.1));
    if (ctl.yawRate !== 0 && playing) {
      rt.camYaw += ctl.yawRate * dt;
      camF.set(-Math.sin(rt.camYaw), 0, -Math.cos(rt.camYaw));
      camR.set(-camF.z, 0, camF.x);
      look.set(-Math.sin(rt.camYaw) * Math.cos(rt.camPitch), Math.sin(rt.camPitch), -Math.cos(rt.camYaw) * Math.cos(rt.camPitch));
    }
    if (rt.mode !== "air") ctl.pullUsed = 0;
    if (takeShake() && playing && !director.active) {
      // Double shake (opt-in): Iron Man's afterburner, or Spider-Man's aerial trick.
      if (hero === "ironman" && rt.mode === "fly") {
        ctl.boostT = 1.4;
        sfx.whoosh(1);
      } else if (hero === "spiderman" && (rt.mode === "air" || rt.mode === "swing") && rt.stunt.t >= 1) {
        stunt(3, 0.9);
        sfx.whoosh(0.8);
      }
    }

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
      physicsAcc.current = Math.min(physicsAcc.current + dt, FIXED * 14);
      let steps = 0;
      while (physicsAcc.current >= FIXED) {
        physicsAcc.current -= FIXED;
        // Film mode can place the hero itself (a scripted take).
        if (!film.kinematic) physicsStep(FIXED, hero);
        steps++;
      }
      diag.steps = steps;
      // Falling off a height as Kamalan: slow time and offer the suit-up (once per fall).
      // (Read fresh: a landing this frame may have just put him down.)
      const fall = useGame.getState().fall;
      if (fall === "none" && !seq.active && !film.kinematic && inDanger(hero)) {
        if (director.active) cancelShot();
        enterDanger();
        // Have both suits ready to go on in the air.
        void loadGltf(HEROES.spiderman.model).catch(() => {});
      } else if (fall === "danger" && (hero !== "human" || rt.mode !== "air" || impactSpeed() < LETHAL - 2)) game.set({ fall: "none" });
      // Out of the nanotech catch: fire the web at once (held for a moment, then it's his).
      if (rescue.webNext) {
        rescue.webNext = false;
        rt.webCool = 0;
        if (hero === "spiderman" && rt.mode === "air" && shootWeb()) rescue.holdUntil = rt.clock + 1.1;
      }
      if (hero === "ironman") ironShots(rawDt);
      stepTransform();
      if (!trailer.active && !spiderTrailer.active) stepHelipad(rawDt, hero);
      // A perchable edge: Spider-Man standing still (or strolling) near a high roof's lip.
      edge.scan -= rawDt;
      if (edge.scan <= 0) {
        edge.scan = 0.12;
        edge.ok = rt.mode === "ground" && Math.hypot(rt.vel.x, rt.vel.z) < 6 && rt.pos.y > 10 && findEdge();
      }
      const canPerch = edge.ok && rt.mode === "ground";
      if (diag.on) diag.perch = canPerch || rt.mode === "perch" ? edge.at : null;
      if (canPerch !== game.canPerch) game.set({ canPerch });
      if (takeTap("interact")) {
        const n = game.nearby;
        // A district's door wins; otherwise E perches, or stands him back up.
        if (n) useWorld.getState().openPanel(n);
        else if (rt.mode === "perch") standUp();
        else if (canPerch) startPerch();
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

    rt.webCool = Math.max(0, rt.webCool - dt);
    rt.webFail = Math.max(0, rt.webFail - rawDt);
    // The web line shoots out over ~0.12 s.
    rt.webShot = Math.min(1, rt.webShot + dt / 0.12);
    rt.stunt.t = Math.min(1, rt.stunt.t + dt / rt.stunt.dur);
    rt.landing = Math.max(0, rt.landing - dt * 1.6);
    fx.web.on = rt.mode === "swing" || rt.mode === "zip";
    fx.web.to.copy(rt.mode === "swing" ? rt.anchor : rt.zipTarget);
    if (film.web) {
      fx.web.on = true;
      fx.web.to.copy(film.web);
    }
    stepCars(dt, rt.pos, rt.mode === "drive" && playing ? { throttle: ctl.move.y, steer: ctl.move.x, brake: pad.jumpHeld, boost: ctl.sprint } : null, (p, power) => explode(p, power));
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
      throttle: ctl.move.y,
      steer: ctl.move.x,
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
    // Armour registry follows the hero outside the cinematics (quick changes, dev switches).
    if (!seq.active) {
      const want = hero === "ironman" ? "deployed" : "stored";
      if (game.armour !== want) game.set({ armour: want });
    }

    // --- cinematic camera ---
    updateCamera(camera, rawDt, game.phase, hero, game.suitUi === "selector");
    if (film.camera) film.camera(camera, rawDt);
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
  // A stunt shot owns the camera while it plays (the director keeps it out of walls).
  if (directorCamera(camera, camState.pos, dt)) {
    camState.roll = 0;
    return;
  }
  if (rt.mode === "perch" && rt.lookIdle > 4) {
    // Perch shot: a low front three-quarter hero shot, then a slow move round behind and above
    // him to look out over the city. Looking around hands the camera back.
    const o = rt.perchOut;
    const k = Math.min(1, Math.max(0, (rt.perchT - 2.2) / 2.6));
    const e = k * k * (3 - 2 * k);
    const a = Math.atan2(o.x, o.z) + 0.65 + e * (Math.PI - 0.15);
    const r = 3.4 + e * 0.9;
    camPos.set(rt.pos.x + Math.sin(a) * r, rt.pos.y + 0.35 + e * 2.1, rt.pos.z + Math.cos(a) * r);
    target.set(rt.pos.x, rt.pos.y + 0.75, rt.pos.z).lerp(v2.set(rt.pos.x + o.x * 30, rt.pos.y - 8, rt.pos.z + o.z * 30), e * 0.22);
    v1.subVectors(camPos, target);
    const len = v1.length();
    v1.divideScalar(len);
    const hit = raycastBuildings(target.x, target.y, target.z, v1.x, v1.y, v1.z, len);
    if (hit) camPos.copy(target).addScaledVector(v1, Math.max(0.6, hit.dist - 0.3));
    camState.pos.lerp(camPos, 1 - Math.exp(-dt * 3.5));
    camera.position.copy(camState.pos);
    camera.lookAt(target);
    camState.roll = 0;
    camera.fov += (44 - camera.fov) * Math.min(1, dt * 2.5);
    camera.updateProjectionMatrix();
    // Hand back facing out over the edge.
    rt.camYaw = Math.atan2(-o.x, -o.z);
    rt.camPitch = -0.25;
    return;
  }
  // Auto-follow behind the direction of travel when the player isn't steering the camera.
  const moving = Math.hypot(rt.vel.x, rt.vel.z) > 6;
  if (rt.lookIdle > 1.2 && moving && ctl.yawRate === 0 && (rt.mode === "swing" || rt.mode === "fly" || rt.mode === "drive" || rt.mode === "zip" || rt.mode === "wallrun")) {
    const goal = Math.atan2(-rt.vel.x, -rt.vel.z);
    const diff = Math.atan2(Math.sin(goal - rt.camYaw), Math.cos(goal - rt.camYaw));
    rt.camYaw += diff * Math.min(1, dt * 1.5);
  }
  const riding = rt.mode === "drive" && rt.car >= 0 && isBike(cars[rt.car]);
  const baseDist = riding ? 5.6 : rt.mode === "drive" ? 8.5 : rt.mode === "fly" ? 6 + Math.min(6, speed * 0.06) : rt.mode === "swing" ? 7 : rt.mode === "wall" || rt.mode === "wallrun" ? 6 : ctl.sprint ? 5.2 : 4.4;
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
  // Bank with the device tilt (the player's camera-banking setting).
  const bank = rt.mode === "fly" || rt.mode === "swing" || rt.mode === "air" ? ctl.lean * 0.12 * useMotionPrefs.getState().bank : 0;
  camState.roll += (roll + bank - camState.roll) * Math.min(1, dt * 3);
  camera.rotateZ(camState.roll);
  const fov = (rt.timeScale < 0.9 ? 55 : 62) + Math.min(24, speed * (hero === "ironman" ? 0.3 : 0.45));
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}
