"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  type Group,
  type PerspectiveCamera,
  Vector3,
} from "three";
import { fallScore } from "@/lib/music";
import { HEROES } from "@/game/heroes";
import { useHeroModel } from "@/game/rig/model";
import { divePose, skydivePose } from "@/game/human/scriptedPoses";
import { useShader } from "@/game/useShader";
import type { ShaderMaterial } from "three";

/**
 * Dimensional travel: the human falls through a colourful vortex between worlds, past
 * floating islands with temples and waterfalls, towards a light with the city inside it.
 * Seven shots, about 10.6 s, hard cuts with a whoosh on each. The hero stays at the origin;
 * the world streams upward past him.
 */

/** Shot start times (s). */
export const SHOTS = [0, 1.6, 3.0, 4.6, 6.0, 7.6, 9.2] as const;
export const FALL_END = 10.6;
/** Fall speed through each shot (m/s): the orbit is the slow-motion beat, the last shot the dive. */
const SPEEDS = [32, 42, 50, 50, 13, 58, 130];

const shotAt = (t: number) => {
  let i = 0;
  while (i < SHOTS.length - 1 && t >= SHOTS[i + 1]) i++;
  return i;
};
const speedAt = (t: number) => {
  const i = shotAt(t);
  if (i === SHOTS.length - 1) return SPEEDS[i] + (t - SHOTS[i]) * 40;
  // Ease into the next shot's speed over the last 0.35 s.
  const k = Math.max(0, Math.min(1, (t - (SHOTS[i + 1] - 0.35)) / 0.35));
  return SPEEDS[i] + (SPEEDS[i + 1] - SPEEDS[i]) * k;
};
// Distance fallen at time t, tabulated (also lets islands be placed to pass at chosen moments).
const STEP = 0.01;
const TABLE = (() => {
  const n = Math.ceil((FALL_END + 3) / STEP) + 2;
  const out = new Float32Array(n);
  for (let i = 1; i < n; i++) out[i] = out[i - 1] + speedAt((i - 1) * STEP) * STEP;
  return out;
})();
const BEFORE = 4; // seconds of virtual fall before t = 0, so islands can already be passing.
const fallen = (t: number) => {
  if (t < 0) return t * SPEEDS[0];
  const f = t / STEP;
  const i = Math.min(TABLE.length - 2, Math.floor(f));
  return TABLE[i] + (TABLE[i + 1] - TABLE[i]) * (f - i);
};

// ------------------------------------------------------------------ shaders

const PALETTE = /* glsl */ `
vec3 pal(float t) {
  t = fract(t);
  vec3 a = vec3(1.0, 0.7, 0.22), b = vec3(0.1, 0.85, 0.95), c = vec3(0.56, 0.33, 1.0), d = vec3(1.0, 0.25, 0.62);
  return t < 0.25 ? mix(a, b, t * 4.0) : t < 0.5 ? mix(b, c, t * 4.0 - 1.0) : t < 0.75 ? mix(c, d, t * 4.0 - 2.0) : mix(d, a, t * 4.0 - 3.0);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

const u = {
  tunnel: { uScroll: { value: 0 }, uTime: { value: 0 } },
  streaks: { uScroll: { value: 0 } },
  sparks: { uScroll: { value: 0 }, uTime: { value: 0 } },
  exit: { uTime: { value: 0 }, uCity: { value: 0 }, uGlow: { value: 0.4 } },
  water: { uTime: { value: 0 } },
};

const TUNNEL_VERT = /* glsl */ `
varying vec3 vPos;
void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TUNNEL_FRAG = /* glsl */ `
uniform float uScroll; uniform float uTime; varying vec3 vPos;
${PALETTE}
void main() {
  float ang = atan(vPos.z, vPos.x);
  float y = vPos.y + uScroll;
  float swirl = ang / 6.2831 * 2.0 + y * 0.006 + uTime * 0.04;
  // Broad colour bands that twist down the tunnel, plus fine speed streaks.
  float warp = noise(vec2(ang * 3.0, y * 0.01)) * 0.6;
  vec3 col = pal(swirl + warp);
  float bands = 0.45 + 0.55 * pow(0.5 + 0.5 * sin((swirl + warp) * 6.2831 * 3.0), 2.0);
  float streak = pow(noise(vec2(ang * 60.0, y * 0.015)), 7.0) * 3.5;
  col = col * bands * 0.85 + vec3(1.0, 0.95, 0.85) * streak;
  // Brighter towards the exit below, darker towards the entrance above.
  float depth = smoothstep(120.0, -380.0, vPos.y);
  col *= 0.35 + depth * 1.3;
  col = mix(col, vec3(1.0, 0.92, 0.75), smoothstep(-260.0, -420.0, vPos.y));
  gl_FragColor = vec4(col, 1.0);
}`;

const STREAK_VERT = /* glsl */ `
attribute float aEnd; attribute vec3 aColor; uniform float uScroll; varying vec3 vColor; varying float vEnd;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uScroll * 1.6, 420.0) - 340.0 + aEnd * 22.0;
  vColor = aColor; vEnd = aEnd;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const STREAK_FRAG = /* glsl */ `
varying vec3 vColor; varying float vEnd;
void main() { gl_FragColor = vec4(vColor * 1.5, (1.0 - vEnd) * 0.75); }`;

const SPARK_VERT = /* glsl */ `
attribute vec3 aColor; uniform float uScroll; uniform float uTime; varying vec3 vColor; varying float vTw;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uScroll, 360.0) - 300.0;
  vColor = aColor;
  vTw = 0.6 + 0.4 * sin(uTime * 6.0 + position.x * 7.0 + position.z * 3.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(260.0 / -mv.z, 1.5, 9.0);
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = /* glsl */ `
varying vec3 vColor; varying float vTw;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor * 2.0 * vTw, smoothstep(0.5, 0.0, d));
}`;

const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The way out: a white-gold light that resolves into a city grid at night as it nears.
const EXIT_FRAG = /* glsl */ `
uniform float uTime; uniform float uCity; uniform float uGlow; varying vec2 vUv;
${PALETTE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  // A Manhattan-like grid: long avenues, short streets, lit windows between.
  vec2 g = vec2(p.x * 7.0, p.y * 18.0);
  vec2 cell = abs(fract(g) - 0.5);
  float avenue = smoothstep(0.43, 0.49, cell.x);
  float street = smoothstep(0.4, 0.48, cell.y);
  float roads = max(avenue, street * 0.8);
  float windows = step(0.55, hash(floor(p * 90.0))) * (1.0 - roads) * 0.55;
  vec3 city = vec3(0.03, 0.04, 0.1) + roads * vec3(1.0, 0.72, 0.35) * 1.3 + windows * vec3(0.75, 0.85, 1.0);
  city += vec3(0.9, 0.3, 0.8) * smoothstep(0.12, 0.0, length(p - vec2(0.0, 0.1))) * 0.8;
  vec3 glow = mix(vec3(1.0, 0.97, 0.9), pal(r * 0.8 - uTime * 0.1), smoothstep(0.15, 0.95, r));
  vec3 col = mix(glow * (1.5 - r * 0.6), city, uCity * smoothstep(0.92, 0.35, r));
  float a = smoothstep(1.0, 0.75, r) * min(1.0, uGlow + uCity);
  gl_FragColor = vec4(col, a);
}`;
// The entrance above: a spiral of the palette around a white core.
const ENTRY_FRAG = /* glsl */ `
uniform float uTime; varying vec2 vUv;
${PALETTE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float s = a / 6.2831 * 3.0 + 2.2 / (r + 0.2) - uTime * 0.5;
  vec3 col = pal(s * 0.5) * (0.55 + 0.45 * sin(s * 6.2831));
  col = mix(col, vec3(1.0, 0.95, 1.0), smoothstep(0.3, 0.0, r));
  gl_FragColor = vec4(col * 1.2, smoothstep(1.0, 0.85, r));
}`;
const WATER_FRAG = /* glsl */ `
uniform float uTime; varying vec2 vUv;
void main() {
  float s = sin(vUv.y * 40.0 + uTime * 14.0 + sin(vUv.x * 12.0) * 2.0) * 0.5 + 0.5;
  float edge = sin(vUv.x * 3.14159);
  float a = edge * vUv.y * (0.35 + s * 0.4);
  gl_FragColor = vec4(mix(vec3(0.55, 0.9, 1.0), vec3(1.0), s * 0.6), a);
}`;

// ------------------------------------------------------------------ world

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

type IslandDef = { pass: number; x: number; z: number; size: number; spin: number; temple: boolean; falls: boolean; seed: number };

const ISLANDS: IslandDef[] = (() => {
  const r = rand(7);
  const out: IslandDef[] = [];
  for (let pass = -BEFORE; pass < FALL_END + 1; pass += 0.62) {
    const a = r() * Math.PI * 2;
    const rad = 10 + r() * 15;
    out.push({ pass: pass + r() * 0.3, x: Math.cos(a) * rad, z: Math.sin(a) * rad, size: 1.6 + r() * 3.2, spin: (r() - 0.5) * 0.3, temple: r() > 0.35, falls: r() > 0.3, seed: Math.floor(r() * 1e6) });
  }
  // Hero islands placed for the shots: one rushing past behind him in the side shot,
  // one looming above in the low shot, one sweeping through the orbit.
  out.push({ pass: 3.75, x: -15, z: -7, size: 3.2, spin: 0.15, temple: true, falls: true, seed: 11 });
  out.push({ pass: 4.95, x: 6, z: -8, size: 4.5, spin: -0.1, temple: true, falls: true, seed: 12 });
  out.push({ pass: 6.9, x: -5, z: 7, size: 3.8, spin: 0.2, temple: true, falls: true, seed: 13 });
  return out;
})();

const MAT = {
  tunnel: { vertexShader: TUNNEL_VERT, fragmentShader: TUNNEL_FRAG, uniforms: u.tunnel, side: BackSide, depthWrite: false },
  exit: { vertexShader: UV_VERT, fragmentShader: EXIT_FRAG, uniforms: u.exit, transparent: true, depthWrite: false },
  entry: { vertexShader: UV_VERT, fragmentShader: ENTRY_FRAG, uniforms: u.tunnel, transparent: true, depthWrite: false, side: DoubleSide },
  streaks: { vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, uniforms: u.streaks, transparent: true, depthWrite: false, blending: AdditiveBlending },
  sparks: { vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, uniforms: u.sparks, transparent: true, depthWrite: false, blending: AdditiveBlending },
  water: { vertexShader: UV_VERT, fragmentShader: WATER_FRAG, uniforms: u.water, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending },
};

const ROCK = new Color("#6b4f3a");
const ROCK_DARK = new Color("#3b2a20");
const GRASS = new Color("#4fae5c");
const GOLD = new Color("#f8c25c");
const STONE = new Color("#efe6d4");

function Island({ def, register, water }: { def: IslandDef; register: (g: Group | null) => void; water: ShaderMaterial }) {
  const r = useMemo(() => rand(def.seed + 1), [def.seed]);
  const trees = useMemo(() => Array.from({ length: 3 + Math.floor(r() * 4) }, () => [(r() - 0.5) * 1.5, (r() - 0.5) * 1.5, 0.3 + r() * 0.35] as const), [r]);
  const cols = [-0.42, -0.14, 0.14, 0.42];
  return (
    <group
      ref={register}
      position={[def.x, -1000, def.z]}
      scale={def.size}
    >
      <mesh rotation-x={Math.PI} position-y={-0.85}>
        <coneGeometry args={[1, 1.7, 7, 2]} />
        <meshStandardMaterial color={ROCK} flatShading roughness={0.95} />
      </mesh>
      <mesh rotation-x={Math.PI} position-y={-1.75} scale={[0.45, 0.6, 0.45]}>
        <coneGeometry args={[1, 1.4, 6]} />
        <meshStandardMaterial color={ROCK_DARK} flatShading />
      </mesh>
      <mesh position-y={0.02}>
        <cylinderGeometry args={[1.02, 1, 0.12, 7]} />
        <meshStandardMaterial color={GRASS} flatShading roughness={0.8} />
      </mesh>
      {trees.map(([x, z, h], i) => (
        <mesh key={i} position={[x, 0.08 + h / 2, z]}>
          <coneGeometry args={[h * 0.35, h, 5]} />
          <meshStandardMaterial color="#2f7d46" flatShading />
        </mesh>
      ))}
      {def.temple && (
        <group position={[0.1, 0.08, 0.1]} scale={0.55}>
          <mesh position-y={0.06}>
            <boxGeometry args={[1.1, 0.12, 0.8]} />
            <meshStandardMaterial color={STONE} />
          </mesh>
          {cols.map((x) =>
            [-0.28, 0.28].map((z) => (
              <mesh key={`${x}${z}`} position={[x, 0.36, z]}>
                <cylinderGeometry args={[0.045, 0.05, 0.5, 6]} />
                <meshStandardMaterial color={STONE} />
              </mesh>
            )),
          )}
          <mesh position-y={0.66} rotation-y={Math.PI / 4}>
            <coneGeometry args={[0.78, 0.38, 4]} />
            <meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.55} metalness={0.6} roughness={0.35} />
          </mesh>
        </group>
      )}
      {def.falls && (
        <mesh position={[0.95, -2.6, 0]} rotation-y={Math.PI / 2} material={water}>
          <planeGeometry args={[0.45, 5.4]} />
        </mesh>
      )}
    </group>
  );
}

function Streaks() {
  const geometry = useMemo(() => {
    const n = 420;
    const r = rand(3);
    const pos = new Float32Array(n * 6);
    const end = new Float32Array(n * 2);
    const col = new Float32Array(n * 6);
    const palette = ["#fbbf24", "#22d3ee", "#a78bfa", "#f472b6", "#ffffff"].map((c) => new Color(c));
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const rad = 3 + r() * 28;
      const y = r() * 420;
      const c = palette[Math.floor(r() * palette.length)];
      for (let k = 0; k < 2; k++) {
        pos.set([Math.cos(a) * rad, y, Math.sin(a) * rad], i * 6 + k * 3);
        end[i * 2 + k] = k;
        col.set([c.r, c.g, c.b], i * 6 + k * 3);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aEnd", new BufferAttribute(end, 1));
    g.setAttribute("aColor", new BufferAttribute(col, 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useShader(MAT.streaks);
  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}

function Sparks() {
  const geometry = useMemo(() => {
    const n = 1800;
    const r = rand(5);
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const palette = ["#fde68a", "#67e8f9", "#c4b5fd", "#f9a8d4"].map((c) => new Color(c));
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const rad = 1.5 + Math.sqrt(r()) * 30;
      pos.set([Math.cos(a) * rad, r() * 360, Math.sin(a) * rad], i * 3);
      const c = palette[i % palette.length];
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aColor", new BufferAttribute(col, 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useShader(MAT.sparks);
  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

// ------------------------------------------------------------------ the falling hero

function FallingHero() {
  const model = useHeroModel(HEROES.human);
  const spin = useRef<Group>(null);
  const body = useRef<Group>(null);
  useFrame(() => {
    if (!model || !spin.current || !body.current) return;
    const t = fallClock.t;
    const shot = shotAt(t);
    // Face down and spread, a slow spin through the orbit, then tipping head-first into the dive.
    const dive = shot === 6 ? Math.min(1, (t - SHOTS[6]) / 0.6) : 0;
    const e = dive * dive * (3 - 2 * dive);
    body.current.rotation.set(Math.PI / 2 + e * (Math.PI / 2) + Math.sin(t * 1.3) * 0.08, 0, Math.sin(t * 0.9) * 0.12);
    spin.current.rotation.y = shot === 4 ? ((t - SHOTS[4]) / (SHOTS[5] - SHOTS[4])) * Math.PI * 0.8 : shot > 4 ? Math.PI * 0.8 : 0;
    const pose = e > 0.5 ? divePose(t) : skydivePose(t, shot === 4 ? 0.4 : 1);
    model.rig.apply(pose, { turn: 0, nod: -0.55 * (1 - e), tilt: 0 });
  });
  if (!model) return null;
  const { fit, pelvis } = model;
  return (
    <group ref={spin}>
      <group ref={body}>
        <group scale={fit} position={[-pelvis.x * fit, -pelvis.y * fit, -pelvis.z * fit]}>
          <primitive object={model.scene} dispose={null} />
        </group>
      </group>
    </group>
  );
}

// ------------------------------------------------------------------ camera and timeline

/** The fall's clock (real seconds) and the flash overlay; one fall plays at a time. */
const fallClock = { t: 0, flash: null as HTMLDivElement | null };
const camPos = new Vector3();
const camLook = new Vector3();
const ease = (x: number) => x * x * (3 - 2 * x);

/** The seven shots. `k` is progress through the shot (0..1). */
function shotCamera(shot: number, k: number, t: number): number {
  const e = ease(k);
  switch (shot) {
    case 0: // The drop: high above, the tiny figure against the vortex.
      camPos.set(0.5, 30 - e * 16, 6 - e * 2);
      camLook.set(0, -4, 0);
      return 58;
    case 1: // Face close-up from below, hair and shirt in the wind.
      camPos.set(0.35 + Math.sin(t * 23) * 0.015, -1.45, 1.55 + e * 0.15);
      camLook.set(0, -0.1, 0.72);
      return 42;
    case 2: // Side tracking: an island rushes past behind him.
      camPos.set(5.2 - e * 1.4, 0.8, 0.9 - e * 0.6);
      camLook.set(0, -0.2, 0.2);
      return 50;
    case 3: // From below: his silhouette against the swirling sky he fell from.
      camPos.set(0.8, -7.5 + e * 1.5, -2.6);
      camLook.set(0, 2, 0.4);
      return 64;
    case 4: {
      // Slow-motion 360° orbit.
      const a = e * Math.PI * 2 + 0.4;
      camPos.set(Math.sin(a) * 4.6, 1.1 + Math.sin(e * Math.PI) * 1.4, Math.cos(a) * 4.6);
      camLook.set(0, 0, 0.2);
      return 48;
    }
    case 5: // Over his shoulder, down towards the light and the city within it.
      camPos.set(0.7, 2.4 - e * 0.5, 1.2);
      camLook.set(0, -40, -14);
      return 56 + e * 6;
    default: // Into the light.
      camPos.set(0.3, 3.2 - e * 1.0, 0.35);
      camLook.set(0, -80, -1.5);
      return 62 + e * 48;
  }
}

function Timeline({ onDone }: { onDone: () => void }) {
  const done = useRef(false);
  useFrame((state, rawDt) => {
    const camera = state.camera as PerspectiveCamera;
    const dt = Math.min(rawDt, 0.05);
    fallClock.t += dt;
    const t = fallClock.t;
    const s = fallen(t);
    u.tunnel.uScroll.value = s;
    u.tunnel.uTime.value = t;
    u.streaks.uScroll.value = s;
    u.sparks.uScroll.value = s;
    u.sparks.uTime.value = t;
    u.water.uTime.value = t;
    u.exit.uTime.value = t;
    u.exit.uCity.value = Math.max(0, Math.min(1, (t - SHOTS[5]) / 2.2));
    u.exit.uGlow.value = 0.35 + Math.max(0, (t - SHOTS[5]) / 3) * 0.8;

    const shot = shotAt(t);
    const end = shot < SHOTS.length - 1 ? SHOTS[shot + 1] : FALL_END;
    const fov = shotCamera(shot, Math.min(1, (t - SHOTS[shot]) / (end - SHOTS[shot])), t);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.fov = fov;
    camera.updateProjectionMatrix();

    // White in from the gateway; white out into the city.
    if (fallClock.flash) {
      const fin = Math.max(0, 1 - t / 0.6);
      const fout = Math.max(0, Math.min(1, (t - (FALL_END - 0.55)) / 0.5));
      fallClock.flash.style.opacity = String(Math.max(fin, fout));
    }
    if (t >= FALL_END && !done.current) {
      done.current = true;
      onDone();
    }
  });
  return null;
}

function Islands() {
  const refs = useRef<(Group | null)[]>([]);
  const water = useShader(MAT.water);
  useFrame(() => {
    const t = fallClock.t;
    const now = fallen(t);
    ISLANDS.forEach((d, i) => {
      const g = refs.current[i];
      if (!g) return;
      const y = now - fallen(d.pass);
      g.visible = y > -360 && y < 80;
      g.position.y = y;
      g.rotation.y = d.spin * t + i;
    });
  });
  return (
    <>
      {ISLANDS.map((d, i) => (
        <Island
          key={i}
          def={d}
          water={water}
          register={(g) => {
            refs.current[i] = g;
          }}
        />
      ))}
    </>
  );
}

/** The tunnel, the exit light below and the entrance far above. */
function Vortex() {
  const tunnel = useShader(MAT.tunnel);
  const exit = useShader(MAT.exit);
  const entry = useShader(MAT.entry);
  return (
    <>
      <mesh position-y={-150} frustumCulled={false} material={tunnel}>
        <cylinderGeometry args={[34, 34, 600, 72, 1, true]} />
      </mesh>
      <mesh position-y={-330} rotation-x={-Math.PI / 2} material={exit}>
        <circleGeometry args={[40, 64]} />
      </mesh>
      <mesh position-y={140} rotation-x={Math.PI / 2} material={entry}>
        <circleGeometry args={[36, 64]} />
      </mesh>
    </>
  );
}

/** The whole dimensional fall: its own canvas, its own score. Calls `onDone` at the end or on skip. */
export default function DimensionalFall({ onDone, dpr }: { onDone: () => void; dpr: [number, number] }) {
  const finished = useRef(false);
  const finish = useRef(onDone);
  useEffect(() => {
    finish.current = onDone;
  }, [onDone]);
  const end = useMemo(
    () => () => {
      if (finished.current) return;
      finished.current = true;
      finish.current();
    },
    [],
  );
  useEffect(() => {
    fallClock.t = 0;
    // Dev-only inspection hook for the screenshot scripts.
    (window as unknown as { __fall?: unknown }).__fall = fallClock;
    return fallScore(FALL_END, [...SHOTS]);
  }, []);

  return (
    <div className="absolute inset-0 z-20 bg-black">
      <Canvas dpr={dpr} gl={{ antialias: true, powerPreference: "high-performance", stencil: false }} camera={{ fov: 58, near: 0.05, far: 900, position: [0, 30, 6] }} aria-hidden>
        <color attach="background" args={["#05020c"]} />
        <hemisphereLight args={["#c4b5fd", "#22d3ee", 1.1]} />
        <directionalLight position={[0, -40, 10]} intensity={2.2} color="#ffe2a8" />
        <directionalLight position={[10, 30, 20]} intensity={0.8} color="#f0abfc" />
        <Vortex />
        <Streaks />
        <Sparks />
        <Islands />
        <FallingHero />
        <Timeline onDone={end} />
      </Canvas>
      {/* Cinematic bars, the skip and the white flashes. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[9vh] bg-black" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
      <div
        ref={(el) => {
          fallClock.flash = el;
        }}
        aria-hidden className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: 1 }} />
      <p className="sr-only" role="status">
        Falling through the dimensions into Kamalan&apos;s world. Press Escape to skip.
      </p>
      <SkipFall onSkip={end} />
    </div>
  );
}

function SkipFall({ onSkip }: { onSkip: () => void }) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        onSkip();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [onSkip]);
  return (
    <button type="button" onClick={onSkip} className="absolute right-5 bottom-[calc(9vh+1rem)] rounded-full border border-white/25 bg-black/50 px-4 py-2 font-mono text-xs tracking-[0.3em] text-white/80 uppercase backdrop-blur-md transition hover:border-white/60 hover:text-white">
      Skip intro <span aria-hidden>▸▸</span>
    </button>
  );
}
