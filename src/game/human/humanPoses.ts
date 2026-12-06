import { normalize, ramp } from "../rig/math";
import { type ArmTarget, blendArm, type BodyTargets, type HandShape } from "../rig/posing";

/**
 * The everyday hero's mannerisms, layered over the shared locomotion poses:
 * hands-in-pockets swagger, and three signature moves on the right hand.
 * Directions are in character space (x = the character's left, y = up, z = front).
 */

export const GESTURES = [
  { name: "The 'this' hand", dur: 1.7 },
  { name: "Hair flick", dur: 1.4 },
  { name: "Shades adjust", dur: 1.25 },
] as const;
export const ROLL_KIND = 3;

const flat: HandShape = { thumb: 0.15, index: 0, middle: 0, ring: 0.05, pinky: 0.08 };
const relaxed: HandShape = { thumb: 0.3, index: 0.35, middle: 0.4, ring: 0.45, pinky: 0.5 };
const pocket: HandShape = { thumb: 0.2, index: 0.55, middle: 0.6, ring: 0.65, pinky: 0.7 };
const pointing: HandShape = { thumb: 0.55, index: 0, middle: 0.75, ring: 1, pinky: 1 };

/** Left-hand pocket pose; the right mirrors it. */
const POCKET_L: ArmTarget = { upper: [0.22, -0.95, -0.2], fore: [-0.08, -0.82, 0.56], fingers: [-0.06, -0.92, 0.38], palm: [-0.95, 0.1, 0.25] };
const mirrorArm = (a: ArmTarget): ArmTarget => ({ upper: [-a.upper[0], a.upper[1], a.upper[2]], fore: [-a.fore[0], a.fore[1], a.fore[2]], fingers: [-a.fingers[0], a.fingers[1], a.fingers[2]], palm: [-a.palm[0], a.palm[1], a.palm[2]] });
const POCKET_R = mirrorArm(POCKET_L);

export function gestureArm(kind: number, t: number): { arm: ArmTarget; hand: HandShape; head: { turn: number; nod: number; tilt: number } } {
  if (kind === 0) {
    // Forearm level across the body, palm flat and down, a small side-to-side "this".
    const sway = Math.sin(t * 8) * 0.18 * ramp(t, 0.35, 0.55);
    const fore = normalize([0.78 + sway, 0.04, 0.62]);
    return { arm: { upper: [-0.22, -0.52, 0.83], fore, fingers: normalize([fore[0], 0.0, fore[2]]), palm: [0, -1, 0] }, hand: flat, head: { turn: -0.12, nod: 0.12, tilt: 0.08 } };
  }
  if (kind === 1) {
    // Elbow high and out, hand running back through the hair.
    const back = ramp(t, 0.3, 1.0);
    const fore = normalize([0.85, 0.42 - back * 0.1, -0.2 - back * 0.3]);
    return { arm: { upper: [-0.68, 0.62, 0.36], fore, fingers: normalize([0.35, 0.3, -0.85]), palm: [0.3, -0.85, 0.4] }, hand: relaxed, head: { turn: 0.15, nod: -0.12 + back * 0.15, tilt: -0.22 } };
  }
  // Index finger pushes the shades up the bridge of the nose.
  return { arm: { upper: [-0.12, -0.62, 0.77], fore: normalize([0.5, 0.82, 0.28]), fingers: normalize([0.3, 0.8, 0.5]), palm: [0.88, -0.1, -0.45] }, hand: pointing, head: { turn: 0, nod: -0.08, tilt: 0 } };
}

const mixHand = (a: HandShape, b: HandShape, w: number): HandShape => ({
  thumb: a.thumb + (b.thumb - a.thumb) * w,
  index: a.index + (b.index - a.index) * w,
  middle: a.middle + (b.middle - a.middle) * w,
  ring: a.ring + (b.ring - a.ring) * w,
  pinky: a.pinky + (b.pinky - a.pinky) * w,
});

/**
 * Applies the human's arms and head on top of locomotion targets.
 * `pockets`: 0..1 (walking or idle swagger). `gesture`: kind and seconds since it started.
 */
export function humanLayer(base: BodyTargets, pockets: number, gesture: { kind: number; t: number } | null): { targets: BodyTargets; head: { turn: number; nod: number; tilt: number } } {
  let left = blendArm([[POCKET_L, pockets]], base.leftArm);
  let right = blendArm([[POCKET_R, pockets]], base.rightArm);
  let leftHand = mixHand(base.hands?.left ?? relaxed, pocket, pockets);
  let rightHand = mixHand(base.hands?.right ?? relaxed, pocket, pockets);
  let head = { turn: 0, nod: 0, tilt: 0 };
  if (gesture && gesture.kind < GESTURES.length) {
    const dur = GESTURES[gesture.kind].dur;
    const w = Math.min(ramp(gesture.t, 0, 0.25), 1 - ramp(gesture.t, dur - 0.35, dur));
    if (w > 0) {
      const g = gestureArm(gesture.kind, gesture.t);
      right = blendArm([[g.arm, w]], right);
      rightHand = mixHand(rightHand, g.hand, w);
      // The free hand stays casually in its pocket during a move.
      left = blendArm([[POCKET_L, w * 0.8]], left);
      leftHand = mixHand(leftHand, pocket, w * 0.8);
      head = { turn: g.head.turn * w, nod: g.head.nod * w, tilt: g.head.tilt * w };
    }
  }
  return { targets: { ...base, leftArm: left, rightArm: right, hands: { left: leftHand, right: rightHand } }, head };
}

export const isGesturing = (kind: number, t: number) => kind < GESTURES.length && t < GESTURES[kind].dur;

/** Index and middle together and straight, ring and pinky curled, thumb across them. */
const twoFingers: HandShape = { thumb: 0.85, index: 0, middle: 0.02, ring: 1, pinky: 1 };
// Elbow out and forward at shoulder height, forearm folded in so the fingertips rest on the brow.
const SALUTE_BROW: ArmTarget = { upper: normalize([-0.72, 0.2, 0.66]), fore: normalize([0.86, 0.42, 0.28]), fingers: normalize([0.72, 0.62, 0.3]), palm: normalize([-0.08, -0.42, 0.9]) };
// The flick: the forearm swings out and forward, two fingers pointing at whoever he's greeting.
const SALUTE_OUT: ArmTarget = { upper: normalize([-0.8, 0.08, 0.6]), fore: normalize([-0.05, 0.62, 0.78]), fingers: normalize([-0.35, 0.45, 0.82]), palm: normalize([-0.3, -0.3, 0.9]) };
export const SALUTE_DUR = 1.55;

/**
 * The casual two-finger salute: the hand comes up to the brow, two fingers touch it, a short
 * hold, then a flick out towards whoever he's greeting, and the arm goes back down.
 * Returns the arm, the hand and how much of it to apply (0..1) at t seconds in.
 */
export function saluteArm(t: number): { arm: ArmTarget; hand: HandShape; w: number } {
  const flick = ramp(t, 0.62, 0.92);
  const k = flick * flick * (3 - 2 * flick);
  const arm = blendArm(
    [
      [SALUTE_BROW, 1 - k],
      [SALUTE_OUT, k],
    ],
    SALUTE_BROW,
  );
  const w = Math.min(ramp(t, 0, 0.32), 1 - ramp(t, SALUTE_DUR - 0.45, SALUTE_DUR));
  return { arm, hand: twoFingers, w: w * w * (3 - 2 * w) };
}

/** Blends a gesture's arm and hand into a pose's right side by w. */
export function layerRight(base: BodyTargets, arm: ArmTarget, hand: HandShape, w: number): BodyTargets {
  if (w <= 0) return base;
  return { ...base, rightArm: blendArm([[arm, w]], base.rightArm), hands: { left: base.hands?.left ?? relaxed, right: mixHand(base.hands?.right ?? relaxed, hand, w) } };
}
