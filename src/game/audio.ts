import type { Vector3 } from "three";
import { Loop, setMuffle, sfx } from "@/lib/sound";
import { blockCenter } from "./city/layout";
import { rt } from "./state";

/**
 * Game audio glue: positional one-shots (quieter and panned with distance from the hero,
 * relative to the camera) and the continuous city mix, steered once per frame.
 */

/** Gain and pan for a sound at `p`, heard by the hero with the camera's orientation. */
export function at(p: Vector3, reach = 40) {
  const dx = p.x - rt.pos.x;
  const dy = p.y - rt.pos.y;
  const dz = p.z - rt.pos.z;
  const d = Math.hypot(dx, dy, dz);
  // Camera right vector (yaw only).
  const rx = Math.cos(rt.camYaw);
  const rz = -Math.sin(rt.camYaw);
  const pan = d > 1 ? ((dx * rx + dz * rz) / d) * 0.8 : 0;
  return { gain: 1 / (1 + (d / reach) ** 2), pan };
}

const loops = {
  engine: new Loop("engine", "vehicles"),
  bike: new Loop("bike", "vehicles"),
  thrust: new Loop("thrust", "heroes"),
  wind: new Loop("wind", "ambience"),
  city: new Loop("city", "ambience"),
  crowd: new Loop("crowd", "ambience"),
  water: new Loop("water", "ambience"),
};

const SQUARE = { x: 0, z: -23 };
const FOUNTAIN = blockCenter(0, -5);
let hornIn = 8;
let screechCool = 0;
let lastGear = 0;
let muffled = false;

export type MixInput = { thrust: number; driving: boolean; bike: boolean; carSpeed: number; throttle: number; steer: number; dt: number; nearbyCar: Vector3 | null };

/** Per-frame mix: engines, thrusters, wind, the city bed, Times Square crowd, fountain. */
export function updateMix(m: MixInput) {
  const speed = rt.vel.length();
  const height = rt.pos.y;
  const airborne = rt.mode === "fly" || rt.mode === "swing" || rt.mode === "air" || rt.mode === "zip" || rt.mode === "wallrun";
  loops.thrust.update(m.thrust > 0 ? Math.min(1, 0.35 + m.thrust * 0.45) : 0, Math.min(1, speed / 70));
  loops.wind.update(airborne ? Math.min(1, speed / 45 + height / 400) : Math.min(0.3, speed / 60), Math.min(1, speed / 60));
  // City hum fades with altitude; the crowd and the fountain are local.
  loops.city.update(Math.max(0.15, 1 - height / 220), 0);
  const sq = Math.hypot(rt.pos.x - SQUARE.x, rt.pos.z - SQUARE.z);
  loops.crowd.update(Math.max(0, 1 - sq / 70) * Math.max(0, 1 - height / 60), 0);
  const fo = Math.hypot(rt.pos.x - FOUNTAIN[0], rt.pos.z - FOUNTAIN[1]);
  loops.water.update(Math.max(0, 1 - fo / 30) * Math.max(0, 1 - height / 30), 0);

  if (m.driving) {
    const s = Math.abs(m.carSpeed);
    // Fake gearbox: rpm climbs through each gear, drops on the shift.
    const gear = Math.min(5, Math.floor(s / 9));
    const inGear = (s - gear * 9) / 9;
    const rpm = Math.min(1, 0.15 + inGear * 0.7 + gear * 0.04 + Math.abs(m.throttle) * 0.1);
    const voice = m.bike ? loops.bike : loops.engine;
    (m.bike ? loops.engine : loops.bike).stop();
    voice.update(0.4 + Math.abs(m.throttle) * 0.6, rpm);
    if (gear !== lastGear) {
      if (gear > lastGear) sfx.shift();
      lastGear = gear;
    }
    screechCool -= m.dt;
    if (screechCool <= 0 && s > 14 && Math.abs(m.steer) > 0.6) {
      sfx.screech(Math.min(1, s / 30));
      screechCool = 1.1;
    }
  } else {
    loops.engine.stop();
    loops.bike.stop();
    lastGear = 0;
  }

  // Occasional horns from nearby traffic.
  hornIn -= m.dt;
  if (hornIn <= 0) {
    hornIn = 6 + Math.random() * 12;
    if (m.nearbyCar && height < 40) sfx.horn(at(m.nearbyCar, 30));
  }
}

/** Slow motion: muffle the mix and play the time-warp. */
export function slowmoAudio(on: boolean) {
  if (on === muffled) return;
  muffled = on;
  setMuffle(on ? 0.62 : 0);
  if (on) sfx.slowmoIn();
  else sfx.slowmoOut();
}

export function stopMix() {
  for (const l of Object.values(loops)) l.stop();
  setMuffle(0);
  muffled = false;
}

export { sfx };
