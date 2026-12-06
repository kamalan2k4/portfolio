import type { Vector3 } from "three";
import { landingHit } from "@/lib/music";
import { cityPlacement } from "./city/CityDistricts";
import { surfaceBelow } from "./city/layout";
import { sfx, slowmoAudio } from "./audio";
import { rt, useGame } from "./state";
import { offerIdentity } from "./suits";

/**
 * The arrival: a portal tears open over the city, the human drops out of it feet first, pulls
 * a parachute and glides down over the plaza, cuts it away a few metres up, time slows for
 * the last of the drop, and he hits a three-point landing that sends a shockwave across the
 * plaza. Then "WELCOME TO MY WORLD" and control is handed over. (The parachute is only for
 * this arrival: falling off a building in play is a suit-up or nothing, see suitup/rescue.ts.)
 *
 * Times are real seconds (the slow motion is the world, not the timeline).
 */

export type OpeningPose = "drop" | "chute" | "land3" | null;

export const opening = {
  /** Real seconds since the drop began. */
  t: 0,
  /** Real seconds since impact; negative before it. */
  since: -1,
  pose: null as OpeningPose,
  /** Portal open amount 0..1, rendered by LandingFx. */
  portal: 0,
  portalY: 112,
  /** Game time scale this frame. */
  slow: 1,
  /** Landing spot. */
  x: 0,
  z: 0,
  active: false,
  /** Real seconds (opening.t) the parachute opened and was cut away; -1 = not yet. */
  chuteAt: -1,
  cutAt: -1,
};

/** Height (m) where he pulls the parachute, the canopy's descent rate, and where he cuts away. */
export const CHUTE = { open: 58, sink: 8.5, cut: 6.5 };

const START_Y = 108;
/** Height (m) where time slows for the last of the fall. */
const SLOW_FROM = 16;
const STAND_AT = 2.5;
const HANDOVER_AT = 3.1;

export function startLanding() {
  const [x, z] = cityPlacement("arrival").viewpoint;
  Object.assign(opening, { t: 0, since: -1, pose: "drop", portal: 0, slow: 1, x, z, active: true, chuteAt: -1, cutAt: -1 });
  rt.pos.set(x, START_Y, z);
  rt.vel.set(0, -12, 0);
  rt.yaw = 0;
  rt.mode = "air";
  rt.grounded = false;
  rt.camYaw = 0;
  rt.camPitch = -0.12;
  useGame.getState().set({ welcome: 0 });
  sfx.whoosh(1.3);
}

/** Jumps to the end: standing on the plaza, in control. */
export function finishLanding() {
  if (!opening.active) return;
  opening.active = false;
  opening.pose = null;
  opening.portal = 0;
  opening.slow = 1;
  if (opening.chuteAt >= 0 && opening.cutAt < 0) opening.cutAt = opening.t;
  rt.pos.set(opening.x, surfaceBelow(opening.x, opening.z, 2), opening.z);
  rt.vel.set(0, 0, 0);
  rt.mode = "ground";
  rt.grounded = true;
  rt.camYaw = 0;
  rt.camPitch = -0.12;
  slowmoAudio(false);
  const game = useGame.getState();
  game.set({ welcome: 2 });
  game.setPhase("play");
  setTimeout(() => {
    if (useGame.getState().welcome === 2) useGame.getState().set({ welcome: 0 });
    offerIdentity();
  }, 4200);
}

/** Advances the arrival. Returns the game-time step to use this frame. */
export function stepLanding(rawDt: number): number {
  const real = Math.min(rawDt, 0.05);
  opening.t += real;
  const ground = surfaceBelow(opening.x, opening.z, 2);
  const game = useGame.getState();

  // The portal opens, holds while he falls clear, then seals.
  opening.portal = opening.since < 0 && rt.pos.y > 55 ? Math.min(1, opening.portal + real * 2) : Math.max(0, opening.portal - real * 0.8);

  if (opening.since < 0) {
    const height = rt.pos.y - ground;
    // The parachute: pulled high over the plaza, cut away a few metres up.
    if (opening.chuteAt < 0 && height < CHUTE.open) {
      opening.chuteAt = opening.t;
      opening.pose = "chute";
      sfx.whoosh(1.1);
    }
    const underCanopy = opening.chuteAt >= 0 && opening.cutAt < 0;
    if (underCanopy && height < CHUTE.cut) {
      opening.cutAt = opening.t;
      opening.pose = "drop";
      sfx.whoosh(0.7);
    }
    // Slow motion for the last metres, once he's dropping free again.
    const goal = height < (opening.chuteAt >= 0 ? CHUTE.cut : SLOW_FROM) && !underCanopy ? 0.2 : 1;
    if (goal < 1 && opening.slow === 1) slowmoAudio(true);
    opening.slow += (goal - opening.slow) * Math.min(1, real * 10);
    const dt = real * opening.slow;
    // The canopy bites: the fall eases to a steady sink rate.
    if (underCanopy) rt.vel.y += (-CHUTE.sink - rt.vel.y) * Math.min(1, dt * 3.6);
    else rt.vel.y -= 26 * dt;
    rt.pos.y += rt.vel.y * dt;
    if (rt.pos.y <= ground) {
      rt.pos.y = ground;
      rt.vel.set(0, 0, 0);
      rt.mode = "ground";
      rt.grounded = true;
      opening.since = 0;
      opening.pose = "land3";
      rt.shake = 1.4;
      rt.landing = 0;
      sfx.land(1.5);
      landingHit();
    }
    return dt;
  }

  opening.since += real;
  // Time eases back to normal just after the hit.
  opening.slow += ((opening.since > 0.45 ? 1 : 0.2) - opening.slow) * Math.min(1, real * 4);
  if (opening.since > 0.55 && game.welcome === 0) game.set({ welcome: 1 });
  if (opening.since > 1.4 && game.welcome === 1) game.set({ welcome: 2 });
  if (opening.since > 0.6 && opening.slow > 0.5) slowmoAudio(false);
  if (opening.since > STAND_AT) opening.pose = null;
  if (opening.since > HANDOVER_AT) finishLanding();
  return real * opening.slow;
}

/**
 * Where the camera wants to be during the arrival, written into `pos` / `look`.
 * Returns the lens and how quickly to follow.
 */
export function landingCamera(pos: Vector3, look: Vector3): { fov: number; rate: number } {
  const p = rt.pos;
  const ground = surfaceBelow(opening.x, opening.z, 2);
  const h = p.y - ground;
  if (opening.since >= 0) {
    // Low and in front, pushing in while he holds the pose, then rising as he stands.
    const s = opening.since;
    const push = Math.min(1, s / STAND_AT);
    const rise = Math.max(0, (s - STAND_AT + 0.4) / 0.8);
    pos.set(p.x + 0.9 - push * 0.3, ground + 0.45 + push * 0.15 + rise * 1.1, p.z - 3.6 + push * 0.7);
    look.set(p.x, ground + 0.75 + rise * 0.6, p.z);
    return { fov: 50 - push * 4, rate: s < 0.1 ? 30 : 4 };
  }
  if (h > 58) {
    // From the plaza, looking up at the tear in the sky.
    pos.set(p.x + 3, ground + 1.6, p.z - 22);
    look.set(p.x, Math.max(p.y - 6, ground + 20), p.z);
    return { fov: 58, rate: 30 };
  }
  if (opening.chuteAt >= 0 && opening.cutAt < 0) {
    // Under the canopy: a slow orbit from below, the chute and the skyline above him.
    const u = opening.t - opening.chuteAt;
    const a = 2.2 + u * 0.35;
    const r = 12.5 - Math.min(1, u / 2) * 3;
    pos.set(p.x + Math.sin(a) * r, Math.max(ground + 1.5, p.y - 2.6), p.z + Math.cos(a) * r);
    look.set(p.x, p.y + 3.4, p.z);
    return { fov: 60, rate: u < 0.05 ? 6 : 5 };
  }
  if (h > SLOW_FROM) {
    // Tracking alongside the fall.
    pos.set(p.x + 5.5, p.y + 2.2, p.z - 5.5);
    look.set(p.x, p.y - 1.5, p.z);
    return { fov: 62, rate: 12 };
  }
  // Slow motion: a quarter orbit from the side round to the front, coming down with him.
  const k = 1 - h / SLOW_FROM;
  const a = Math.PI * 0.75 + k * Math.PI * 0.25;
  pos.set(p.x + Math.sin(a) * (4.4 + h * 0.2), ground + 0.7 + h * 0.55, p.z + Math.cos(a) * (4.4 + h * 0.2));
  look.set(p.x, p.y + 0.4, p.z);
  return { fov: 52, rate: 9 };
}
