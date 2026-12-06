import { normalize, type Vec3 } from "../rig/math";
import { type ArmTarget, type BodyTargets, type HandShape, type LegTarget, mirrorArm, mirrorLeg } from "../rig/posing";

/**
 * Poses for the opening cinematics, in character space (x = the character's left, y = up,
 * z = front). The whole-body orientation (face-down skydive, head-first dive) is applied by
 * the caller; these only shape the limbs.
 */

const OPEN: HandShape = { thumb: 0.1, index: 0.08, middle: 0.1, ring: 0.14, pinky: 0.18 };
const FIST: HandShape = { thumb: 0.6, index: 0.9, middle: 0.92, ring: 0.92, pinky: 0.92 };
const add = (a: Vec3, b: Vec3): Vec3 => normalize([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);

/** Belly-down skydive: arms out in a W with palms to the ground, knees bent back. `t` animates the buffeting. */
export function skydivePose(t: number, intensity = 1): BodyTargets {
  const w = (k: number, f: number) => Math.sin(t * f + k) * 0.12 * intensity;
  const arm = (k: number): ArmTarget => ({
    upper: add([0.92, 0.3, 0.05], [0, w(k, 7), w(k + 1, 5)]),
    fore: add([0.3, 0.95, 0.05], [w(k + 2, 9), 0, w(k, 6)]),
    fingers: add([0.2, 0.96, 0.15], [w(k + 3, 11), 0, 0]),
    palm: [0, 0, 1],
  });
  const leg = (k: number): LegTarget => ({
    thigh: add([0.2, -0.96, -0.12], [w(k, 5) * 0.5, 0, 0]),
    shin: add([0.14, -0.62, -0.77], [0, w(k + 1, 6), 0]),
    toe: [0.05, -0.15, -0.98],
  });
  const r = mirrorArm(arm(2));
  const rl = mirrorLeg(leg(3));
  return { leftArm: arm(0), rightArm: r, leftLeg: leg(1), rightLeg: rl, lean: -0.25, hands: { left: OPEN, right: OPEN } };
}

/** Head-first dive: arms swept back along the body, legs together and straight. */
export function divePose(t: number): BodyTargets {
  const s = Math.sin(t * 12) * 0.04;
  const arm: ArmTarget = { upper: [0.28, -0.95, -0.12], fore: [0.2, -0.96, -0.2 + s], fingers: [0.15, -0.9, -0.4], palm: [-0.2, 0, -1] };
  const leg: LegTarget = { thigh: [0.04, -1, -0.05], shin: [0.03, -0.98, -0.18], toe: [0, -0.6, -0.8] };
  return { leftArm: arm, rightArm: mirrorArm(arm), leftLeg: leg, rightLeg: mirrorLeg(leg), lean: -0.15, hands: { left: OPEN, right: OPEN } };
}

/** Feet-first drop through the city sky: arms out for balance, one knee drawn up. */
export function dropPose(t: number): BodyTargets {
  const f = Math.sin(t * 9) * 0.08;
  const left: ArmTarget = { upper: add([0.88, -0.1, 0.25], [0, f, 0]), fore: add([0.75, 0.45, 0.35], [0, -f, 0]), fingers: [0.7, 0.5, 0.4], palm: [0, -1, 0.1] };
  const right: ArmTarget = mirrorArm({ upper: add([0.85, 0.05, -0.1], [0, -f, 0]), fore: add([0.7, 0.55, -0.2], [0, f, 0]), fingers: [0.65, 0.6, -0.2], palm: [0, -1, 0] });
  const leftLeg: LegTarget = { thigh: [0.1, -0.85, 0.5], shin: [0.06, -0.95, -0.3], toe: [0, -0.5, 0.86] };
  const rightLeg: LegTarget = mirrorLeg({ thigh: [0.06, -1, 0.02], shin: [0.04, -1, -0.06], toe: [0, -0.6, 0.8] });
  return { leftArm: left, rightArm: right, leftLeg, rightLeg, lean: 0.05, hands: { left: OPEN, right: OPEN } };
}

/**
 * The three-point superhero landing: right knee down, left foot planted forward, right fist
 * on the ground, left arm swept back. The caller lowers the pelvis by `LAND3_DROP`.
 */
export const LAND3_DROP = 0.56;
export function land3Pose(): BodyTargets {
  return {
    leftLeg: { thigh: [0.24, -0.32, 0.92], shin: [0.08, -0.98, -0.12], toe: [0.08, -0.2, 0.97] },
    rightLeg: { thigh: [-0.14, -0.97, -0.18], shin: [-0.05, -0.1, -0.99], toe: [0, -0.85, -0.5] },
    rightArm: { upper: [-0.12, -0.9, 0.42], fore: [-0.03, -0.99, 0.1], fingers: [0, -1, 0.05], palm: [0.3, 0, -0.95] },
    leftArm: { upper: [0.68, -0.3, -0.67], fore: [0.6, -0.12, -0.79], fingers: [0.5, -0.05, -0.86], palm: [0, -1, 0] },
    lean: 0.72,
    hands: { left: OPEN, right: FIST },
  };
}

/**
 * Standing to receive a suit: arms out and down from the body, palms back, feet apart.
 * The armour pieces and the nanotech suit are fitted to exactly this pose.
 */
export function suitStance(t = 0): BodyTargets {
  const b = Math.sin(t * 1.3) * 0.015;
  const arm: ArmTarget = { upper: [0.62, -0.78, 0.04], fore: [0.58, -0.8, 0.12 + b], fingers: [0.5, -0.84, 0.18], palm: [0.15, -0.3, -0.94] };
  const leg: LegTarget = { thigh: [0.14, -0.99, 0.02], shin: [0.1, -0.99, -0.03], toe: [0.12, -0.3, 0.95] };
  return { leftArm: arm, rightArm: mirrorArm(arm), leftLeg: leg, rightLeg: mirrorLeg(leg), lean: 0, hands: { left: OPEN, right: OPEN } };
}

/**
 * The suit stance, walking: arms held out from the body (so the armour pieces stay clear of
 * it), legs striding. `phase` advances with distance walked; `stride` 0..1 blends the step in.
 */
export function suitWalk(t: number, phase: number, stride: number): BodyTargets {
  const s = suitStance(t);
  if (stride <= 0) return s;
  const step = (p: number): LegTarget => {
    const sw = Math.sin(p) * 0.42 * stride;
    const lift = Math.max(0, Math.cos(p)) * 0.5 * stride;
    const thigh = normalize([0.1, -Math.cos(sw), Math.sin(sw)]);
    const shin = normalize([0.08, -Math.cos(sw - lift), Math.sin(sw - lift)]);
    return { thigh, shin, toe: normalize([0.1, -0.3 - lift * 0.4, 0.95]) };
  };
  s.leftLeg = step(phase * Math.PI * 2);
  s.rightLeg = mirrorLeg(step(phase * Math.PI * 2 + Math.PI));
  return s;
}

const mix = (a: Vec3, b: Vec3, k: number): Vec3 => normalize([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);

/** The suit stance with the right hand pressed flat on the chest emblem, blended in by `k` (0..1). */
export function chestTap(t: number, k: number): BodyTargets {
  const s = suitStance(t);
  if (k <= 0) return s;
  const r = s.rightArm;
  const tap: ArmTarget = { upper: [-0.3, -0.82, 0.48], fore: [0.9, 0.38, -0.2], fingers: [0.9, 0.42, -0.1], palm: [0, 0, -1] };
  s.rightArm = { upper: mix(r.upper, tap.upper, k), fore: mix(r.fore, tap.fore, k), fingers: mix(r.fingers, tap.fingers, k), palm: mix(r.palm, tap.palm, k) };
  return s;
}

/**
 * Down after a fall he didn't survive: face-down (the caller tips the body forward), one arm
 * flung past the head, the other by his side, one knee drawn up, palms on the ground.
 */
export function downPose(): BodyTargets {
  const left: ArmTarget = { upper: [0.55, 0.82, 0.12], fore: [0.35, 0.93, 0.1], fingers: [0.3, 0.94, 0.15], palm: [0, 0, 1] };
  const right: ArmTarget = { upper: [-0.22, -0.95, 0.15], fore: [-0.12, -0.97, 0.18], fingers: [-0.1, -0.96, 0.25], palm: [0, 0.1, 1] };
  const straight: LegTarget = { thigh: [0.1, -0.99, 0.05], shin: [0.08, -0.99, 0.05], toe: [0.1, -0.75, 0.65] };
  const bent: LegTarget = { thigh: [-0.45, -0.85, 0.2], shin: [-0.2, -0.8, -0.55], toe: [-0.1, -0.7, 0.7] };
  return { leftArm: left, rightArm: right, leftLeg: straight, rightLeg: bent, lean: 0, hands: { left: OPEN, right: OPEN } };
}

/** Under the parachute: both hands up on the steering toggles, legs together, a gentle sway. */
export function chutePose(t: number): BodyTargets {
  const s = Math.sin(t * 1.6) * 0.05;
  const left: ArmTarget = { upper: add([0.42, 0.9, 0.05], [0, 0, s]), fore: add([0.12, 0.98, 0.12], [0, 0, s]), fingers: [0.1, 0.98, 0.15], palm: [-0.95, 0, 0.2] };
  const right = mirrorArm({ upper: add([0.42, 0.9, 0.05], [0, 0, -s]), fore: add([0.12, 0.98, 0.12], [0, 0, -s]), fingers: [0.1, 0.98, 0.15], palm: [-0.95, 0, 0.2] });
  const leg: LegTarget = { thigh: [0.06, -0.96, 0.27], shin: [0.04, -0.97, -0.22], toe: [0, -0.6, 0.8] };
  return { leftArm: left, rightArm: right, leftLeg: leg, rightLeg: mirrorLeg(leg), lean: 0.02, hands: { left: FIST, right: FIST } };
}
