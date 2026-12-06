import { sfx } from "@/lib/sound";
import { surfaceBelow } from "../city/layout";
import type { HeroId } from "../heroes";
import { rt, useGame } from "../state";

/**
 * Kamalan falling off a height. He isn't built for it: an unsuited landing faster than LETHAL
 * is the end of the game. While a fall like that is under way, time slows right down and the
 * suit-up prompt comes up; choosing a suit starts a mid-air catch (suitup/seq.ts: the Mark 85
 * flies in and locks on around him and he flies out, or the nanotech flows over him and he
 * webs away). Landing unsuited: game over, then the game exits.
 */

/** Gravity in the controller (m/s²). */
const G = 30;
/** Impact speed (m/s) he doesn't walk away from: about an 11 m drop. */
export const LETHAL = 26;
/** World time while the prompt is up. */
export const DANGER_SCALE = 0.14;
/** Seconds of the game-over moment before the game exits. */
export const DOWN_FOR = 4.2;

export const rescue = {
  /** Real seconds since the current phase began. */
  t: 0,
  /** After a catch: the world eases back to full speed from the slow-motion. */
  easeBack: 0,
  /** After the nanotech catch: fire a web on the next frame he's playable. */
  webNext: false,
  /** The rescue web is held (game clock) until this, then it's the player's. */
  holdUntil: 0,
  /** Where he went down (for the camera). */
  downAt: { x: 0, y: 0, z: 0 },
  exited: false,
};

/** Height above whatever is under him. */
export const heightAbove = () => rt.pos.y - surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y);

/**
 * Impact speed where his current arc comes down: followed forward in short steps, so a jump
 * across a gap to the next roof isn't mistaken for a fall to the street.
 */
export function impactSpeed() {
  let { x, y, z } = rt.pos;
  let vy = rt.vel.y;
  const dt = 1 / 30;
  for (let i = 0; i < 180; i++) {
    const ny = y + vy * dt;
    x += rt.vel.x * dt;
    z += rt.vel.z * dt;
    vy -= G * dt;
    if (ny <= surfaceBelow(x, z, y)) return Math.abs(vy);
    y = ny;
  }
  return Math.abs(vy);
}

/** Kamalan, unsuited, in a fall he won't survive. */
export function inDanger(hero: HeroId) {
  return hero === "human" && rt.mode === "air" && rt.vel.y < -2 && heightAbove() > 1.2 && impactSpeed() > LETHAL;
}

/** Room left for a mid-air suit-up (he must be falling, with some height under him). */
export const canCatch = (hero: HeroId) => hero === "human" && rt.mode === "air" && heightAbove() > 1.2;

export function resetRescue() {
  Object.assign(rescue, { t: 0, easeBack: 0, webNext: false, holdUntil: 0, exited: false });
  if (useGame.getState().fall !== "none") useGame.getState().set({ fall: "none" });
}

/** The prompt: time slows. */
export function enterDanger() {
  rescue.t = 0;
  useGame.getState().set({ fall: "danger" });
  sfx.whoosh(0.6);
}

/** He hit the ground unsuited from a lethal height. */
export function goDown() {
  rescue.t = 0;
  rescue.downAt = { x: rt.pos.x, y: rt.pos.y, z: rt.pos.z };
  rt.vel.set(0, 0, 0);
  rt.shake = 1;
  useGame.getState().set({ fall: "down", suitUi: "none" });
  sfx.land(1.6);
}

/** The world's time scale the fall wants, or null when it doesn't care. */
export function fallTimeScale(rawDt: number): number | null {
  const g = useGame.getState();
  if (g.fall === "danger") return DANGER_SCALE;
  if (g.fall === "down") return 1;
  if (rescue.easeBack > 0) {
    rescue.easeBack = Math.max(0, rescue.easeBack - rawDt);
    // From the catch's slow-motion back up to full speed over about a second.
    const u = 1 - rescue.easeBack / 1.1;
    return 0.25 + 0.75 * u * u;
  }
  return null;
}
