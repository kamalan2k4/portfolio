import { Vector3 } from "three";

/**
 * Developer diagnostics (G9). Off unless this is a development build AND the URL carries
 * `?debug=1`: production visitors never see it (the checks fold to false in a production
 * build). The game writes into `diag` only while it's on.
 */
export const DEBUG_ENABLED =
  process.env.NODE_ENV !== "production" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("debug") === "1";

export type Overlay = "colliders" | "capsule" | "ground" | "web" | "rope" | "perch" | "helipad" | "armour" | "skeleton";

export const OVERLAYS: [Overlay, string][] = [
  ["colliders", "Building colliders"],
  ["capsule", "Collision capsule"],
  ["ground", "Ground ray"],
  ["web", "Web targeting rays + valid surfaces"],
  ["rope", "Rope constraint"],
  ["perch", "Perch point"],
  ["helipad", "Helipad zone"],
  ["armour", "Armour flight paths"],
  ["skeleton", "Skeletal attachment points"],
];

export type Ray = { from: Vector3; to: Vector3; ok: boolean };

export const diag = {
  on: DEBUG_ENABLED,
  show: Object.fromEntries(OVERLAYS.map(([k]) => [k, false])) as Record<Overlay, boolean>,
  /** Fixed physics step and the sub-steps run in the last frame. */
  fixed: 1 / 120,
  steps: 0,
  /** Collision capsule (radius, height). */
  radius: 0.45,
  height: 1.8,
  /** The last web search: every ray of the fan, and the facade hits that qualified. */
  rays: [] as Ray[],
  hits: [] as Vector3[],
  rayAge: 0,
  /** Perch point while one is offered. */
  perch: null as Vector3 | null,
  /** Armour pieces' recorded flight trails (cleared when a cinematic starts). */
  trails: new Map<number, Vector3[]>(),
  /** Asset loads by URL. */
  assets: new Map<string, "loading" | "ready" | "failed">(),
};

const pool: Vector3[] = [];
const vec = () => pool.pop() ?? new Vector3();

/** Starts recording a new web search. */
export function beginRays() {
  for (const r of diag.rays) pool.push(r.from, r.to);
  diag.rays.length = 0;
  for (const h of diag.hits) pool.push(h);
  diag.hits.length = 0;
  diag.rayAge = 0;
}

export function addRay(ox: number, oy: number, oz: number, x: number, y: number, z: number, ok: boolean) {
  if (diag.rays.length >= 80) return;
  diag.rays.push({ from: vec().set(ox, oy, oz), to: vec().set(x, y, z), ok });
}

export function addHit(p: Vector3) {
  if (diag.hits.length < 80) diag.hits.push(vec().copy(p));
}

/** Appends a point to an armour piece's flight trail (spaced, capped). */
export function trail(i: number, p: Vector3) {
  let t = diag.trails.get(i);
  if (!t) diag.trails.set(i, (t = []));
  const last = t[t.length - 1];
  if (last && last.distanceToSquared(p) < 0.04) return;
  if (t.length < 160) t.push(p.clone());
}

/** Turns an overlay on or off (armour trails restart when switched off). */
export function setOverlay(k: Overlay, on: boolean) {
  diag.show[k] = on;
  if (k === "armour" && !on) diag.trails.clear();
}
