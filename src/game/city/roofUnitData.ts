import { buildings, registerCylinders } from "./layout";

/**
 * Rooftop air-con units (low steel boxes with a fan on top) on a few roofs west of Times Square.
 * Solid for play (a short cylinder you can stand on). One is the box Spider-Man vaults in the
 * emotional trailer (roof B, block (−1, 1)).
 */
export type RoofUnit = { x: number; z: number; w: number; d: number; h: number; y: number; yaw: number };

function roofTop(x: number, z: number) {
  let top = 0;
  for (const b of buildings) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.top > top) top = b.top;
  return top;
}
const unit = (x: number, z: number, w: number, d: number, h: number, yaw = 0): RoofUnit => ({ x, z, w, d, h, y: roofTop(x, z), yaw });

export const ROOF_UNITS: RoofUnit[] = [
  unit(-108.6, 45.5, 2.4, 1.3, 1.05),
  unit(-112.4, 34.6, 1.6, 1.2, 0.9),
  unit(-98.2, 80.4, 2.2, 1.4, 1.1, 0.0),
  unit(-112.8, 102.5, 1.8, 1.2, 0.95),
  unit(-86.0, 92.0, 2.0, 1.3, 1.0),
];
/** The one he vaults. */
export const VAULT_UNIT = ROOF_UNITS[0];

let registered = false;
/** Makes them solid (once). */
export function registerRoofUnits() {
  if (registered) return;
  registered = true;
  registerCylinders(ROOF_UNITS.map((u) => ({ x: u.x, z: u.z, r: Math.max(u.w, u.d) * 0.5, top: u.y + u.h })));
}
