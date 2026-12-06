import { describe, expect, it } from "vitest";
import { pad } from "../input";
import { ctl, updateControls } from "./adapters";
import { gravityFromOrientation, motion, ShakeDetector, shapeTilt, smoothTo, tiltAngles, toScreen, type Vec3 } from "./sensors";

const v = (): Vec3 => ({ x: 0, y: 0, z: 0 });
/** Screen tilt for a reading at a given screen rotation. */
const tilt = (beta: number, gamma: number, angle = 0) => tiltAngles(toScreen(gravityFromOrientation(beta, gamma, v()), angle, v()));

describe("orientation → screen tilt", () => {
  it("phone upright in portrait: gravity straight down the screen", () => {
    const g = gravityFromOrientation(90, 0, v());
    expect(g.x).toBeCloseTo(0);
    expect(g.y).toBeCloseTo(-1);
    expect(g.z).toBeCloseTo(0);
  });
  it("flat on a table, screen up: gravity into the back", () => {
    const g = gravityFromOrientation(0, 0, v());
    expect(g.z).toBeCloseTo(-1);
  });
  it("portrait: tipping the top away reads as forward, right side down as right", () => {
    const n = tilt(60, 0);
    expect(tilt(40, 0).pitch - n.pitch).toBeCloseTo(20, 0); // β falls as the top tips away
    // Turning the phone like a wheel (about the screen normal) 20° right / left at that hold.
    const wheel = (deg: number) => tiltAngles({ x: 0.866 * Math.sin((deg * Math.PI) / 180), y: -0.866 * Math.cos((deg * Math.PI) / 180), z: -0.5 });
    expect(wheel(20).roll - n.roll).toBeGreaterThan(15);
    expect(wheel(-20).roll - n.roll).toBeLessThan(-15);
    // ...without reading as forward/back.
    expect(Math.abs(wheel(20).pitch - n.pitch)).toBeLessThan(3);
  });
  it("landscape (screen rotated 90°): the device's top edge is the player's left", () => {
    // Held upright in landscape, rotated anticlockwise: device +x points up.
    const up = tiltAngles(toScreen({ x: -1, y: 0, z: 0 }, 90, v()));
    expect(up.roll).toBeCloseTo(0);
    expect(up.pitch).toBeCloseTo(0);
    // Tipping the right side (device −y end) down moves gravity towards screen +x.
    const right = tiltAngles(toScreen({ x: -0.95, y: -0.31, z: 0 }, 90, v()));
    expect(right.roll).toBeGreaterThan(15);
  });
  it("the other landscape (270°) mirrors it", () => {
    const up = tiltAngles(toScreen({ x: 1, y: 0, z: 0 }, 270, v()));
    expect(up.roll).toBeCloseTo(0);
    expect(up.pitch).toBeCloseTo(0);
    const right = tiltAngles(toScreen({ x: 0.95, y: 0.31, z: 0 }, 270, v()));
    expect(right.roll).toBeGreaterThan(15);
  });
  it("upside-down portrait (180°)", () => {
    const up = tiltAngles(toScreen({ x: 0, y: 1, z: 0 }, 180, v()));
    expect(up.roll).toBeCloseTo(0);
    expect(up.pitch).toBeCloseTo(0);
  });
});

describe("shaping and filtering", () => {
  it("ignores the dead zone and saturates at the full range", () => {
    expect(shapeTilt(3.5, 4, 30)).toBe(0);
    expect(shapeTilt(-3.9, 4, 30)).toBe(0);
    expect(shapeTilt(30, 4, 30)).toBeCloseTo(1);
    expect(shapeTilt(-45, 4, 30)).toBeCloseTo(-1);
    const half = shapeTilt(17, 4, 30);
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.6);
    // Monotonic: more tilt, more input.
    expect(shapeTilt(20, 4, 30)).toBeGreaterThan(shapeTilt(15, 4, 30));
  });
  it("smoothing is frame-rate independent", () => {
    let a = 0;
    for (let i = 0; i < 60; i++) a = smoothTo(a, 1, 10, 1 / 60);
    let b = 0;
    for (let i = 0; i < 20; i++) b = smoothTo(b, 1, 10, 1 / 20);
    expect(a).toBeCloseTo(b, 6);
  });
});

describe("shake gestures", () => {
  it("a deliberate double shake fires once; walking and single jolts don't", () => {
    const d = new ShakeDetector();
    let fired = 0;
    // Walking: ~4 m/s² bumps at 2 Hz for 3 s.
    for (let t = 0; t < 3; t += 0.016) if (d.push(4 + 3 * Math.abs(Math.sin(t * Math.PI * 2)), t)) fired++;
    expect(fired).toBe(0);
    // A single jolt.
    expect(d.push(25, 3.2)).toBe(false);
    expect(d.push(3, 3.25)).toBe(false);
    // Nothing for a second, then two sharp shakes 0.3 s apart.
    expect(d.push(24, 4.5)).toBe(false);
    expect(d.push(5, 4.6)).toBe(false);
    expect(d.push(24, 4.8)).toBe(true);
    // A third straight after: cooldown.
    expect(d.push(24, 5.0)).toBe(false);
    expect(d.push(24, 5.3)).toBe(false);
  });
  it("one long continuous peak counts once", () => {
    const d = new ShakeDetector();
    let fired = 0;
    for (let t = 0; t < 0.5; t += 0.016) if (d.push(20, t)) fired++;
    expect(fired).toBe(0);
  });
});

describe("character adapters", () => {
  const set = (x: number, y: number) => {
    motion.active = true;
    motion.out.x = x;
    motion.out.y = y;
    pad.move.x = pad.move.y = 0;
  };
  it("Iron Man flying: right tilt turns right, forward pitches into a dive", () => {
    set(0.8, 0.6);
    updateControls("ironman", "fly", "hybrid", 26, 1, 1 / 60);
    expect(ctl.yawRate).toBeLessThan(0); // camera yaw decreases = turning right
    expect(ctl.flight).toBe(true);
    expect(ctl.pitch).toBeCloseTo(0.6);
  });
  it("the stick wins where it's touched (Hybrid)", () => {
    set(0.8, 0.6);
    pad.move.y = 1;
    updateControls("ironman", "fly", "hybrid", 26, 1, 1 / 60);
    expect(ctl.flight).toBe(false);
    expect(ctl.move.y).toBe(1);
    pad.move.y = 0;
  });
  it("Spider-Man: forward dives, back pulls up, and the anchor search leans to the tilt side", () => {
    set(-0.7, 0.5);
    updateControls("spiderman", "air", "hybrid", 20, 1, 1 / 60);
    expect(ctl.dive).toBeCloseTo(0.5);
    expect(ctl.pull).toBe(0);
    expect(ctl.anchorBias).toBeGreaterThan(0); // left tilt → left (+yaw) side
    set(0, -0.8);
    updateControls("spiderman", "swing", "hybrid", 20, 1, 1 / 60);
    expect(ctl.pull).toBeCloseTo(0.8);
    expect(ctl.move.y).toBe(0); // back tilt never pumps
  });
  it("grounded: no tilt, no movement; Hybrid doesn't walk from tilt, Motion does", () => {
    set(0, 0);
    updateControls("human", "ground", "motion", 0, 1, 1 / 60);
    expect(ctl.move.x).toBe(0);
    expect(ctl.move.y).toBe(0);
    expect(ctl.yawRate).toBe(0);
    set(0.5, 0.7);
    updateControls("human", "ground", "hybrid", 0, 1, 1 / 60);
    expect(ctl.move.y).toBe(0);
    expect(ctl.yawRate).toBe(0); // standing still: tilt doesn't spin him
    updateControls("human", "ground", "motion", 0, 1, 1 / 60);
    expect(ctl.move.y).toBeCloseTo(0.7);
    expect(ctl.yawRate).toBeLessThan(0);
  });
  it("touch mode and suspended sensors pass the pad through untouched", () => {
    set(1, 1);
    updateControls("ironman", "fly", "touch", 26, 1, 1 / 60);
    expect(ctl.flight).toBe(false);
    expect(ctl.yawRate).toBe(0);
    motion.active = false;
    updateControls("spiderman", "swing", "hybrid", 26, 1, 1 / 60);
    expect(ctl.move.x).toBe(0);
    expect(ctl.anchorBias).toBe(0);
  });
  it("perch and wall climb ignore the tilt (no accidental dives)", () => {
    set(1, 1);
    updateControls("spiderman", "perch", "motion", 0, 1, 1 / 60);
    expect(ctl.move.y).toBe(0);
    updateControls("spiderman", "wall", "motion", 0, 1, 1 / 60);
    expect(ctl.move.y).toBe(0);
    expect(ctl.yawRate).toBe(0);
  });
});
