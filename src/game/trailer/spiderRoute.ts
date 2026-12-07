import { Vector3 } from "three";
import { buildings, type Box } from "../city/layout";
import { VAULT_UNIT } from "../city/roofUnitData";

/**
 * Where the emotional Spider-Man trailer happens, taken from the city itself (no props moved):
 *
 *   roof A  — block (−1, 2), a 48.8 m flat roof on the avenue. He sits on its south lip facing
 *             downtown (the Flatiron's wedge to his left, the avenue to his right), then runs
 *             north across it past its water tower;
 *   the gap — the cross street at z ≈ 69: 14.4 m across and 9.5 m down to
 *   roof B  — block (−1, 1), 39.3 m: the landing roll, the vault over the air-con unit, and the
 *             launch off its north end into
 *   the avenue at x = −126, swinging north between its 35–60 m walls (webs to their real faces,
 *             alternating sides) towards the open sky over the park, where he lets go.
 *
 * North is −z. Everything here is fixed at load, so every take is identical.
 */

function roofAt(x: number, z: number, top: number): Box {
  const b = buildings.find((c) => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && Math.abs(c.top - top) < 0.5);
  if (!b) throw new Error(`spider trailer: no roof at ${x}, ${z}`);
  return b;
}
export const ROOF_A = roofAt(-105, 92, 48.8);
export const ROOF_B = roofAt(-109, 46, 39.3);

/** The air-con unit on roof B he vaults (a city prop: city/roofUnits.ts). */
export const AC_UNIT = VAULT_UNIT;

/** Where he sits: on A's south lip, facing south (yaw π). The pelvis sits just inside the edge. */
export const SEAT = new Vector3(-101.2, ROOF_A.top, ROOF_A.maxZ - 0.16);

/** The run across A: from where he stands up to the take-off at its north lip. */
export const RUN_A_FROM = new Vector3(-101.2, ROOF_A.top, ROOF_A.maxZ - 0.75);
export const TAKEOFF = new Vector3(-106.4, ROOF_A.top, ROOF_A.minZ + 0.25);
/** Roof B: the landing line and the launch off its north end. */
export const LAND_B = new Vector3(-108.0, ROOF_B.top, 0);
export const LAUNCH = new Vector3(-109.6, ROOF_B.top, ROOF_B.minZ + 0.3);

const G = 9.81;

/** The long jump from A to B: launch speed (horizontal, up) and the flight time to B's roof. */
export const JUMP = (() => {
  const vh = 9.2;
  const vy = 3.6;
  const drop = ROOF_A.top - ROOF_B.top;
  const t = (vy + Math.sqrt(vy * vy + 2 * G * drop)) / G;
  const dir = new Vector3(-0.1, 0, -1).normalize();
  const land = TAKEOFF.clone().addScaledVector(dir, vh * t);
  land.y = ROOF_B.top;
  return { vh, vy, t, dir, land };
})();
LAND_B.z = JUMP.land.z;

// ------------------------------------------------------------------ the swing

export type AirSample = { p: Vector3; v: Vector3; anchor: Vector3 | null; hand: "left" | "right" | null; swing: number };

/** The avenue's two walls: the faces of the buildings on either side, by z. */
const WEST_FACE = -136.6;
const EAST_FACE = -115.4;
/**
 * Where a web from (pz) can stick on that wall: any building (or setback tier) facing the avenue,
 * 22–42 m ahead, preferring tall ones near the planned distance. Never a street gap, never behind.
 */
function wallAt(side: "west" | "east", pz: number, ahead: number) {
  let best: { x: number; z: number; top: number; score: number } | null = null;
  for (const b of buildings) {
    const face = side === "west" ? b.maxX : b.minX;
    const off = side === "west" ? WEST_FACE - face : face - EAST_FACE;
    if (off < -0.1 || off > 6 || b.top < 28) continue;
    const lo = Math.max(b.minZ + 1.5, pz - 42);
    const hi = Math.min(b.maxZ - 1.5, pz - 22);
    if (lo > hi) continue;
    const z = Math.max(lo, Math.min(hi, pz - ahead));
    const score = Math.min(b.top, 70) * 0.6 - Math.abs(z - (pz - ahead)) - off * 1.5;
    if (!best || score > best.score) best = { x: face + (side === "west" ? 0.05 : -0.05), z, top: b.top, score };
  }
  return best;
}

/**
 * The planned webs: which wall, how far ahead of him (m, along −z) and how high relative to
 * the wall's top. Each one is checked against the real building it lands on.
 */
const PLAN: { side: "west" | "east"; ahead: number; below: number }[] = [
  { side: "west", ahead: 24, below: 4 },
  { side: "east", ahead: 26, below: 4 },
  { side: "west", ahead: 26, below: 4 },
  { side: "east", ahead: 26, below: 4 },
];

export const AIR_DT = 1 / 240;
/** Seconds after the launch when each web fires (after the previous release). */
const FREE_BEFORE = [0.7, 0.3, 0.3, 0.3];
/** How far past the anchor (rope angle forward of vertical, rad) he lets go, per web. */
const RELEASE_AT = [0.3, 0.32, 0.32, 0.85];
/**
 * Swinging runs on game gravity (1.6 g, the snappy feel of swing games: the same arcs, quicker);
 * after the last release it is plain 9.81 m/s² — the final fall is real.
 */
const G_SWING = G * 1.6;
/** The corridor he keeps to: the middle of the avenue. */
const LANE_X = -126;
/** Reeling in on the downswing (m/s), and harder on the last swing. */
const PUMP = 8;
const PUMP_LAST = 11;

/**
 * Simulates the air from the launch off roof B to the end: free flight, a web, the pendulum
 * (rope as a hard constraint), release on the rise, and so on; after the last release only
 * gravity (and a little air drag). Returns 240 Hz samples and the event times.
 */
export function simulateAir(duration: number) {
  const p = LAUNCH.clone();
  const dirNNW = new Vector3(-0.42, 0, -1).normalize();
  const v = dirNNW.clone().multiplyScalar(8.6);
  v.y = 4.2;
  const out: AirSample[] = [];
  const events: { fire: number[]; release: number[]; anchors: Vector3[]; sides: ("west" | "east")[] } = { fire: [], release: [], anchors: [], sides: [] };
  let swing = -1;
  let anchor: Vector3 | null = null;
  let len = 0;
  let free = 0;
  let k = 0;
  const steps = Math.ceil(duration / AIR_DT);
  for (let i = 0; i <= steps; i++) {
    const t = i * AIR_DT;
    out.push({ p: p.clone(), v: v.clone(), anchor: anchor?.clone() ?? null, hand: anchor ? (events.sides[swing] === "west" ? "left" : "right") : null, swing });
    // Fire the next web.
    if (!anchor && k < PLAN.length && free >= FREE_BEFORE[k]) {
      const plan = PLAN[k];
      const wall = wallAt(plan.side, p.z, plan.ahead);
      if (!wall) throw new Error(`spider trailer: no wall for web ${k}`);
      anchor = new Vector3(wall.x, wall.top - plan.below, wall.z);
      len = p.distanceTo(anchor);
      swing = k;
      events.fire.push(t);
      events.anchors.push(anchor.clone());
      events.sides.push(plan.side);
      k++;
      // The yank as the web catches.
      v.addScaledVector(anchor.clone().sub(p).normalize(), 4);
    }
    // Integrate.
    v.y -= (k < PLAN.length || anchor ? G_SWING : G) * AIR_DT;
    v.multiplyScalar(1 - 0.02 * AIR_DT);
    if (anchor) {
      // Steering, as a swinger does with his body: a soft pull back to the lane (sideways only).
      // On the last swing he squares up to fly straight out along the avenue, clear of its walls.
      const fin = swing === PLAN.length - 1;
      v.x += (-(p.x - (fin ? LANE_X - 4 : LANE_X)) * (fin ? 1.6 : 1.0) - v.x * (fin ? 2.4 : 1.2)) * AIR_DT;
    }
    p.addScaledVector(v, AIR_DT);
    if (anchor) {
      const d = p.clone().sub(anchor);
      const r = d.length();
      if (r > len) {
        // Taut: back onto the sphere, no outward velocity.
        d.divideScalar(r);
        p.copy(anchor).addScaledVector(d, len);
        const out = v.dot(d);
        if (out > 0) v.addScaledVector(d, -out);
      }
      // Pumping: reel in on the way down (turns the drop into speed, keeps him off the street).
      // The last swing: one hard pull through the bottom, to come off it climbing.
      const last = swing === PLAN.length - 1;
      len = Math.max(8, len - (v.y < 0 ? (last ? PUMP_LAST : PUMP) : last ? 5 : 1) * AIR_DT);
      // Let go on the way up, once the rope is far enough past vertical.
      const ang = Math.atan2(anchor.z - p.z, anchor.y - p.y);
      if (ang > RELEASE_AT[swing]) {
        anchor = null;
        events.release.push(t);
        free = 0;
      }
    } else free += AIR_DT;
  }
  return { samples: out, events };
}
