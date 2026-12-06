import { motionPrefs } from "./prefs";

/**
 * Device motion controls: one central set of sensor listeners, outside React. Readings are
 * processed per frame by `stepMotion`, which the game loop calls. The pipeline:
 *
 *   DeviceOrientation (β, γ) → gravity in the device frame → screen correction (portrait and
 *   both landscapes) → tilt relative to the calibrated neutral → frame-rate-independent
 *   filtering → dead zone and tilt range → sensitivity and inversion → resume ramp → `motion.out`
 *
 * Steering works from the gravity direction alone, so the compass heading (α), which drifts
 * on many phones, is never used. Character adapters (adapters.ts) turn `motion.out` into
 * movement for the fixed-step physics.
 */

export type MotionStatus = "idle" | "requesting" | "live" | "denied" | "unsupported";

const DEG = Math.PI / 180;

export type Vec3 = { x: number; y: number; z: number };

/** Unit gravity (pointing down) in the device frame from DeviceOrientation β and γ, in degrees. */
export function gravityFromOrientation(beta: number, gamma: number, out: Vec3): Vec3 {
  const b = beta * DEG;
  const g = gamma * DEG;
  out.x = Math.cos(b) * Math.sin(g);
  out.y = -Math.sin(b);
  out.z = -Math.cos(b) * Math.cos(g);
  return out;
}

/** Device frame → screen frame, for a screen rotated `angle` degrees (screen.orientation.angle). */
export function toScreen(g: Vec3, angle: number, out: Vec3): Vec3 {
  const a = angle * DEG;
  const c = Math.round(Math.cos(a) * 1e6) / 1e6;
  const s = Math.round(Math.sin(a) * 1e6) / 1e6;
  const x = g.x * c - g.y * s;
  const y = g.x * s + g.y * c;
  out.x = x;
  out.y = y;
  out.z = g.z;
  return out;
}

/**
 * Tilt angles (degrees) from screen-frame gravity: `roll` is the left/right tilt (right side
 * down is positive), `pitch` the forward/back tilt (top edge away from you is positive).
 */
export function tiltAngles(s: Vec3) {
  const roll = Math.asin(Math.max(-1, Math.min(1, s.x))) / DEG;
  const pitch = Math.atan2(-s.z, -s.y) / DEG;
  return { roll, pitch };
}

/** Wraps an angle difference into [-180, 180). */
export const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** Tilt (degrees from neutral) → analogue input in [-1, 1]: dead zone, then the full-input range. */
export function shapeTilt(deg: number, dead: number, range: number) {
  const a = Math.abs(deg);
  if (a <= dead) return 0;
  const v = Math.min(1, (a - dead) / Math.max(1, range - dead));
  // A softer centre for fine control, still reaching 1 at full range.
  return Math.sign(deg) * v * (0.6 + 0.4 * v);
}

/** Frame-rate-independent exponential smoothing towards `target` at `rate` per second. */
export const smoothTo = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/**
 * Deliberate double-shake recognition on linear acceleration (gravity removed): two strong
 * peaks 0.12–0.7 s apart. Walking, turning and single jolts don't count; a cooldown follows.
 */
export class ShakeDetector {
  threshold = 17; // m/s², well above walking and normal handling (~2–6)
  minGap = 0.12;
  maxGap = 0.7;
  refractory = 0.1;
  cooldown = 2.5;
  private first = -Infinity;
  private last = -Infinity;
  private fired = -Infinity;
  /** Feeds one sample (magnitude in m/s², time in seconds); true when a double shake completes. */
  push(mag: number, t: number) {
    if (mag < this.threshold) return false;
    if (t - this.last < this.refractory) {
      this.last = t; // the same peak, still above the threshold
      return false;
    }
    this.last = t;
    const gap = t - this.first;
    if (gap >= this.minGap && gap <= this.maxGap) {
      this.first = -Infinity;
      if (t - this.fired < this.cooldown) return false;
      this.fired = t;
      return true;
    }
    this.first = t;
    return false;
  }
  reset() {
    this.first = this.last = -Infinity;
  }
}

const CALIB_WINDOW = 0.7; // s of steady readings
const CALIB_STEADY = 1.5; // max standard deviation (degrees)
const CALIB_MAX = 3; // s before accepting an unsteady hold
const STALE_MS = 400;

type Sample = { t: number; roll: number; pitch: number };

export const motion = {
  status: "idle" as MotionStatus,
  /** Latest raw tilt (degrees, screen frame, not yet relative). */
  roll: 0,
  pitch: 0,
  /** Screen rotation used for the latest reading. */
  angle: 0,
  lastReading: 0,
  readings: 0,
  neutral: { roll: 0, pitch: 0, set: false },
  calib: { on: false, t0: 0, progress: 0, steady: true, samples: [] as Sample[] },
  /** Filtered tilt relative to neutral (degrees). */
  rel: { roll: 0, pitch: 0 },
  /** Shaped input before the gameplay gate: shown by the practice gauge. */
  preview: { x: 0, y: 0 },
  /** The analogue input the game reads: x right +, y forward +, in [-1, 1]. */
  out: { x: 0, y: 0 },
  /** 0 → 1 over a moment after control returns, so a held tilt eases in instead of snapping. */
  gain: 0,
  active: false,
  /** Set by the UI while the onboarding or a motion menu is open: steering pauses. */
  hold: false,
  shakes: 0,
  /** Dev and tests: count of handled orientation changes and recalibrations. */
  recalibrations: 0,
};

const shake = new ShakeDetector();
const grav: Vec3 = { x: 0, y: -1, z: 0 };
const scr: Vec3 = { x: 0, y: -1, z: 0 };
let hiddenAt = 0;
let attached = false;
let hpX = 0;
let hpY = 0;
let hpZ = 0;

export function screenAngle() {
  if (typeof window === "undefined") return 0;
  const so = screen.orientation?.angle;
  const legacy = (window as unknown as { orientation?: number }).orientation;
  const a = typeof so === "number" ? so : typeof legacy === "number" ? legacy : 0;
  return ((a % 360) + 360) % 360;
}

function onOrientation(e: DeviceOrientationEvent) {
  if (e.beta == null || e.gamma == null) return;
  motion.angle = screenAngle();
  toScreen(gravityFromOrientation(e.beta, e.gamma, grav), motion.angle, scr);
  const { roll, pitch } = tiltAngles(scr);
  motion.roll = roll;
  motion.pitch = pitch;
  motion.lastReading = performance.now();
  motion.readings++;
  if (motion.calib.on) calibrationSample(motion.lastReading / 1000, roll, pitch);
}

function calibrationSample(t: number, roll: number, pitch: number) {
  const c = motion.calib;
  c.samples.push({ t, roll, pitch });
  while (c.samples.length && t - c.samples[0].t > CALIB_WINDOW) c.samples.shift();
  const span = c.samples.length ? t - c.samples[0].t : 0;
  const n = c.samples.length;
  const mean = (k: "roll" | "pitch") => c.samples.reduce((s, x) => s + x[k], 0) / n;
  const mr = mean("roll");
  const mp = mean("pitch");
  const sd = Math.sqrt(c.samples.reduce((s, x) => s + (x.roll - mr) ** 2 + wrapDeg(x.pitch - mp) ** 2, 0) / Math.max(1, n));
  const elapsed = t - c.t0;
  c.steady = sd < CALIB_STEADY;
  c.progress = c.steady ? Math.min(0.99, span / CALIB_WINDOW) : Math.min(c.progress, 0.5);
  if ((c.steady && span >= CALIB_WINDOW * 0.95 && n >= 8) || (elapsed > CALIB_MAX && n >= 4)) {
    motion.neutral.roll = mr;
    motion.neutral.pitch = mp;
    motion.neutral.set = true;
    c.on = false;
    c.progress = 1;
    motion.rel.roll = motion.rel.pitch = 0;
    motion.gain = 0;
  }
}

/** Captures the current holding position as neutral (RECENTER CONTROLS). */
export function recenter() {
  const c = motion.calib;
  c.on = true;
  c.t0 = performance.now() / 1000;
  c.progress = 0;
  c.steady = true;
  c.samples = [];
  motion.gain = 0;
  motion.recalibrations++;
}

function onMotion(e: DeviceMotionEvent) {
  if (!motionPrefs.get().shake) return;
  let x: number;
  let y: number;
  let z: number;
  const a = e.acceleration;
  if (a && a.x != null && a.y != null && a.z != null) {
    x = a.x;
    y = a.y;
    z = a.z;
  } else {
    // No linear acceleration: high-pass the gravity-included reading instead.
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null || g.z == null) return;
    hpX += (g.x - hpX) * 0.1;
    hpY += (g.y - hpY) * 0.1;
    hpZ += (g.z - hpZ) * 0.1;
    x = g.x - hpX;
    y = g.y - hpY;
    z = g.z - hpZ;
  }
  if (shake.push(Math.hypot(x, y, z), performance.now() / 1000)) motion.shakes++;
}

function onScreenTurn() {
  // A new holding position: drop stale input and capture neutral again.
  motion.rel.roll = motion.rel.pitch = 0;
  motion.gain = 0;
  if (motion.status === "live") recenter();
}

function onVisibility() {
  if (document.hidden) {
    hiddenAt = performance.now();
    motion.lastReading = 0;
    motion.rel.roll = motion.rel.pitch = 0;
    motion.gain = 0;
    shake.reset();
  } else if (motion.status === "live" && hiddenAt && performance.now() - hiddenAt > 10000) {
    // Away for a while: the phone is probably held differently now.
    recenter();
  }
}

function attach() {
  if (attached) return;
  attached = true;
  window.addEventListener("deviceorientation", onOrientation);
  window.addEventListener("devicemotion", onMotion);
  screen.orientation?.addEventListener?.("change", onScreenTurn);
  window.addEventListener("orientationchange", onScreenTurn);
  document.addEventListener("visibilitychange", onVisibility);
}

export function detachMotion() {
  if (!attached) return;
  attached = false;
  window.removeEventListener("deviceorientation", onOrientation);
  window.removeEventListener("devicemotion", onMotion);
  screen.orientation?.removeEventListener?.("change", onScreenTurn);
  window.removeEventListener("orientationchange", onScreenTurn);
  document.removeEventListener("visibilitychange", onVisibility);
}

type PermissionFn = { requestPermission?: () => Promise<"granted" | "denied" | "default"> };

/**
 * Turns the sensors on. Must be called from a tap (iOS asks for permission then). Resolves
 * once a real reading has arrived (live), or with denied / unsupported. Never blocks play.
 */
export async function enableMotion(): Promise<MotionStatus> {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return (motion.status = "unsupported");
  if (motion.status === "live") return "live";
  motion.status = "requesting";
  const DOE = DeviceOrientationEvent as unknown as PermissionFn;
  const DME = (typeof DeviceMotionEvent !== "undefined" ? DeviceMotionEvent : {}) as unknown as PermissionFn;
  if (typeof DOE.requestPermission === "function") {
    try {
      // Both requests start inside the tap; iOS shows one prompt for motion and orientation.
      const [o] = await Promise.all([DOE.requestPermission(), DME.requestPermission?.().catch(() => "denied")]);
      if (o !== "granted") return (motion.status = "denied");
    } catch {
      return (motion.status = "denied");
    }
  }
  attach();
  // Verify there is a real sensor: many desktops fire one empty event, or none.
  const before = motion.readings;
  const ok = await new Promise<boolean>((resolve) => {
    const t0 = performance.now();
    const check = () => {
      if (motion.readings > before) resolve(true);
      else if (performance.now() - t0 > 1500) resolve(false);
      else setTimeout(check, 50);
    };
    check();
  });
  if (!ok) {
    detachMotion();
    return (motion.status = "unsupported");
  }
  return (motion.status = "live");
}

/**
 * Per-frame processing. `active` is the gameplay gate: false during cinematics, menus and the
 * onboarding, which zeroes the output and restarts the ease-in.
 */
export function stepMotion(dt: number, active: boolean) {
  const p = motionPrefs.get();
  const fresh = motion.status === "live" && motion.neutral.set && !motion.calib.on && performance.now() - motion.lastReading < STALE_MS;
  const tr = fresh ? motion.roll - motion.neutral.roll : 0;
  const tp = fresh ? wrapDeg(motion.pitch - motion.neutral.pitch) : 0;
  // Smoothing 0 → light filtering (fast), 1 → heavy (slow).
  const rate = 30 - p.smoothing * 24;
  motion.rel.roll = smoothTo(motion.rel.roll, tr, rate, dt);
  motion.rel.pitch = smoothTo(motion.rel.pitch, tp, rate, dt);
  const range = p.range;
  const x = Math.max(-1, Math.min(1, shapeTilt(motion.rel.roll, p.deadZone, range) * p.hSens)) * (p.invertX ? -1 : 1);
  const y = Math.max(-1, Math.min(1, shapeTilt(motion.rel.pitch, p.deadZone, range) * p.vSens)) * (p.invertY ? -1 : 1);
  motion.preview.x = x;
  motion.preview.y = y;
  motion.active = active && fresh;
  motion.gain = motion.active ? Math.min(1, motion.gain + dt / 0.6) : 0;
  motion.out.x = x * motion.gain;
  motion.out.y = y * motion.gain;
}

/** One double shake since the last call (consumed). */
export function takeShake() {
  if (motion.shakes <= 0) return false;
  motion.shakes = 0;
  return true;
}

/** Clears live input (a new visit, a reset); keeps the status and preferences. */
export function resetMotionInput() {
  motion.rel.roll = motion.rel.pitch = 0;
  motion.out.x = motion.out.y = 0;
  motion.gain = 0;
  motion.shakes = 0;
  shake.reset();
}
