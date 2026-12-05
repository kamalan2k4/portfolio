/**
 * Traffic and drivable cars as plain data, simulated in the frame loop.
 * Rendering (instanced) lives in Traffic.tsx; heroes damage cars through `hitCars`/`ramCars`.
 */
import { Vector3 } from "three";
import { AVENUE, AVENUE_LANES, avenueLines, collide, ISLAND_X, ISLAND_Z, mulberry32, parkingSpots, STREET, STREET_LANE, streetLines, surfaceBelow } from "./city/layout";

export type Car = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  /** Traffic lane: axis 0 = cross street (east–west), 1 = avenue (north–south). */
  axis: 0 | 1;
  line: number;
  dir: 1 | -1;
  /** Avenue lane (0 inner, 1 outer). */
  lane: number;
  color: number;
  kind: 0 | 1 | 2 | 3; // 0 sedan, 1 sports, 2 yellow cab, 3 motorbike
  state: "drive" | "parked" | "player" | "wreck";
  vel: Vector3;
  spin: Vector3;
  rot: Vector3;
  wreckT: number;
  /** Direction of travel (differs from yaw while drifting), body lean and pitch (player). */
  drift: number;
  lean: number;
  pitch: number;
  /** Parking spot to return to after being wrecked (parked hero vehicles). */
  home?: { x: number; z: number; yaw: number };
};

export const isBike = (c: Car) => c.kind === 3;

export const TRAFFIC_COUNT = 56;
const MAX_TRAFFIC_SPEED = 15;
export const TAXI = 11; // paint index of the yellow cab

/** Lane centre across the road: right-hand traffic on avenues (two lanes) and streets (one). */
function laneCoord(axis: 0 | 1, line: number, dir: 1 | -1, lane: number) {
  // Facing east your right is south (+Z); facing south your right is west (-X).
  return axis === 0 ? streetLines[line] + dir * STREET_LANE : avenueLines[line] - dir * AVENUE_LANES[lane];
}

function spawnTraffic(c: Car, rnd: () => number, avoid?: Vector3) {
  for (let tries = 0; tries < 20; tries++) {
    // Avenues carry most of the traffic, as in Manhattan.
    c.axis = rnd() < 0.4 ? 0 : 1;
    const lines = c.axis === 0 ? streetLines : avenueLines;
    c.line = 1 + Math.floor(rnd() * (lines.length - 2));
    c.dir = rnd() < 0.5 ? 1 : -1;
    c.lane = c.axis === 1 && rnd() < 0.5 ? 1 : 0;
    const lim = c.axis === 0 ? ISLAND_X : ISLAND_Z;
    const along = (rnd() - 0.5) * (lim * 2 - 20);
    const across = laneCoord(c.axis, c.line, c.dir, c.lane);
    c.x = c.axis === 0 ? along : across;
    c.z = c.axis === 0 ? across : along;
    if (!avoid || Math.hypot(c.x - avoid.x, c.z - avoid.z) > 70) break;
  }
  c.y = 0;
  c.yaw = c.axis === 0 ? (c.dir > 0 ? -Math.PI / 2 : Math.PI / 2) : c.dir > 0 ? Math.PI : 0;
  c.drift = c.yaw;
  c.speed = 8 + rnd() * (MAX_TRAFFIC_SPEED - 8);
  c.state = "drive";
  c.rot.set(0, 0, 0);
  c.vel.set(0, 0, 0);
}

const rnd = mulberry32(77);

const blank = (): Omit<Car, "x" | "z" | "yaw" | "color" | "kind" | "state"> => ({ y: 0, speed: 0, axis: 0, line: 0, dir: 1, lane: 0, vel: new Vector3(), spin: new Vector3(), rot: new Vector3(), wreckT: 0, drift: 0, lean: 0, pitch: 0 });
const parked = (x: number, z: number, yaw: number, color: number, kind: Car["kind"]): Car => ({ ...blank(), x, z, yaw, drift: yaw, color, kind, state: "parked", home: { x, z, yaw } });

export const cars: Car[] = [
  ...Array.from({ length: TRAFFIC_COUNT }, () => {
    const taxi = rnd() < 0.7;
    const kind: Car["kind"] = taxi ? 2 : rnd() < 0.4 ? 3 : rnd() < 0.25 ? 1 : 0;
    const c: Car = { ...blank(), x: 0, z: 0, yaw: 0, color: taxi ? TAXI : Math.floor(rnd() * 8), kind, state: "drive" };
    spawnTraffic(c, rnd);
    return c;
  }),
  // Drivable hero cars, and a superbike behind each, parked by every district.
  ...parkingSpots.map((p, i) => parked(p.x, p.z, p.yaw, 8 + (i % 3), 1)),
  ...parkingSpots.map((p, i) => parked(p.x - 7, p.z, p.yaw, [2, 1, 4][i % 3], 3)),
];

/** Heading unit vector for a yaw (0 faces -Z). */
export const heading = (yaw: number, out = new Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));

const tmp = new Vector3();

/** Knocks a car into the air as a wreck. Returns true if it was intact. */
export function wreck(c: Car, from: Vector3, power: number) {
  if (c.state === "wreck") return false;
  tmp.set(c.x - from.x, 0, c.z - from.z).normalize();
  c.vel.set(tmp.x * power * 0.6, 6 + power * 0.5, tmp.z * power * 0.6);
  c.spin.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8);
  c.state = "wreck";
  c.wreckT = 0;
  c.speed = 0;
  return true;
}

/** Damages every car within `radius` of `point`. Returns the positions hit (for effects). */
export function hitCars(point: Vector3, radius: number, power: number, skip = -1) {
  const hits: Vector3[] = [];
  cars.forEach((c, i) => {
    if (i === skip || c.state === "player") return;
    if ((c.x - point.x) ** 2 + (c.y + 0.7 - point.y) ** 2 + (c.z - point.z) ** 2 < radius * radius && wreck(c, point, power)) hits.push(new Vector3(c.x, c.y + 0.8, c.z));
  });
  return hits;
}

/** Cars hit by a segment (a beam): everything along it, penetrating. */
export function hitCarsAlong(a: Vector3, b: Vector3, radius: number, power: number) {
  const hits: Vector3[] = [];
  const ab = new Vector3().subVectors(b, a); // own vector: wreck() reuses the shared scratch
  const len2 = ab.lengthSq() || 1;
  for (const c of cars) {
    if (c.state === "player" || c.state === "wreck") continue;
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * ab.x + (c.y + 0.7 - a.y) * ab.y + (c.z - a.z) * ab.z) / len2));
    const px = a.x + ab.x * t;
    const py = a.y + ab.y * t;
    const pz = a.z + ab.z * t;
    if ((c.x - px) ** 2 + (c.y + 0.7 - py) ** 2 + (c.z - pz) ** 2 < radius * radius && wreck(c, new Vector3(px, py, pz), power)) hits.push(new Vector3(c.x, c.y + 0.8, c.z));
  }
  return hits;
}

/** Nearest intact car within `range` of `p`, optionally excluding some. */
export function nearestCar(p: Vector3, range: number, exclude: Set<number> = new Set(), states: Car["state"][] = ["drive", "parked"]) {
  let best = -1;
  let bd = range * range;
  cars.forEach((c, i) => {
    if (exclude.has(i) || !states.includes(c.state)) return;
    const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

export type DriveInput = { throttle: number; steer: number; brake: boolean; boost: boolean };

/** Skid marks: a ring buffer of rear-wheel smudges laid while sliding (rendered by SkidMarks). */
export const skids = { list: Array.from({ length: 360 }, () => ({ x: 0, z: 0, yaw: 0, on: false })), cursor: 0, version: 0 };
function skid(x: number, z: number, yaw: number) {
  const s = skids.list[skids.cursor++ % skids.list.length];
  s.x = x;
  s.z = z;
  s.yaw = yaw;
  s.on = true;
  skids.version++;
}
let skidStep = 0;

/**
 * The player's vehicle: arcade handling with real feel. Velocity direction (`drift`) chases the
 * nose at a grip rate, so the handbrake (or a bike's rear) lets the tail slide; the body rolls into
 * corners and squats under throttle; Shift is a boost (and a wheelie on a bike at low speed).
 */
function drivePlayer(c: Car, i: number, dt: number, input: DriveInput, onSmash: (p: Vector3, power: number) => void) {
  const bike = isBike(c);
  const top = (bike ? 58 : 50) * (input.boost ? 1.35 : 1);
  const accel = input.throttle > 0 ? (bike ? 26 : 22) * (input.boost ? 1.5 : 1) : input.throttle < 0 ? (c.speed > 0 ? 42 : 14) : 5;
  const targetSpeed = input.throttle > 0 ? top : input.throttle < 0 ? -14 : 0;
  const before = c.speed;
  c.speed += Math.sign(targetSpeed - c.speed) * Math.min(Math.abs(targetSpeed - c.speed), accel * dt);
  if (input.brake) c.speed *= Math.max(0, 1 - dt * (bike ? 2.2 : 1.6));
  const speedAbs = Math.abs(c.speed);
  // Steering: quick at low speed, calmer at high speed; reverses with the gear.
  const steerRate = (bike ? 2.1 : 1.75) * (input.brake ? 1.35 : 1);
  c.yaw -= input.steer * steerRate * dt * Math.min(1, speedAbs / 5) * Math.sign(c.speed || 1) * (1 - Math.min(0.55, speedAbs / 110));
  // Grip: the travel direction catches up with the nose; the handbrake breaks traction.
  const grip = input.brake && speedAbs > 10 ? 1.4 : bike ? 9 : 7;
  const slip = Math.atan2(Math.sin(c.yaw - c.drift), Math.cos(c.yaw - c.drift));
  c.drift += slip * Math.min(1, grip * dt);
  const hx = heading(c.drift, tmp);
  c.x += hx.x * c.speed * dt;
  c.z += hx.z * c.speed * dt;
  // Body language: roll into the turn, squat/dive with acceleration, bikes lean hard.
  const turn = input.steer * Math.min(1, speedAbs / 25);
  const leanGoal = bike ? -turn * 0.75 : turn * 0.06 + slip * 0.08;
  c.lean += (leanGoal - c.lean) * Math.min(1, dt * (bike ? 5 : 6));
  const longAccel = (c.speed - before) / Math.max(dt, 1e-4);
  const wheelie = bike && input.boost && input.throttle > 0 && speedAbs < 34 ? 0.42 : 0;
  const pitchGoal = wheelie || Math.max(-0.05, Math.min(0.05, longAccel * 0.0025));
  c.pitch += (pitchGoal - c.pitch) * Math.min(1, dt * (wheelie ? 5 : 6));
  c.rot.set(c.pitch, 0, c.lean);
  // Skid marks while sliding hard or braking at speed.
  if ((Math.abs(slip) > 0.18 || (input.brake && speedAbs > 14)) && speedAbs > 8) {
    skidStep += speedAbs * dt;
    if (skidStep > 0.7) {
      skidStep = 0;
      const back = heading(c.yaw, new Vector3()).multiplyScalar(bike ? 0.7 : 1.4);
      const side = new Vector3(-back.z, 0, back.x).normalize().multiplyScalar(bike ? 0 : 0.9);
      skid(c.x - back.x + side.x, c.z - back.z + side.z, c.yaw);
      if (!bike) skid(c.x - back.x - side.x, c.z - back.z - side.z, c.yaw);
    }
  }
  const hit = collide(c.x, 0.2, c.z, bike ? 0.7 : 1.3, 1.2);
  if (hit.hit) {
    if (speedAbs > 12) onSmash(new Vector3(c.x, 0.8, c.z), speedAbs / 40);
    c.x = hit.x;
    c.z = hit.z;
    c.speed *= -0.25;
    c.drift = c.yaw;
  }
  c.x = Math.max(-ISLAND_X + 3, Math.min(ISLAND_X - 3, c.x));
  c.z = Math.max(-ISLAND_Z + 3, Math.min(ISLAND_Z - 3, c.z));
  c.y = surfaceBelow(c.x, c.z, 0.6);
  // Plough through traffic.
  if (speedAbs > 8) {
    const nose = heading(c.yaw, new Vector3());
    for (const p of hitCars(new Vector3(c.x + nose.x * 2, 0.8, c.z + nose.z * 2), bike ? 1.6 : 2.4, speedAbs, i)) onSmash(p, speedAbs / 30);
  }
}

/** Puts a vehicle back on its wheels when the player gets off. */
export function park(c: Car) {
  c.state = "parked";
  c.speed = 0;
  c.lean = 0;
  c.pitch = 0;
  c.drift = c.yaw;
  c.rot.set(0, 0, 0);
}

/** Advances traffic, wrecks and the player's car. */
export function stepCars(dt: number, player: Vector3, input: DriveInput | null, onSmash: (p: Vector3, power: number) => void) {
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (c.state === "drive") {
      // Brake for the hero or the car ahead in the same lane.
      let target = MAX_TRAFFIC_SPEED * (0.6 + ((i * 37) % 10) / 25);
      const hx = heading(c.yaw, tmp);
      const ahead = (px: number, pz: number, gap: number) => {
        const dx = px - c.x;
        const dz = pz - c.z;
        const fwd = dx * hx.x + dz * hx.z;
        return fwd > 0 && fwd < gap && Math.abs(dx * hx.z - dz * hx.x) < 2.2;
      };
      if (ahead(player.x, player.z, 14)) target = 0;
      for (let k = 0; k < TRAFFIC_COUNT && target > 0; k++) if (k !== i && cars[k].state !== "wreck" && ahead(cars[k].x, cars[k].z, 10)) target = Math.min(target, cars[k].speed * 0.9);
      c.speed += (target - c.speed) * Math.min(1, dt * 2);
      c.x += hx.x * c.speed * dt;
      c.z += hx.z * c.speed * dt;
      c.drift = c.yaw;
      // Loop at the shore (out of sight behind the seawall fog).
      if (c.axis === 0 && Math.abs(c.x) > ISLAND_X - 6) c.x = -Math.sign(c.x) * (ISLAND_X - 6);
      if (c.axis === 1 && Math.abs(c.z) > ISLAND_Z - 6) c.z = -Math.sign(c.z) * (ISLAND_Z - 6);
    } else if (c.state === "wreck") {
      c.wreckT += dt;
      c.vel.y -= 28 * dt;
      c.x += c.vel.x * dt;
      c.y += c.vel.y * dt;
      c.z += c.vel.z * dt;
      c.rot.addScaledVector(c.spin, dt);
      const floor = surfaceBelow(c.x, c.z, c.y + 0.5);
      if (c.y < floor) {
        c.y = floor;
        if (Math.abs(c.vel.y) > 4) onSmash(new Vector3(c.x, c.y + 0.5, c.z), 0.4);
        c.vel.y *= -0.25;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.spin.multiplyScalar(0.5);
      }
      const hit = collide(c.x, c.y, c.z, 1.2, 1.4);
      if (hit.hit) {
        c.x = hit.x;
        c.z = hit.z;
        c.vel.x *= -0.3;
        c.vel.z *= -0.3;
      }
      // Respawn traffic out of sight; parked hero cars return to their spot.
      if (c.wreckT > 9) {
        if (!c.home) spawnTraffic(c, Math.random, player);
        else {
          Object.assign(c, { x: c.home.x, y: 0, z: c.home.z, yaw: c.home.yaw, drift: c.home.yaw, state: "parked" });
          c.rot.set(0, 0, 0);
        }
      }
    } else if (c.state === "player" && input) {
      drivePlayer(c, i, dt, input, onSmash);
    }  }
}

/** Grid sanity for tests: every lane sits inside its road. */
export function lanesInRoads() {
  const ok: boolean[] = [];
  for (let line = 1; line < streetLines.length - 1; line++) for (const dir of [1, -1] as const) ok.push(Math.abs(laneCoord(0, line, dir, 0) - streetLines[line]) < STREET / 2 - 1);
  for (let line = 1; line < avenueLines.length - 1; line++) for (const dir of [1, -1] as const) for (const lane of [0, 1]) ok.push(Math.abs(laneCoord(1, line, dir, lane) - avenueLines[line]) < AVENUE / 2 - 1);
  return ok.every(Boolean);
}
