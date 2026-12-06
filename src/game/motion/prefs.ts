import { create } from "zustand";

/**
 * Motion-control preferences, saved on this device. Only preferences are saved: never live
 * input, calibration or cinematic state (a new visit always starts neutral).
 */
export type ControlMode = "touch" | "motion" | "hybrid";
export type StuntFrequency = "off" | "low" | "normal" | "high";

export type MotionPrefs = {
  /** Touch: joystick and buttons. Motion: tilt steering plus action buttons. Hybrid: both. */
  mode: ControlMode;
  hSens: number;
  vSens: number;
  /** 0 light … 1 heavy filtering. */
  smoothing: number;
  /** Degrees of tilt ignored around neutral. */
  deadZone: number;
  /** Degrees of tilt for full input. */
  range: number;
  invertX: boolean;
  invertY: boolean;
  /** Camera banking with the tilt, 0 … 2. */
  bank: number;
  /** Double-shake gestures (off by default, so normal handling never triggers them). */
  shake: boolean;
  stunts: StuntFrequency;
  /** The motion offer was answered once; the full onboarding was seen once. */
  asked: boolean;
  onboarded: boolean;
};

export const MOTION_DEFAULTS: MotionPrefs = {
  mode: "hybrid",
  hSens: 1,
  vSens: 1,
  smoothing: 0.5,
  deadZone: 4,
  range: 30,
  invertX: false,
  invertY: false,
  bank: 1,
  shake: false,
  stunts: "normal",
  asked: false,
  onboarded: false,
};

const KEY = "ku.motion.v1";

function load(): MotionPrefs {
  if (typeof window === "undefined") return { ...MOTION_DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<MotionPrefs>;
    const out = { ...MOTION_DEFAULTS };
    for (const k of Object.keys(MOTION_DEFAULTS) as (keyof MotionPrefs)[]) {
      if (typeof raw[k] === typeof MOTION_DEFAULTS[k]) (out as Record<string, unknown>)[k] = raw[k];
    }
    return out;
  } catch {
    return { ...MOTION_DEFAULTS };
  }
}

export const useMotionPrefs = create<MotionPrefs & { set: (p: Partial<MotionPrefs>) => void; reload: () => void }>((set) => ({
  ...load(),
  set: (p) =>
    set((cur) => {
      const next = { ...cur, ...p };
      try {
        const save: Partial<MotionPrefs> = {};
        for (const k of Object.keys(MOTION_DEFAULTS) as (keyof MotionPrefs)[]) (save as Record<string, unknown>)[k] = next[k];
        localStorage.setItem(KEY, JSON.stringify(save));
      } catch {
        /* private mode: keep it for this visit */
      }
      return next;
    }),
  reload: () => set(load()),
}));

export const motionPrefs = { get: () => useMotionPrefs.getState() };

/** Automatic stunt shots: chance multiplier for the director (manual shots always play). */
export const STUNT_FREQ: Record<StuntFrequency, number> = { off: 0, low: 0.5, normal: 1, high: 1.6 };
