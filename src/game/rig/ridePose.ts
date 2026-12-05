import { normalize } from "./math";
import type { BodyTargets, HandShape } from "./posing";

const grip: HandShape = { thumb: 0.6, index: 0.75, middle: 0.8, ring: 0.85, pinky: 0.85 };

/**
 * Sitting on a sport bike: knees forward and out, feet on the pegs, arms reaching to the bars,
 * the torso tucked forward. `tuck` (0..1) lowers the chest at speed. Character space.
 */
export function rideTargets(tuck: number, steer: number): BodyTargets {
  const lean = 0.35 + tuck * 0.35;
  // Steering: the inside hand pulls back a little.
  const arm = (side: 1 | -1) => {
    const pull = side * steer * 0.12;
    return {
      upper: normalize([0.24 * side, -0.5 + tuck * 0.15, 0.83 - pull]),
      fore: normalize([0.02 * side, -0.32 + tuck * 0.1, 0.95 + pull]),
      fingers: normalize([0.05 * side, -0.35, 0.9]),
      palm: normalize([0.1 * side, -0.98, 0.05]),
    };
  };
  const leg = (side: 1 | -1) => ({ thigh: normalize([0.22 * side, -0.32, 0.92]), shin: normalize([0.06 * side, -0.9, -0.42]), toe: normalize([0, -0.25, 0.97]) });
  return { leftArm: arm(1), rightArm: arm(-1), leftLeg: leg(1), rightLeg: leg(-1), lean, hands: { left: grip, right: grip } };
}
