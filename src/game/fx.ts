/**
 * Effect state (beams, explosions, debris) as pooled plain data. Gameplay pushes
 * events here; Effects.tsx renders them. Nothing allocates per frame in steady state.
 */
import { Vector3 } from "three";
import { surfaceBelow } from "./city/layout";
import { rt } from "./state";
import { at, sfx } from "./audio";

/** Body points published by the avatar every frame (world space). */
export const body = {
  rightHand: new Vector3(),
  leftHand: new Vector3(),
  chest: new Vector3(),
  /** The head bone (film: the phone faces it, the fill light finds it). */
  head: new Vector3(),
  /** Pelvis height above the feet when standing (m). */
  pelvis: 0,
  thrusters: [new Vector3(), new Vector3(), new Vector3(), new Vector3()],
  thrustDirs: [new Vector3(0, -1, 0), new Vector3(0, -1, 0), new Vector3(0, -1, 0), new Vector3(0, -1, 0)],
  ready: false,
};

export type Beam = { from: Vector3; to: Vector3; life: number; max: number; heavy: boolean };
export type Blast = { pos: Vector3; life: number; power: number };
export type Shard = { pos: Vector3; vel: Vector3; life: number; spin: number };

export const fx = {
  beams: Array.from({ length: 8 }, (): Beam => ({ from: new Vector3(), to: new Vector3(), life: 0, max: 0.14, heavy: false })),
  blasts: Array.from({ length: 10 }, (): Blast => ({ pos: new Vector3(), life: 0, power: 1 })),
  shards: Array.from({ length: 160 }, (): Shard => ({ pos: new Vector3(), vel: new Vector3(), life: 0, spin: 0 })),
  thrust: 0,
  /** Web line visible this frame (swing or zip). */
  web: { on: false, to: new Vector3() },
};

let beamCursor = 0;
let blastCursor = 0;
let shardCursor = 0;

export function beam(from: Vector3, to: Vector3, heavy = false) {
  const b = fx.beams[beamCursor++ % fx.beams.length];
  b.from.copy(from);
  b.to.copy(to);
  b.max = heavy ? 0.45 : 0.14;
  b.life = b.max;
  b.heavy = heavy;
}

export function explode(pos: Vector3, power = 1) {
  const e = fx.blasts[blastCursor++ % fx.blasts.length];
  e.pos.copy(pos);
  e.power = power;
  e.life = 1;
  const n = Math.round(4 + power * 18);
  for (let i = 0; i < n; i++) {
    const s = fx.shards[shardCursor++ % fx.shards.length];
    s.pos.copy(pos);
    s.vel.set((Math.random() - 0.5) * 18, 4 + Math.random() * 14, (Math.random() - 0.5) * 18).multiplyScalar(0.5 + power * 0.6);
    s.life = 1.2 + Math.random() * 1.2;
    s.spin = Math.random() * 10;
  }
  // Sparks for small hits; a real blast (metal and glass) for big ones.
  const where = at(pos, 70);
  if (power < 0.3) sfx.sparks(where);
  else {
    sfx.explosion(power, where);
    if (power >= 0.8) {
      sfx.crunch(where);
      sfx.glass(where);
    }
  }
  // Camera shake falls off with distance from the hero.
  rt.shake = Math.max(rt.shake, power * 0.8 * Math.max(0, 1 - pos.distanceTo(rt.pos) / 80));
}

export function stepFx(dt: number) {
  for (const b of fx.beams) b.life = Math.max(0, b.life - dt);
  for (const e of fx.blasts) e.life = Math.max(0, e.life - dt * 1.4);
  for (const s of fx.shards) {
    if (s.life <= 0) continue;
    s.life -= dt;
    s.vel.y -= 26 * dt;
    s.pos.addScaledVector(s.vel, dt);
    const floor = surfaceBelow(s.pos.x, s.pos.z, s.pos.y + 0.2);
    if (s.pos.y < floor) {
      s.pos.y = floor;
      s.vel.multiplyScalar(0.4);
      s.vel.y = Math.abs(s.vel.y) * 0.3;
    }
  }
}
