import { CatmullRomCurve3, Vector3 } from "three";
import { PAD } from "../suitup/dock";

/**
 * The Iron Man → Stark Tower flight for the trailer, one continuous spline from the circling
 * speck to the helipad (no cuts in his motion, so no teleports):
 *
 *   circle   — a wide loop above the downtown towers at the south end of the west avenue
 *              (x −42), passing behind them as seen from the street below;
 *   dive     — out of the loop and down into the avenue, heading north;
 *   avenue   — the city run up the avenue: weaves, a dive, close passes by the facades;
 *   turn     — banking right into the cross street south of the Stark block (z −69.5);
 *   street   — low and level east along it, past the Times Square screen tower;
 *   pull-up  — the curve from level flight to vertical at the foot of the tower;
 *   climb    — straight up past the face, just clear of the deck's lip;
 *   arrival  — over the top, across to the helipad, slowing, and down onto it.
 *
 * Waypoints are in world metres (north is −z). `PATH_MARKS` are distances along the spline.
 */
const LAND = new Vector3(PAD.x + 0.6, PAD.y, PAD.z + 0.4);

const POINTS: [number, number, number][] = [
  // circle above the downtown towers (centre −42, 262; radius 34), east → south → west
  [-8, 251, 262],
  [-18, 250.5, 286],
  [-42, 250, 296],
  [-66, 249, 286],
  [-76, 248, 262],
  // dive into the avenue, heading north
  [-70, 236, 234],
  [-57, 206, 207],
  [-47, 162, 183],
  [-42.5, 112, 163],
  [-42, 64, 145],
  [-41.5, 36, 121],
  // avenue run
  [-39.5, 28, 92],
  [-38.5, 25, 70],
  [-45, 17, 52],
  [-37.5, 22, 22],
  [-46.5, 19, -8],
  [-41, 15.5, -36],
  [-40, 13, -55],
  // banked turn east
  [-35, 11.5, -65],
  [-25, 10.5, -69.5],
  // street run
  [0, 10, -69.5],
  [28, 10, -69.2],
  [54, 10.3, -69.5],
  [70, 11, -70.6],
  // pull-up
  [80, 13.5, -72.6],
  [86.5, 20, -74.3],
  [89.4, 31, -75],
  // climb
  [90, 60, -75],
  [90, 110, -75],
  [90, 148, -75],
  [90.6, 160, -75.8],
  // arrival
  [93, 165, -80],
  [96.3, 163.2, -84.6],
  [LAND.x, 158.0, LAND.z],
  [LAND.x, LAND.y, LAND.z],
];

export const flightPath = new CatmullRomCurve3(
  POINTS.map((p) => new Vector3(...p)),
  false,
  "centripetal",
);
flightPath.arcLengthDivisions = 4000;
export const PATH_LENGTH = flightPath.getLength();

/** Distance along the path at each waypoint (nearest sample). */
const WAYPOINT_S: number[] = (() => {
  const N = 4000;
  const samples = Array.from({ length: N + 1 }, (_, k) => flightPath.getPointAt(k / N));
  return POINTS.map((p) => {
    const target = new Vector3(...p);
    let best = 0;
    let bestD = Infinity;
    samples.forEach((q, k) => {
      const d = q.distanceToSquared(target);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    });
    return (best / N) * PATH_LENGTH;
  });
})();
/** Distance along the path at waypoint i. */
export const ptS = (i: number) => WAYPOINT_S[Math.max(0, Math.min(WAYPOINT_S.length - 1, i))];
const markAt = ptS;

export const PATH_MARKS = {
  /** Leaves the loop (the dive begins). */
  dive: markAt(4),
  /** Levelled out in the avenue. */
  avenue: markAt(10),
  turn: markAt(17),
  street: markAt(19),
  pullUp: markAt(23),
  climb: markAt(26),
  arrival: markAt(29),
  /** Above the pad, coming straight down. */
  hover: markAt(32),
  land: PATH_LENGTH,
};

/** Cruise speed (m/s) at distance s: the loop, the dive's acceleration, the run, the slow arrival. */
export function speedAt(s: number) {
  const m = PATH_MARKS;
  const seg = (a: number, b: number, va: number, vb: number) => {
    const k = Math.min(1, Math.max(0, (s - a) / (b - a)));
    return va + (vb - va) * k * k * (3 - 2 * k);
  };
  if (s < m.dive) return 46;
  if (s < m.avenue) return seg(m.dive, m.avenue, 46, 64);
  if (s < m.turn) return seg(m.avenue, m.turn, 64, 52);
  if (s < m.street) return seg(m.turn, m.street, 52, 46);
  if (s < m.pullUp) return seg(m.street, m.pullUp, 46, 58);
  if (s < m.climb) return seg(m.pullUp, m.climb, 58, 54);
  if (s < m.arrival) return seg(m.climb, m.arrival, 54, 32);
  if (s < m.hover) return seg(m.arrival, m.hover, 32, 10);
  // Settling: slower and slower down to the pad (never zero, so it arrives).
  return seg(m.hover, m.land, 10, 4.2);
}
