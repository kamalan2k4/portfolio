import { blendArm, blendLeg, mirrorArm, mirrorLeg, type ArmTarget, type BodyTargets, type HandShape, type LegTarget } from "../rig/posing";
import { normalize, type Vec3 } from "../rig/math";
import { aimArm } from "../rig/spiderPoses";

/**
 * Body language for the emotional Spider-Man trailer, as limb directions in the character's own
 * space (Y up, facing +Z, his left on +X) for the procedural solver. Written for the left side;
 * the right mirrors unless a move is one-sided.
 */

const arm = (upper: Vec3, fore: Vec3, fingers: Vec3, palm: Vec3): ArmTarget => ({ upper: normalize(upper), fore: normalize(fore), fingers: normalize(fingers), palm: normalize(palm) });
const leg = (thigh: Vec3, shin: Vec3, toe: Vec3): LegTarget => ({ thigh: normalize(thigh), shin: normalize(shin), toe: normalize(toe) });
const hands = (l: HandShape, r: HandShape = l) => ({ left: l, right: r });
const curl = (k: number, thumb = k * 0.7): HandShape => ({ thumb, index: k, middle: k * 1.05, ring: k * 1.08, pinky: k * 1.1 });

const both = (a: ArmTarget, l: LegTarget, lean: number, h: HandShape): BodyTargets => ({ leftArm: a, rightArm: mirrorArm(a), leftLeg: l, rightLeg: mirrorLeg(l), lean, hands: hands(h) });

/** Blend of two whole poses (t = 0 → a, 1 → b). */
export function mixPose(a: BodyTargets, b: BodyTargets, t: number): BodyTargets {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const w = (x: number) => Math.max(1e-4, x);
  const mh = (p?: HandShape, q?: HandShape): HandShape | undefined => {
    if (!p || !q) return q ?? p;
    const k = (key: keyof HandShape) => p[key] + (q[key] - p[key]) * t;
    return { thumb: k("thumb"), index: k("index"), middle: k("middle"), ring: k("ring"), pinky: k("pinky") };
  };
  return {
    leftArm: blendArm([[a.leftArm, w(1 - t)], [b.leftArm, w(t)]], a.leftArm),
    rightArm: blendArm([[a.rightArm, w(1 - t)], [b.rightArm, w(t)]], a.rightArm),
    leftLeg: blendLeg([[a.leftLeg, w(1 - t)], [b.leftLeg, w(t)]], a.leftLeg),
    rightLeg: blendLeg([[a.rightLeg, w(1 - t)], [b.rightLeg, w(t)]], a.rightLeg),
    lean: a.lean + (b.lean - a.lean) * t,
    hands: a.hands && b.hands ? { left: mh(a.hands.left, b.hands.left)!, right: mh(a.hands.right, b.hands.right)! } : (b.hands ?? a.hands),
  };
}

// ---------------------------------------------------------------- sitting on the lip

/** Legs over the drop: thighs out level, shins hanging, a slow out-of-step swing. */
function hangingLegs(clock: number, spread = 0.18, swing = 0.06): [LegTarget, LegTarget] {
  const s = (k: number) => swing * Math.sin(clock * 0.9 + k);
  return [leg([spread, -0.05, 0.98], [0.04, -0.97, 0.16 + s(0)], [0.02, -0.5, 0.86]), mirrorLeg(leg([spread, -0.05, 0.98], [0.04, -0.97, 0.16 + s(2.1)], [0.02, -0.5, 0.86]))];
}

/**
 * Reference pose 2: on the lip, the phone in both gloved hands at his lap, forearms in, the
 * shoulders rounded over it and the head down to the screen.
 */
export function sitPhone(clock: number, breath: number): BodyTargets {
  const [l, r] = hangingLegs(clock, 0.2);
  const b = 0.015 * breath;
  const a = arm([0.2, -0.86, 0.46], [-0.5, 0.12 + b, 0.86], [-0.35, 0.35, 0.86], [-0.55, 0.8, 0.1]);
  return { leftArm: a, rightArm: mirrorArm(a), leftLeg: l, rightLeg: r, lean: 0.34 + 0.02 * breath, hands: hands(curl(0.42, 0.2)) };
}

/** The thumb taps the screen off: the right forearm lifts a touch. */
export function sitPhoneOff(clock: number, breath: number, tap: number): BodyTargets {
  const p = sitPhone(clock, breath);
  const r = mirrorArm(arm([0.2, -0.86, 0.46], [-0.5, 0.2 + 0.1 * tap, 0.84], [-0.3, 0.45, 0.84], [-0.55, 0.8, 0.1]));
  return { ...p, rightArm: r, hands: hands(curl(0.42, 0.2), { ...curl(0.42), thumb: 0.2 + 0.5 * tap }) };
}

/** Putting it away: the right hand carries it back to the hip (a suit pocket); the left drops to the thigh. */
export function sitStow(clock: number, breath: number, k: number): BodyTargets {
  const p = sitPhone(clock, breath);
  const hip = arm([-0.3, -0.92, -0.25], [-0.15, -0.6, 0.78], [-0.1, -0.85, 0.5], [0.95, 0, 0]);
  const thigh = arm([0.18, -0.9, 0.38], [0.1, -0.45, 0.89], [0.05, -0.7, 0.7], [0, -1, 0.1]);
  return {
    ...p,
    leftArm: blendArm([[p.leftArm, 1 - k + 1e-4], [thigh, k + 1e-4]], thigh),
    rightArm: blendArm([[p.rightArm, 1 - k + 1e-4], [mirrorArm(hip), k + 1e-4]], hip),
    lean: 0.34 - 0.08 * k,
  };
}

/**
 * Reference pose 1: slumped, elbows near the thighs, hands loose between the legs, the back
 * rounded and the head hanging. `breath` rises and falls the shoulders.
 */
export function sitSlump(clock: number, breath: number): BodyTargets {
  const [l, r] = hangingLegs(clock, 0.23, 0.035);
  const b = 0.03 * breath;
  const a = arm([0.12, -0.78 + b, 0.6], [-0.3, -0.93, 0.18], [-0.32, -0.9, 0.2], [-0.95, 0, 0.12]);
  return { leftArm: a, rightArm: mirrorArm(a), leftLeg: l, rightLeg: r, lean: 0.62 + 0.03 * breath, hands: hands(curl(0.35, 0.25)) };
}

/** Hands planted beside the hips, arms straight, ready to push: the legs still over the lip. */
export function sitPlant(clock: number): BodyTargets {
  const [l, r] = hangingLegs(clock, 0.16, 0.02);
  const a = arm([0.36, -0.93, 0.05], [0.3, -0.95, 0.05], [0.15, -0.3, 0.94], [0, -1, 0]);
  return { leftArm: a, rightArm: mirrorArm(a), leftLeg: l, rightLeg: r, lean: 0.1, hands: hands(curl(0.15, 0.05)) };
}

/** Mid-swing back over the lip: knees drawn up to the chest, shins folded, hands on the roof. */
export function sitTuck(): BodyTargets {
  const a = arm([0.38, -0.92, -0.1], [0.32, -0.94, -0.06], [0.1, -0.3, 0.95], [0, -1, 0]);
  return both(a, leg([0.18, 0.55, 0.82], [0.06, -0.55, -0.83], [0, -0.85, 0.5]), -0.12, curl(0.15, 0.05));
}

/** Sitting on the roof, knees up and feet flat in front, hands behind. */
export function sitKnees(): BodyTargets {
  const a = arm([0.3, -0.85, -0.42], [0.18, -0.9, -0.38], [0.05, -0.3, -0.95], [0, -1, 0]);
  return both(a, leg([0.16, 0.45, 0.88], [0.04, -0.85, -0.52], [0, -0.3, 0.95]), -0.08, curl(0.15, 0.05));
}

/** Rising: weight over the feet, knees bent, one hand pushing off the knee. */
export function rise(k: number): BodyTargets {
  const crouchArm = arm([0.25, -0.75, 0.6], [0.1, -0.85, 0.5], [0.05, -0.8, 0.6], [0, -0.9, 0.3]);
  const crouchLeg = leg([0.12, -0.45, 0.88], [0.05, -0.88, -0.48], [0, -0.3, 0.95]);
  const crouch = both(crouchArm, crouchLeg, 0.5, curl(0.25));
  return mixPose(crouch, stand(0, 0), k);
}

/** Standing, heavy: shoulders a little forward, arms hanging. */
export function stand(clock: number, weight = 1): BodyTargets {
  const s = 0.02 * Math.sin(clock * 0.8);
  const a = arm([0.15, -0.99, 0.05 + s], [0.1, -0.98, 0.12 + s], [0.06, -0.95, 0.2], [-0.95, 0, 0.15]);
  return both(a, leg([0.07, -1, 0.01], [0.04, -1, -0.03], [0, -0.35, 0.94]), 0.08 * weight, curl(0.3));
}

// ---------------------------------------------------------------- moving

/**
 * Walk → jog → run on one cycle: k = 0 walking, 1 a hard run. Phase is in strides (one full
 * left + right cycle); the caller advances it by distance / stride so the feet don't slide.
 * Returns the pose and the pelvis bounce (m, down positive).
 */
export function gait(phase: number, k: number): { pose: BodyTargets; bounce: number } {
  const s = Math.sin(phase * Math.PI * 2);
  const amp = 0.32 + 0.42 * k;
  const fold = 0.15 + 0.85 * k;
  const legOf = (side: number, sn: number): LegTarget =>
    leg([side * 0.06, -0.9, amp * sn], [side * 0.04, -0.92, -0.08 - fold * Math.max(0, -sn) - 0.15 * k], [0, -0.3 - 0.2 * k * Math.max(0, -sn), 0.95]);
  const armAmp = 0.22 + 0.38 * k;
  const armOf = (side: number, sn: number): ArmTarget =>
    arm([side * (0.18 + 0.05 * k), -0.92, -armAmp * sn], [side * 0.12, -0.85 + 0.75 * k, 0.25 + 0.5 * k - 0.35 * k * sn], [side * 0.05, -0.6 + 0.6 * k, 0.6 + 0.4 * k], [-side * 0.95, 0, 0.1]);
  const fist = curl(0.3 + 0.55 * k);
  return {
    pose: { leftArm: armOf(1, s), rightArm: armOf(-1, -s), leftLeg: legOf(1, s), rightLeg: legOf(-1, -s), lean: 0.06 + 0.3 * k, hands: hands(fist) },
    // Lowest as each foot passes under (twice a stride).
    bounce: (0.02 + 0.05 * k) * (0.5 + 0.5 * Math.cos(phase * Math.PI * 4)),
  };
}

/** Tucked tight for a somersault or a roll: knees to the chest, hands at the shins. */
export function tuck(): BodyTargets {
  const a = arm([0.32, -0.3, 0.9], [-0.3, -0.6, 0.74], [-0.3, -0.8, 0.5], [-0.9, 0, -0.2]);
  return both(a, leg([0.12, 0.6, 0.79], [0.06, -0.62, -0.78], [0, -0.9, 0.4]), 0.55, curl(0.6));
}

/** The last stride off the edge: arms driving forward and up, the rear leg pushing long. */
export function takeoff(): BodyTargets {
  const a = arm([0.3, 0.35, 0.89], [0.25, 0.6, 0.76], [0.15, 0.6, 0.78], [0, -0.3, 0.95]);
  return {
    leftArm: a,
    rightArm: mirrorArm(a),
    leftLeg: leg([0.08, -0.2, 0.98], [0.04, -0.95, 0.3], [0, -0.3, 0.95]),
    rightLeg: leg([-0.06, -0.8, -0.6], [-0.04, -0.55, -0.83], [0, -0.85, -0.5]),
    lean: 0.25,
    hands: hands(curl(0.15)),
  };
}

/** In the air over the gap: arms wide for balance, legs cycling (a running long jump). */
export function flight(phase: number): BodyTargets {
  const s = Math.sin(phase * Math.PI * 2);
  const a = arm([0.88, 0.3, 0.35], [0.7, 0.62, 0.3], [0.55, 0.75, 0.3], [0, 0.2, 1]);
  return {
    leftArm: a,
    rightArm: mirrorArm(arm([0.88, 0.22, 0.4], [0.72, 0.55, 0.38], [0.55, 0.7, 0.4], [0, 0.2, 1])),
    leftLeg: leg([0.15, -0.55, 0.6 * s + 0.25], [0.05, -0.85, -0.5 * Math.max(0, -s) - 0.15], [0, -0.4, 0.9]),
    rightLeg: leg([-0.15, -0.55, -0.6 * s + 0.25], [-0.05, -0.85, -0.5 * Math.max(0, s) - 0.15], [0, -0.4, 0.9]),
    lean: 0.1,
    hands: hands(curl(0.05)),
  };
}

/** Coming down: legs reaching forward, knees soft, arms forward to balance. */
export function landing(k: number): BodyTargets {
  const reach = both(arm([0.45, -0.1, 0.89], [0.3, 0.1, 0.95], [0.2, 0.1, 0.97], [0, -0.9, 0.3]), leg([0.12, -0.6, 0.79], [0.05, -0.95, 0.1], [0, -0.3, 0.95]), 0.2, curl(0.2));
  const absorb = both(arm([0.3, -0.5, 0.8], [0.2, -0.4, 0.9], [0.1, -0.6, 0.8], [0, -0.9, 0.3]), leg([0.14, -0.35, 0.93], [0.05, -0.9, -0.42], [0, -0.3, 0.95]), 0.65, curl(0.3));
  return mixPose(reach, absorb, k);
}

/**
 * A speed vault over a low box: the left hand on top, the body tipped to the right, both legs
 * swung over together to the right side. k runs 0 → 1 across it.
 */
export function vault(k: number): BodyTargets {
  const plant = arm([0.2, -0.85, 0.48], [0.08, -0.98, 0.15], [0.05, -0.3, 0.95], [0, -1, 0]);
  const free = mirrorArm(arm([0.85, 0.3, -0.42], [0.7, 0.6, -0.35], [0.5, 0.7, -0.4], [0, 0.2, -1]));
  const over = leg([-0.55, -0.2, 0.81], [-0.3, -0.9, 0.3], [-0.2, -0.3, 0.93]);
  const p: BodyTargets = { leftArm: plant, rightArm: free, leftLeg: over, rightLeg: { ...over, thigh: normalize([-0.62, -0.32, 0.72]) }, lean: 0.35, hands: hands(curl(0.1), curl(0.1)) };
  const s = Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
  return mixPose(gait(0.25, 1).pose, p, s);
}

// ---------------------------------------------------------------- the air

/** Swinging on a web from one hand (the other flung back), aimed along `aim` (character space). */
export function swing(hand: "left" | "right", aim: Vec3, k = 1): BodyTargets {
  const web = aimArm(aim);
  const freeL = arm([0.78, 0.15, -0.6], [0.7, 0.45, -0.55], [0.55, 0.6, -0.55], [0, 0.2, -1]);
  const legL = leg([0.2, -0.35, 0.92], [0.06, -0.95, -0.3], [0, -0.85, 0.5]);
  const legR = leg([-0.12, -0.85, 0.5], [-0.05, -0.6, -0.8], [0, -0.9, -0.4]);
  const thwip: HandShape = { thumb: 0, index: 0, middle: 1, ring: 1, pinky: 0 };
  const spread = curl(0.05, 0);
  const p: BodyTargets =
    hand === "right"
      ? { rightArm: web, leftArm: freeL, leftLeg: legL, rightLeg: legR, lean: -0.1 * k, hands: { left: spread, right: thwip } }
      : { leftArm: web, rightArm: mirrorArm(freeL), leftLeg: mirrorLeg(legR), rightLeg: mirrorLeg(legL), lean: -0.1 * k, hands: { left: thwip, right: spread } };
  return p;
}

/**
 * Let go and opening up to the sky: arms spread wide and back, palms open to the air, chest
 * lifted, legs trailing loose and slightly bent.
 */
export function openSky(k: number, clock: number): BodyTargets {
  const drift = 0.04 * Math.sin(clock * 0.7);
  const a = arm([0.92, 0.1 + drift, -0.35], [0.85, 0.3 + drift, -0.42], [0.8, 0.35, -0.45], [0, 0.35, 0.95]);
  const l = leg([0.14, -0.95, -0.18], [0.06, -0.85, -0.52], [0, -0.75, -0.65]);
  const r = leg([-0.1, -0.92, 0.05], [-0.05, -0.8, -0.6], [0, -0.75, -0.65]);
  const open: BodyTargets = { leftArm: a, rightArm: mirrorArm({ ...a, upper: normalize([0.9, 0.18 - drift, -0.38]) }), leftLeg: l, rightLeg: r, lean: -0.28, hands: hands(curl(0.12, 0.05)) };
  return mixPose(swing("right", [0, 1, 0.2]), open, k);
}

/** Falling away, spent: limbs loose, arms drifting up as the air takes them. */
export function fallAway(clock: number): BodyTargets {
  const d = (k: number) => 0.06 * Math.sin(clock * 0.6 + k);
  const a = arm([0.85, 0.42 + d(0), 0.2], [0.7, 0.65 + d(1), 0.2], [0.55, 0.75, 0.25], [0, 0.4, 0.9]);
  const l = leg([0.16, -0.9, 0.3 + d(2)], [0.06, -0.8, -0.58], [0, -0.7, -0.7]);
  return { leftArm: a, rightArm: mirrorArm({ ...a, upper: normalize([0.85, 0.42 + d(3), 0.25]) }), leftLeg: l, rightLeg: mirrorLeg({ ...l, thigh: normalize([0.14, -0.88, 0.1 + d(4)]) }), lean: -0.2, hands: hands(curl(0.15, 0.05)) };
}
