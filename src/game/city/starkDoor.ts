import { HALL } from "../suitup/bay";
import { PAD } from "../suitup/dock";

/**
 * The armour bay's door: a sliding glass door in the bay hall's east wall, facing the helipad,
 * and a ramp from the pad (which stands 1.2 m above the deck) down to it. The docking walk
 * ends at the pad's west edge, so walking on west leads straight down the ramp and in.
 * Shared by the model, the collision tiers and the trailer.
 */
export const DOOR = { x: HALL.x + HALL.w / 2, z: PAD.z, w: 1.8, h: 2.6 };
export const DECK = 154;
export const RAMP = { x0: DOOR.x + 0.5, x1: PAD.x - PAD.r + 0.4, z: PAD.z, w: 2.4 };

/** Height of the walking surface along the ramp's line at x (deck → pad). */
export function rampY(x: number) {
  const k = Math.min(1, Math.max(0, (x - RAMP.x0) / (RAMP.x1 - RAMP.x0)));
  return DECK + k * (PAD.y - DECK);
}

/** 0 closed … 1 open. `hold` forces it (a scripted take); otherwise it opens for whoever is near. */
export const starkDoor = { open: 0, hold: null as number | null };

/** Whether someone at (x, y, z) is close enough to open the door. */
export const nearDoor = (x: number, y: number, z: number) => Math.abs(y - DECK) < 2.5 && Math.hypot(x - DOOR.x, z - DOOR.z) < 3;
