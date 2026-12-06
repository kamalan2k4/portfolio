import { create } from "zustand";
import { useMotionPrefs } from "./prefs";
import { detachMotion, enableMotion, motion, type MotionStatus, recenter, resetMotionInput } from "./sensors";

/** UI-level motion state (rare changes only; live readings never go through React). */
export const useMotionUi = create<{ status: MotionStatus; onboarding: boolean; notice: string | null; set: (p: Partial<{ status: MotionStatus; onboarding: boolean; notice: string | null }>) => void }>((set) => ({
  status: "idle",
  onboarding: false,
  notice: null,
  set: (p) => set(p),
}));

/**
 * Turns motion controls on from a tap. With `onboard`, the full introduction and calibration
 * play; otherwise (a returning visitor) it just recalibrates. Denied or missing sensors leave
 * touch controls exactly as they are, with a short explanation.
 */
export async function startMotion(onboard: boolean) {
  const ui = useMotionUi.getState();
  ui.set({ status: "requesting", notice: null });
  const status = await enableMotion();
  ui.set({ status });
  useMotionPrefs.getState().set({ asked: true });
  if (status === "live") {
    if (useMotionPrefs.getState().mode === "touch") useMotionPrefs.getState().set({ mode: "hybrid" });
    if (onboard || !useMotionPrefs.getState().onboarded) {
      motion.hold = true;
      ui.set({ onboarding: true });
    } else {
      recenter();
      ui.set({ notice: "Hold your phone comfortably · recentering" });
    }
  } else if (status === "denied") {
    ui.set({ notice: "Motion access was declined. Touch controls stay on; you can try again under Controls." });
  } else {
    ui.set({ notice: "Motion sensors aren't available on this device. Touch controls stay on." });
  }
  return status;
}

export function finishOnboarding() {
  motion.hold = false;
  if (!motion.neutral.set && !motion.calib.on) recenter();
  useMotionPrefs.getState().set({ onboarded: true });
  useMotionUi.getState().set({ onboarding: false });
}

/** Leaving the game: listeners off, nothing stale for the next visit. */
export function stopMotion() {
  detachMotion();
  resetMotionInput();
  motion.hold = false;
  motion.status = "idle";
  motion.neutral.set = false;
  motion.calib.on = false;
  useMotionUi.getState().set({ status: "idle", onboarding: false, notice: null });
}
