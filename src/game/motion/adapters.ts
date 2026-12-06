import type { HeroId } from "../heroes";
import { pad } from "../input";
import type { Mode } from "../state";
import { motion } from "./sensors";
import type { ControlMode } from "./prefs";

/**
 * The controls the physics reads: the touch/keyboard pad blended with the device tilt through
 * a per-character adapter. Each hero gets its own mapping (Iron Man is not Spider-Man):
 *
 *  - Grounded (all heroes): left/right tilt gradually turns the heading while moving. In
 *    Motion mode, forward/back tilt walks; no tilt means standing still.
 *  - Iron Man flying: left/right banks and curves the path; forward pitches into a dive, back
 *    into a climb; level the phone and he holds his course (no stop, no snap).
 *  - Spider-Man airborne/swinging: tilt steers the swing and air control within the existing
 *    momentum limits, leans the body, biases the next anchor to that side; forward encourages
 *    a dive, back a pull-up that redirects (never adds) speed. Webs still need real anchors.
 *
 * The stick always wins where it's touched (predictable priority in Hybrid).
 */
export const ctl = {
  move: { x: 0, y: 0 },
  sprint: false,
  /** Heading turn from the tilt (rad/s, applied to the camera the controls are relative to). */
  yawRate: 0,
  /** Iron Man: tilt flight is on (pitch +1 full dive … -1 full climb). */
  flight: false,
  pitch: 0,
  /** Spider-Man: dive and pull-up strength (0 … 1). */
  dive: 0,
  pull: 0,
  /** Anchor search yaw bias (rad, + left). */
  anchorBias: 0,
  /** Body lean / pitch for the animation (tilt, eased). */
  lean: 0,
  tiltPitch: 0,
  /** Spider-Man's pull-up redirection used this airborne phase (rad). */
  pullUsed: 0,
  /** Iron Man's shake boost time left (s). */
  boostT: 0,
};

const STICK = 0.12;

/** Turn rates (rad/s at full tilt). */
export const TURN = { ground: 1.9, fly: 1.7, swing: 1.25, air: 1.3 };

export function updateControls(hero: HeroId, mode: Mode, cm: ControlMode, hs: number, scale: number, dt: number) {
  ctl.move.x = pad.move.x;
  ctl.move.y = pad.move.y;
  ctl.boostT = Math.max(0, ctl.boostT - dt);
  ctl.sprint = pad.sprint || ctl.boostT > 0;
  ctl.yawRate = 0;
  ctl.flight = false;
  ctl.pitch = 0;
  ctl.dive = 0;
  ctl.pull = 0;
  ctl.anchorBias = 0;
  const live = motion.active && cm !== "touch";
  const mx = live ? motion.out.x * scale : 0;
  const my = live ? motion.out.y * scale : 0;
  ctl.lean += (mx - ctl.lean) * Math.min(1, dt * 6);
  ctl.tiltPitch += (my - ctl.tiltPitch) * Math.min(1, dt * 6);
  if (!live) return;
  const stick = Math.hypot(pad.move.x, pad.move.y) > STICK;
  const full = cm === "motion";
  switch (mode) {
    case "ground": {
      if (full && !stick) {
        ctl.move.y = my;
        ctl.sprint = ctl.sprint || my > 0.92;
      }
      const moving = stick || Math.abs(ctl.move.y) > 0.05 || hs > 1.5;
      if (moving) ctl.yawRate = -mx * TURN.ground;
      break;
    }
    case "fly":
      if (hero !== "ironman") break;
      ctl.yawRate = -mx * TURN.fly;
      if (!stick) {
        ctl.flight = true;
        ctl.pitch = my;
      }
      break;
    case "swing":
      ctl.yawRate = -mx * TURN.swing;
      ctl.anchorBias = -mx * 0.5;
      if (!stick) {
        ctl.move.x = mx;
        ctl.move.y = Math.max(0, my);
      }
      ctl.pull = Math.max(0, -my);
      break;
    case "air":
      ctl.yawRate = -mx * TURN.air;
      if (hero === "spiderman") {
        ctl.anchorBias = -mx * 0.5;
        ctl.dive = Math.max(0, my);
        ctl.pull = Math.max(0, -my);
        if (!stick) {
          ctl.move.x = mx * 0.7;
          ctl.move.y = Math.max(0, my) * 0.6;
        }
      } else if (!stick) ctl.move.x = mx * 0.6;
      break;
    case "drive":
      if (!stick) {
        ctl.move.x = mx;
        if (full) ctl.move.y = my;
      }
      break;
    default:
      // Wall climb, wall run, perch, zip: the tilt stays out of it (no accidental dives).
      break;
  }
}

/** Clears everything (a new visit, a cinematic start). */
export function resetControls() {
  ctl.move.x = ctl.move.y = 0;
  ctl.sprint = false;
  ctl.yawRate = ctl.pitch = ctl.dive = ctl.pull = ctl.anchorBias = ctl.lean = ctl.tiltPitch = ctl.boostT = ctl.pullUsed = 0;
  ctl.flight = false;
}
