/**
 * Procedural Manhattan: long east–west blocks between wide avenues and narrow cross streets,
 * a midtown and a downtown skyline, Central Park to the north, Times Square in midtown and
 * landmark towers on reserved blocks. Pure, deterministic data and geometry queries
 * (collision, rooftops, raycasts) shared by rendering and gameplay. North is -Z.
 */
import type { DistrictId } from "@/content/types";

export const BLOCK_X = 64; // block length east–west
export const BLOCK_Z = 34; // block depth north–south
export const AVENUE = 20; // avenues run north–south (between blocks in X)
export const STREET = 12; // cross streets run east–west (between blocks in Z)
export const PITCH_X = BLOCK_X + AVENUE;
export const PITCH_Z = BLOCK_Z + STREET;
export const NX = 3; // block columns -NX..NX
export const NZ = 6; // block rows -NZ..NZ
export const ISLAND_X = NX * PITCH_X + BLOCK_X / 2 + AVENUE;
export const ISLAND_Z = NZ * PITCH_Z + BLOCK_Z / 2 + STREET;
export const SKY_LIMIT = 560; // flyers stay inside this radius

export type Vec2 = [number, number];
export type Box = { minX: number; maxX: number; minZ: number; maxZ: number; bottom: number; top: number };
/** `hidden`: collision only (a sculpted mesh draws it). */
export type Building = Box & { tint: number; lit: number; seed: number; landmark?: LandmarkId; hidden?: boolean };

// ---------- deterministic randomness ----------
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- blocks ----------
export const blockCenter = (i: number, j: number): Vec2 => [i * PITCH_X, j * PITCH_Z];
/** Block indices containing a point (may be outside the grid). */
export const blockAt = (x: number, z: number): Vec2 => [Math.round(x / PITCH_X), Math.round(z / PITCH_Z)];

export type LandmarkId = "stark" | "empire" | "chrysler" | "flatiron" | "wtc" | "studio";
export type BlockKind = "city" | "park" | "square" | "landmark";

/** Landmark towers and the portfolio section each one houses. */
export const LANDMARKS: Record<LandmarkId, { block: Vec2; district: DistrictId }> = {
  stark: { block: [1, -2], district: "citadel" },
  chrysler: { block: [2, -1], district: "product-city" },
  empire: { block: [0, 2], district: "launch-terminal" },
  flatiron: { block: [-1, 3], district: "innovation" },
  wtc: { block: [-1, 6], district: "ai-dome" },
  studio: { block: [3, 5], district: "creator-bay" },
};

/** Times Square: two open blocks in midtown (the hub). */
export const SQUARE_BLOCKS: Vec2[] = [
  [0, -1],
  [0, 0],
];
/** Central Park: the northern 3×3 blocks. */
export const PARK_BLOCKS: Vec2[] = [-1, 0, 1].flatMap((i) => [-6, -5, -4].map((j) => [i, j] as Vec2));

const key = (i: number, j: number) => `${i},${j}`;
const landmarkAt = new Map(Object.entries(LANDMARKS).map(([id, l]) => [key(...l.block), id as LandmarkId]));
const parkAt = new Set(PARK_BLOCKS.map(([i, j]) => key(i, j)));
const squareAt = new Set(SQUARE_BLOCKS.map(([i, j]) => key(i, j)));

export function blockKind(i: number, j: number): BlockKind {
  const k = key(i, j);
  return landmarkAt.has(k) ? "landmark" : parkAt.has(k) ? "park" : squareAt.has(k) ? "square" : "city";
}
export const landmarkOfBlock = (i: number, j: number) => landmarkAt.get(key(i, j));

/** Where each portfolio district is: its landmark's entrance plaza, Times Square, or the park. */
export function districtSite(id: DistrictId): { position: Vec2; viewpoint: Vec2 } {
  const front = (b: Vec2): { position: Vec2; viewpoint: Vec2 } => {
    const [x, z] = blockCenter(...b);
    return { position: [x, z], viewpoint: [x, z + BLOCK_Z / 2 - 2.5] };
  };
  if (id === "nexus") {
    const [x, z] = blockCenter(0, -1);
    return { position: [x, z], viewpoint: [x, z + 8] };
  }
  if (id === "arrival") {
    const [x, z] = blockCenter(0, 0);
    return { position: [x, z], viewpoint: [x, z + 10] };
  }
  if (id === "knowledge-falls") {
    const [x, z] = blockCenter(0, -5);
    return { position: [x, z], viewpoint: [x, z + 14] };
  }
  const lm = (Object.values(LANDMARKS) as { block: Vec2; district: DistrictId }[]).find((l) => l.district === id)!;
  return front(lm.block);
}

// ---------- landmark massing ----------
/**
 * Each landmark is a stack of boxes used for collision and rooftops. Visible tiers are drawn by the
 * instanced city; `ghost` tiers are collision only, under a sculpted mesh (Landmarks.tsx).
 */
type Tier = { w: number; d: number; y0: number; y1: number; dx?: number; dz?: number; ghost?: boolean };
const LANDMARK_TINT: Record<LandmarkId, number> = { stark: 8, empire: 3, chrysler: 2, flatiron: 3, wtc: 6, studio: 1 };
export const LANDMARK_TIERS: Record<LandmarkId, Tier[]> = {
  // Dark finned shaft, a cantilevered deck with a helipad, and a leaning glass crown.
  stark: [
    { w: 26, d: 20, y0: 0, y1: 150, dz: -2 },
    { w: 34, d: 28, y0: 150, y1: 154, ghost: true },
    { w: 14, d: 14, y0: 154, y1: 155.2, dx: 13, dz: 6, ghost: true },
    { w: 16, d: 14, y0: 154, y1: 192, dz: -6, ghost: true },
    // The ramp from the helipad down to the armour bay's door (starkDoor.ts), as steps.
    { w: 1.10, d: 2.4, y0: 154, y1: 154.3, dx: 2.55, dz: 6, ghost: true },
    { w: 1.10, d: 2.4, y0: 154, y1: 154.6, dx: 3.65, dz: 6, ghost: true },
    { w: 1.10, d: 2.4, y0: 154, y1: 154.9, dx: 4.75, dz: 6, ghost: true },
    { w: 1.10, d: 2.4, y0: 154, y1: 155.2, dx: 5.85, dz: 6, ghost: true },
  ],
  // Limestone setbacks; the lit mast is sculpted.
  empire: [
    { w: 56, d: 22, y0: 0, y1: 22, dz: -3 },
    { w: 36, d: 18, y0: 22, y1: 110, dz: -3 },
    { w: 26, d: 14, y0: 110, y1: 160, dz: -3 },
    { w: 16, d: 10, y0: 160, y1: 186, dz: -3 },
    { w: 8, d: 6, y0: 186, y1: 200, dz: -3 },
    { w: 4, d: 4, y0: 200, y1: 226, dz: -3, ghost: true },
  ],
  // Brick tiers under a stainless terraced crown and needle.
  chrysler: [
    { w: 40, d: 22, y0: 0, y1: 30, dz: -2 },
    { w: 24, d: 18, y0: 30, y1: 140, dz: -2 },
    { w: 14, d: 12, y0: 140, y1: 168, dz: -2 },
    { w: 12, d: 12, y0: 168, y1: 198, dz: -2, ghost: true },
  ],
  // A triangular wedge, prow to the north (three boxes approximate it).
  flatiron: [
    { w: 37, d: 9, y0: 0, y1: 70, dz: 7.5, ghost: true },
    { w: 24, d: 9, y0: 0, y1: 70, dz: -1.5, ghost: true },
    { w: 11, d: 9, y0: 0, y1: 70, dz: -10.5, ghost: true },
  ],
  // Cube base, then a tapering twisted shaft, parapet and spire.
  wtc: [
    { w: 28, d: 28, y0: 0, y1: 20, dz: -2 },
    { w: 28, d: 28, y0: 20, y1: 90, dz: -2, ghost: true },
    { w: 24, d: 24, y0: 90, y1: 160, dz: -2, ghost: true },
    { w: 20, d: 20, y0: 160, y1: 230, dz: -2, ghost: true },
    { w: 14, d: 14, y0: 230, y1: 236, dz: -2, ghost: true },
  ],
  // A Brooklyn brick warehouse with a sawtooth roof.
  studio: [{ w: 40, d: 16, y0: 0, y1: 14, dz: -4 }],
};

function landmarkBuildings(): Building[] {
  const out: Building[] = [];
  for (const [id, l] of Object.entries(LANDMARKS) as [LandmarkId, { block: Vec2 }][]) {
    const [cx, cz] = blockCenter(...l.block);
    LANDMARK_TIERS[id].forEach(({ w, d, y0, y1, dx = 0, dz = 0, ghost }, k) => {
      const x = cx + dx;
      const z = cz + dz;
      out.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, bottom: y0, top: y1, tint: LANDMARK_TINT[id], lit: 0.55, seed: 9000 + k * 13 + id.length * 101, landmark: id, hidden: ghost });
    });
  }
  return out;
}

/** The slim screen tower at the north end of Times Square (its south face carries the big screen). */
export const TS_TOWER: Building = { minX: -11, maxX: 11, minZ: -62.5, maxZ: -57.5, bottom: 0, top: 66, tint: 8, lit: 0.3, seed: 4242 };

// ---------- city blocks ----------
/** Skyline height envelope: midtown and downtown peaks, low near the park and the shore. */
export function skyline(x: number, z: number) {
  const midtown = 150 * Math.exp(-(((x - 0) / 170) ** 2 + ((z + 40) / 150) ** 2));
  const downtown = 170 * Math.exp(-(((x + 70) / 110) ** 2 + ((z - 260) / 80) ** 2));
  return 18 + Math.max(midtown, downtown);
}

const PALETTE_SIZE = 10;
export const MASONRY_TINTS = 5; // tints [0, 5) are brick/stone (prewar), the rest glass/steel

export type WaterTower = { x: number; z: number; y: number; s: number };
export const waterTowers: WaterTower[] = [];

function cityBuildings(): Building[] {
  const out: Building[] = [];
  for (let i = -NX; i <= NX; i++) {
    for (let j = -NZ; j <= NZ; j++) {
      if (blockKind(i, j) !== "city") continue;
      const rnd = mulberry32(i * 7919 + j * 104729 + 31);
      const [cx, cz] = blockCenter(i, j);
      const env = skyline(cx, cz);
      // Lots front the north and south streets; a tall tower may take the whole depth.
      const rows: [number, number][] = rnd() < 0.3 ? [[cz - BLOCK_Z / 2, cz + BLOCK_Z / 2]] : [[cz - BLOCK_Z / 2, cz], [cz, cz + BLOCK_Z / 2]];
      for (const [z0, z1] of rows) {
        let x = cx - BLOCK_X / 2;
        const end = cx + BLOCK_X / 2;
        while (x < end - 6) {
          const w = Math.min(end - x, 10 + rnd() * 16);
          const fp = { minX: x + 0.6, maxX: x + w - 0.6, minZ: z0 + 1.2, maxZ: z1 - 1.2 };
          x += w;
          if (fp.maxX - fp.minX < 5) continue;
          const masonry = rnd() < (env < 60 ? 0.75 : 0.35);
          const tint = masonry ? Math.floor(rnd() * MASONRY_TINTS) : MASONRY_TINTS + Math.floor(rnd() * (PALETTE_SIZE - MASONRY_TINTS));
          const h = Math.max(10, env * (0.35 + rnd() * 0.85) * (masonry ? 0.6 : 1));
          const lit = 0.25 + rnd() * 0.5;
          const seed = Math.floor(rnd() * 1e6);
          if (h > 70 && rnd() < 0.75) {
            // Wedding-cake setbacks.
            const h1 = h * (0.3 + rnd() * 0.15);
            out.push({ ...fp, bottom: 0, top: h1, tint, lit, seed });
            const inset = Math.min((fp.maxX - fp.minX) * 0.2, 3.5);
            const shaft = { minX: fp.minX + inset, maxX: fp.maxX - inset, minZ: fp.minZ + inset, maxZ: fp.maxZ - inset };
            out.push({ ...shaft, bottom: h1, top: h, tint, lit, seed: seed + 1 });
            if (rnd() < 0.45) {
              const k = Math.min((shaft.maxX - shaft.minX) * 0.25, 3);
              out.push({ minX: shaft.minX + k, maxX: shaft.maxX - k, minZ: shaft.minZ + k, maxZ: shaft.maxZ - k, bottom: h, top: h + 5 + rnd() * 12, tint, lit: lit * 0.6, seed: seed + 2 });
            }
          } else {
            out.push({ ...fp, bottom: 0, top: h, tint, lit, seed });
            // The New York signature: wooden water towers on low and mid-rise roofs.
            if (h < 70 && rnd() < 0.5) {
              waterTowers.push({ x: fp.minX + 2 + rnd() * Math.max(0.1, fp.maxX - fp.minX - 4), z: fp.minZ + 2 + rnd() * Math.max(0.1, fp.maxZ - fp.minZ - 4), y: h, s: 0.8 + rnd() * 0.5 });
            }
          }
        }
      }
    }
  }
  return out;
}

export const buildings: Building[] = [...cityBuildings(), ...landmarkBuildings(), TS_TOWER];

// ---------- building faces ----------
/** Face 0: +X, 1: -X, 2: +Z (south), 3: -Z (north). */
export type FaceId = 0 | 1 | 2 | 3;
export type Face = { x: number; y: number; z: number; rot: number; w: number; h: number };
export const faceWidth = (b: Box, face: FaceId) => (face < 2 ? b.maxZ - b.minZ : b.maxX - b.minX);

/** A point on one face of a box, pushed `out` metres off the wall, `along` metres sideways. */
export function onFace(b: Box, face: FaceId, y: number, w: number, h: number, out = 0.12, along = 0): Face {
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  switch (face) {
    case 0:
      return { x: b.maxX + out, y, z: cz - along, rot: Math.PI / 2, w, h };
    case 1:
      return { x: b.minX - out, y, z: cz + along, rot: -Math.PI / 2, w, h };
    case 2:
      return { x: cx + along, y, z: b.maxZ + out, rot: 0, w, h };
    default:
      return { x: cx - along, y, z: b.minZ - out, rot: Math.PI, w, h };
  }
}

/** Street-level facades that face Times Square: the LED canyon. */
export const squareFronts: { b: Building; face: FaceId }[] = buildings.flatMap((b): { b: Building; face: FaceId }[] => {
  if (b.bottom > 0 || b.landmark || b === TS_TOWER || b.top < 16) return [];
  const [i, j] = blockAt((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
  const edgeX = BLOCK_X / 2 - 2;
  const edgeZ = BLOCK_Z / 2 - 2;
  if (i === -1 && (j === -1 || j === 0) && b.maxX > blockCenter(i, j)[0] + edgeX) return [{ b, face: 0 as const }];
  if (i === 1 && (j === -1 || j === 0) && b.minX < blockCenter(i, j)[0] - edgeX) return [{ b, face: 1 as const }];
  if (i === 0 && j === -2 && b.maxZ > blockCenter(i, j)[1] + edgeZ) return [{ b, face: 2 as const }];
  if (i === 0 && j === 1 && b.minZ < blockCenter(i, j)[1] - edgeZ) return [{ b, face: 3 as const }];
  return [];
});

/** Everything solid. */
const solids: Box[] = buildings;

// Spatial index by block for collision queries.
const byBlock = new Map<string, Box[]>();
for (const b of solids) {
  const k = key(...blockAt((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2));
  byBlock.set(k, [...(byBlock.get(k) ?? []), b]);
}

/** Solid boxes whose block is within `r` of (x, z). */
export function nearbyBuildings(x: number, z: number, r: number): Box[] {
  const [i0, j0] = blockAt(x - r, z - r);
  const [i1, j1] = blockAt(x + r, z + r);
  const out: Box[] = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) out.push(...(byBlock.get(key(i, j)) ?? []));
  return out;
}

// ---------- extra solid obstacles (props register cylinders) ----------
export type Cylinder = { x: number; z: number; r: number; top: number };
const cylinders: Cylinder[] = [];
export function registerCylinders(list: Cylinder[]) {
  cylinders.push(...list);
  return () => {
    for (const c of list) {
      const i = cylinders.indexOf(c);
      if (i >= 0) cylinders.splice(i, 1);
    }
  };
}

/** Highest walkable surface at (x, z) that is at or below `y + step`. */
export function surfaceBelow(x: number, z: number, y: number, step = 0.6) {
  let best = 0;
  for (const b of nearbyBuildings(x, z, 1)) {
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.top <= y + step && b.top > best) best = b.top;
  }
  for (const c of cylinders) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r && c.top <= y + step && c.top > best) best = c.top;
  return best;
}

/**
 * Ground under a character's footprint: the highest walkable surface under the centre or a
 * small ring around it (so a heel on the roof still counts), at or below `y + step`.
 */
export function supportBelow(x: number, z: number, y: number, step = 0.6, r = 0.18) {
  let best = surfaceBelow(x, z, y, step);
  for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) best = Math.max(best, surfaceBelow(x + ox, z + oz, y, step));
  return best;
}

/**
 * Pushes a vertical capsule (radius r, from y to y + height) out of building boxes and
 * cylinders. Returns the corrected position and which wall normal was hit (if any).
 */
export function collide(x: number, y: number, z: number, r: number, height: number) {
  let nx = 0;
  let nz = 0;
  for (const b of nearbyBuildings(x, z, r + 2)) {
    if (y + height <= b.bottom || y >= b.top - 0.05) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      x = cx + (dx / d) * r;
      z = cz + (dz / d) * r;
      nx = dx / d;
      nz = dz / d;
    } else {
      // Centre is inside the box: exit through the nearest face.
      const pen = [x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z];
      const m = pen.indexOf(Math.min(...pen));
      if (m === 0) {
        x = b.minX - r;
        nx = -1;
      } else if (m === 1) {
        x = b.maxX + r;
        nx = 1;
      } else if (m === 2) {
        z = b.minZ - r;
        nz = -1;
      } else {
        z = b.maxZ + r;
        nz = 1;
      }
    }
  }
  for (const c of cylinders) {
    if (y >= c.top - 0.05) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    const min = r + c.r;
    if (d < min && d > 1e-6) {
      x = c.x + (dx / d) * min;
      z = c.z + (dz / d) * min;
      nx = dx / d;
      nz = dz / d;
    }
  }
  return { x, z, hit: nx !== 0 || nz !== 0, nx, nz };
}

/** True when a ground-bound character may stand at (x, z): on the island. */
export const onIsland = (x: number, z: number) => Math.abs(x) <= ISLAND_X - 1 && Math.abs(z) <= ISLAND_Z - 1;

/** Ray vs. all solids (slab test). Returns distance, point and face normal of the first hit. */
export function raycastBuildings(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number) {
  let best = maxDist;
  let normal: [number, number, number] | null = null;
  // A huge finite inverse instead of Infinity: avoids 0 × ∞ = NaN for axis-aligned rays on a box edge.
  const inv = [dx === 0 ? 1e30 : 1 / dx, dy === 0 ? 1e30 : 1 / dy, dz === 0 ? 1e30 : 1 / dz];
  for (const b of solids) {
    const t1 = (b.minX - ox) * inv[0];
    const t2 = (b.maxX - ox) * inv[0];
    const t3 = (b.bottom - oy) * inv[1];
    const t4 = (b.top - oy) * inv[1];
    const t5 = (b.minZ - oz) * inv[2];
    const t6 = (b.maxZ - oz) * inv[2];
    const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
    const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
    if (tmax < 0 || tmin > tmax || tmin > best || tmin < 0) continue;
    best = tmin;
    if (tmin === Math.min(t1, t2)) normal = [dx > 0 ? -1 : 1, 0, 0];
    else if (tmin === Math.min(t3, t4)) normal = [0, dy > 0 ? -1 : 1, 0];
    else normal = [0, 0, dz > 0 ? -1 : 1];
  }
  // Ground plane
  if (dy < 0) {
    const tg = -oy / dy;
    if (tg >= 0 && tg < best) {
      best = tg;
      normal = [0, 1, 0];
    }
  }
  return normal ? { dist: best, point: [ox + dx * best, oy + dy * best, oz + dz * best] as [number, number, number], normal } : null;
}

// ---------- streets ----------
/** Avenue centrelines (x) and cross-street centrelines (z). */
export const avenueLines: number[] = Array.from({ length: 2 * NX + 2 }, (_, k) => (k - NX - 0.5) * PITCH_X);
export const streetLines: number[] = Array.from({ length: 2 * NZ + 2 }, (_, k) => (k - NZ - 0.5) * PITCH_Z);
export const AVENUE_LANES = [2.6, 7]; // offsets from the avenue centreline, each direction
export const STREET_LANE = 3; // offset from the street centreline

/** Curbside parking spots next to each district (south curb), used for drivable cars. */
export const parkingSpots: { x: number; z: number; yaw: number; district: DistrictId }[] = (
  ["nexus", "arrival", "citadel", "ai-dome", "innovation", "product-city", "creator-bay", "knowledge-falls", "launch-terminal"] as DistrictId[]
).map((id) => {
  const [i, j] = blockAt(...districtSite(id).position);
  const [cx, cz] = blockCenter(i, j);
  // On the south cross street, nearest lane, parked facing east.
  return { x: cx + 10, z: cz + BLOCK_Z / 2 + STREET / 2 - STREET_LANE, yaw: -Math.PI / 2, district: id };
});
