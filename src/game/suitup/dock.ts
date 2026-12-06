import { Vector3 } from "three";
import { blockCenter, LANDMARKS } from "../city/layout";

/**
 * The Stark Tower helipad docking (Iron Man → Kamalan), shared by the timeline, the gantry and
 * the armour so every arm and every piece follow the same math:
 *
 *  - The helipad sits on the deck's south-east edge (top y = PAD_Y, radius PAD_R).
 *  - An extraction gantry (a vertical ring) is stowed in a slot in the pad, across his path
 *    from the pad centre to its west edge. It rises, its arms unfold, and he walks through it.
 *  - Nine robotic arms, one per armour unit, sit on the ring's two faces: the front face (the
 *    side he approaches) takes the helmet, arms and torso; the back face takes the waist, legs
 *    and boots as he leaves the ring. Each arm reaches the unit, releases it, draws it out to
 *    the ring and hands it to a transport flight into chamber 03 of the armour bay.
 *
 * Times are real seconds on the docking timeline.
 */
const [cx, cz] = blockCenter(...LANDMARKS.stark.block);

export const PAD = { x: cx + 13, z: cz + 6, y: 155.2, r: 6.8 };
/** Helipad zone: inside this radius (and standing on the pad) counts as "on the helipad". */
export const ZONE_R = 6.2;
/** He walks from the pad centre west to the far edge, through the ring. */
export const WALK = { from: new Vector3(PAD.x + 0.4, PAD.y, PAD.z), to: new Vector3(PAD.x - 5.4, PAD.y, PAD.z) };
/** The ring stands across the path; its plane faces along the walk (±x). */
export const RING = { x: PAD.x - 2.6, y: PAD.y + 1.25, z: PAD.z, r: 2.3, tube: 0.13, depth: 0.5 };

export const DOCK = {
  /** Scene 01: arrival, repulsors down, the bay recognises the suit. */
  recognised: 0.8,
  /** Scene 02: the gantry rises out of the pad and unfolds. */
  riseFrom: 1.6,
  riseTo: 3.2,
  unfoldTo: 4.0,
  /** He walks through the ring. */
  walkFrom: 3.6,
  walkTo: 11.6,
  /** Scene 05: the chamber opens for the pieces and closes behind the last. */
  tubeUp: 8.4,
  stored: 14.2,
  end: 16.6,
  /** A held piece is drawn out to the ring for this long, then flies to the bay for FLIGHT. */
  draw: 0.9,
  flight: 2.6,
};

/** Walking position along the path at time t (eases in and out of the walk). */
export function walkAt(t: number, start: Vector3, out: Vector3) {
  const k = Math.min(1, Math.max(0, (t - DOCK.walkFrom) / (DOCK.walkTo - DOCK.walkFrom)));
  // Smooth start and stop, steady in the middle.
  const e = k < 0.12 ? (k * k) / 0.24 : k > 0.88 ? 1 - ((1 - k) * (1 - k)) / 0.24 : (k - 0.06) / 0.88;
  // Before the walk: step from where he landed to the start of the path.
  if (t < DOCK.walkFrom) {
    const u = Math.min(1, Math.max(0, (t - 0.9) / (DOCK.walkFrom - 1.1)));
    return out.lerpVectors(start, WALK.from, u * u * (3 - 2 * u));
  }
  return out.lerpVectors(WALK.from, WALK.to, e);
}

/** Walking speed scale (0 standing, 1 striding) for the gait. */
export function strideAt(t: number, start: Vector3) {
  if (t < DOCK.walkFrom) return start.distanceTo(WALK.from) > 0.4 && t > 0.9 && t < DOCK.walkFrom - 0.2 ? 0.8 : 0;
  return t < DOCK.walkTo - 0.15 ? 1 : 0;
}

export type Unit = { group: number; side: -1 | 0 | 1; at: number; face: 1 | -1; angle: number };

/**
 * The nine armour units in removal order (helmet → arms → torso → waist → legs → boots), the
 * time each is released, the ring face its arm is on (+1 front/east, -1 back/west) and the
 * arm's angle on the ring (0 = his right, π/2 = up; he faces west, so his right is north, -z).
 */
export const UNITS: Unit[] = [
  { group: 5, side: 0, at: 5.4, face: 1, angle: Math.PI / 2 },
  { group: 4, side: 1, at: 6.2, face: 1, angle: 0.3 },
  { group: 4, side: -1, at: 6.5, face: 1, angle: Math.PI - 0.3 },
  { group: 3, side: 0, at: 7.4, face: 1, angle: Math.PI / 2 - 0.55 },
  { group: 2, side: 0, at: 8.6, face: -1, angle: Math.PI / 2 + 0.6 },
  { group: 1, side: 1, at: 9.1, face: -1, angle: -0.35 },
  { group: 1, side: -1, at: 9.4, face: -1, angle: Math.PI + 0.35 },
  { group: 0, side: 1, at: 10.0, face: -1, angle: -0.75 },
  { group: 0, side: -1, at: 10.3, face: -1, angle: Math.PI + 0.75 },
];
/** Index of a piece's unit, from its group and side (side 0 for centre groups). */
export const unitOf = (group: number, side: number) => UNITS.findIndex((u) => u.group === group && (u.side === 0 || u.side === side));
/** When a whole group is off (its last unit released). */
export const groupOffAt = (g: number) => Math.max(...UNITS.filter((u) => u.group === g).map((u) => u.at));

/** Moments to linger on (seq time runs slower): the helmet's locks, the chest coming away. */
export function dockRate(t: number) {
  const slow = (a: number, b: number) => (t > a && t < b ? 0.45 : 1);
  return Math.min(slow(5.1, 5.95), slow(7.15, 7.9));
}

/** Gantry rise (0 stowed in the pad … 1 up) and unfold (0 folded … 1 ready). */
export const riseAt = (t: number) => ease((t - DOCK.riseFrom) / (DOCK.riseTo - DOCK.riseFrom)) * (1 - ease((t - 14.6) / 1.4));
export const unfoldAt = (t: number) => ease((t - DOCK.riseTo + 0.3) / (DOCK.unfoldTo - DOCK.riseTo + 0.3)) * (1 - ease((t - 13.8) / 0.9));

export function ease(x: number) {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** The arm's base on the ring for unit u (world), given the ring's rise. */
export function armBase(u: Unit, rise: number, out: Vector3) {
  const y = RING.y - (1 - rise) * 3.7;
  // He faces west (-x); his right is north (-z). Angle 0 → right (−z), π/2 → up.
  return out.set(RING.x + u.face * RING.depth * 0.5, y + Math.sin(u.angle) * RING.r, RING.z - Math.cos(u.angle) * RING.r);
}

/** Folded tip: tucked along the ring, a little inward. */
export function foldedTip(u: Unit, rise: number, out: Vector3) {
  armBase(u, rise, out);
  const y = RING.y - (1 - rise) * 3.7;
  const inX = 0;
  const inY = y - out.y;
  const inZ = RING.z - out.z;
  const l = Math.hypot(inY, inZ) || 1;
  return out.set(out.x + u.face * 0.55 + inX, out.y + (inY / l) * 0.35, out.z + (inZ / l) * 0.35);
}

/** Where a released unit is handed off: just inside the ring next to its arm's base. */
export function handOff(u: Unit, out: Vector3) {
  armBase(u, 1, out);
  const inY = RING.y - out.y;
  const inZ = RING.z - out.z;
  const l = Math.hypot(inY, inZ) || 1;
  return out.set(out.x + u.face * 0.9, out.y + (inY / l) * 0.55, out.z + (inZ / l) * 0.55);
}

/**
 * Gripper position for unit u at time t. `grip` is the unit's live centre on his body (until
 * the release) and `held` its centre at the release. Before: folded, then reaching the unit
 * over 1.1 s. After: drawing it out to the hand-off, then folding back.
 */
export function tipAt(u: Unit, t: number, grip: Vector3, held: Vector3, out: Vector3) {
  const rise = riseAt(t);
  const reachFrom = u.at - 1.1;
  if (t < reachFrom) {
    foldedTip(u, rise, out);
    // Unfolding: lift the tip off the ring.
    return out.addScaledVector(v.set(u.face, 0, 0), 0.25 * unfoldAt(t));
  }
  if (t < u.at) {
    foldedTip(u, rise, out).addScaledVector(v.set(u.face, 0, 0), 0.25);
    return out.lerp(grip, ease((t - reachFrom) / 1.1));
  }
  if (t < u.at + DOCK.draw) return out.lerpVectors(held, handOff(u, w), ease((t - u.at) / DOCK.draw));
  const back = ease((t - u.at - DOCK.draw) / 0.8);
  handOff(u, out);
  return out.lerp(foldedTip(u, rise, w), back);
}
const v = new Vector3();
const w = new Vector3();

/** True when he's standing on the helipad. */
export const onHelipad = (x: number, y: number, z: number) => Math.hypot(x - PAD.x, z - PAD.z) < ZONE_R && Math.abs(y - PAD.y) < 0.35;
