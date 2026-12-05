import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, BufferAttribute, type BufferGeometry, ConeGeometry, CylinderGeometry, InstancedBufferAttribute, type InstancedMesh, type Material, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, SphereGeometry, UniformsLib, UniformsUtils, Vector4 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useDispose } from "@/world/scene/useDispose";
import { AVENUE, avenueLines, BLOCK_X, BLOCK_Z, blockCenter, blockKind, ISLAND_X, ISLAND_Z, mulberry32, NX, NZ, PARK_BLOCKS, PITCH_X, PITCH_Z, SQUARE_BLOCKS, STREET, streetLines, waterTowers } from "./layout";
import { MOON_DIR, NIGHT } from "./palette";

const KIND_CODE = { city: 0, park: 1, square: 2, landmark: 3 } as const;
const COLS = 2 * NX + 1;
const ROWS = 2 * NZ + 1;
const kinds = Array.from({ length: COLS * ROWS }, (_, k) => KIND_CODE[blockKind(Math.floor(k / ROWS) - NX, (k % ROWS) - NZ)]);

/** Outer bounds of a set of blocks (minX, minZ, maxX, maxZ). */
function rectOf(blocks: [number, number][]) {
  const xs = blocks.map(([i]) => blockCenter(i, 0)[0]);
  const zs = blocks.map(([, j]) => blockCenter(0, j)[1]);
  return new Vector4(Math.min(...xs) - BLOCK_X / 2, Math.min(...zs) - BLOCK_Z / 2, Math.max(...xs) + BLOCK_X / 2, Math.max(...zs) + BLOCK_Z / 2);
}
export const PARK_RECT = rectOf(PARK_BLOCKS);
export const SQUARE_RECT = rectOf(SQUARE_BLOCKS);

/** Avenues, cross streets, sidewalks, Central Park, Times Square and landmark plazas in one shader. */
export function Ground() {
  const geometry = useMemo(() => new PlaneGeometry(ISLAND_X * 2, ISLAND_Z * 2).rotateX(-Math.PI / 2), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        fog: true,
        uniforms: UniformsUtils.merge([UniformsLib.fog, { kinds: { value: kinds }, park: { value: PARK_RECT }, square: { value: SQUARE_RECT } }]),
        vertexShader: /* glsl */ `
          varying vec2 vXZ;
          #include <fog_pars_vertex>
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vXZ = wp.xz;
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform float kinds[${kinds.length}];
          uniform vec4 park, square;
          varying vec2 vXZ;
          #include <fog_pars_fragment>
          const vec2 PITCH = vec2(${PITCH_X.toFixed(1)}, ${PITCH_Z.toFixed(1)});
          const vec2 HALF = vec2(${(BLOCK_X / 2).toFixed(1)}, ${(BLOCK_Z / 2).toFixed(1)});
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          float aa(float d, float w) { float f = fwidth(d); return 1.0 - smoothstep(w - f, w + f, abs(d)); }
          bool inRect(vec2 p, vec4 r) { return p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w; }
          void main() {
            vec2 bi = floor(vXZ / PITCH + 0.5);
            vec2 local = vXZ - bi * PITCH;
            bool inX = abs(local.x) < HALF.x;
            bool inZ = abs(local.y) < HALF.y;
            float grain = (hash(floor(vXZ * 9.0)) * 0.5 + hash(floor(vXZ * 2.3)) * 0.5) * 0.018;
            vec3 col;
            if (inRect(vXZ, park)) {
              // Central Park: lawns with winding paths and lamp-lit walks.
              col = vec3(0.05, 0.12, 0.065) + grain * 2.0;
              float path = abs(sin(vXZ.x * 0.035 + sin(vXZ.y * 0.02) * 2.0) * 40.0 - mod(vXZ.y, 80.0) + 40.0);
              col = mix(col, vec3(0.28, 0.26, 0.23), aa(path, 1.6));
              col = mix(col, vec3(0.28, 0.26, 0.23), aa(vXZ.x, 2.2));
            } else if (inRect(vXZ, square)) {
              // Times Square: dark pedestrian paving (the LED walls light it) and glowing red steps at the north end.
              vec2 tile = fract(vXZ / 2.5);
              col = vec3(0.15, 0.14, 0.16) + grain - 0.05 * max(aa(tile.x, 0.03), aa(tile.y, 0.03));
              // LED spill from the canyon walls and the screen tower.
              col += mix(vec3(0.22, 0.05, 0.18), vec3(0.05, 0.14, 0.26), step(0.0, vXZ.x)) * exp(-(square.z - abs(vXZ.x)) / 6.0);
              col += vec3(0.24, 0.18, 0.08) * exp(-max(vXZ.y - square.y - 6.0, 0.0) / 9.0) * smoothstep(16.0, 8.0, abs(vXZ.x));
              float steps = step(square.y + 9.0, vXZ.y) * step(vXZ.y, square.y + 17.0) * step(abs(vXZ.x), 9.0);
              col = mix(col, vec3(0.9, 0.08, 0.12) * (0.75 + 0.5 * step(0.5, fract(vXZ.y))), steps);
            } else if (inX && inZ) {
              int idx = int((bi.x + ${NX}.0) * ${ROWS}.0 + (bi.y + ${NZ}.0));
              float kind = (abs(bi.x) <= ${NX}.0 && abs(bi.y) <= ${NZ}.0) ? kinds[idx] : 0.0;
              float edge = min(HALF.x - abs(local.x), HALF.y - abs(local.y));
              vec2 slab = fract(vXZ / 2.0);
              col = vec3(0.23, 0.23, 0.25) + grain - 0.04 * max(aa(slab.x, 0.02), aa(slab.y, 0.02));
              col = mix(col, vec3(0.42, 0.42, 0.44), aa(edge - 0.15, 0.15)); // curb
              if (kind > 2.5 && edge > 2.0) {
                vec2 g = fract(vXZ / 4.0);
                col = vec3(0.32, 0.31, 0.33) + grain - 0.06 * max(aa(g.x, 0.02), aa(g.y, 0.02)); // granite plaza
              }
            } else {
              col = vec3(0.07, 0.072, 0.085) + grain;
              if (!inX && inZ) {
                // Avenue (north–south): double yellow centre, dashed lane dividers.
                float c = abs(local.x) - PITCH.x * 0.5;
                col = mix(col, vec3(0.85, 0.65, 0.12), aa(abs(c) - 0.18, 0.07));
                col = mix(col, vec3(0.78), aa(abs(c) - 4.8, 0.08) * step(0.5, fract(vXZ.y / 6.0)));
                float toCorner = HALF.y - abs(local.y);
                col = mix(col, vec3(0.75), step(toCorner, 2.6) * step(0.4, toCorner) * step(0.5, fract(local.x / 1.2)));
              } else if (inX && !inZ) {
                // Cross street (east–west).
                float c = abs(local.y) - PITCH.y * 0.5;
                col = mix(col, vec3(0.85, 0.65, 0.12), aa(abs(c) - 0.15, 0.06));
                float toCorner = HALF.x - abs(local.x);
                col = mix(col, vec3(0.75), step(toCorner, 2.6) * step(0.4, toCorner) * step(0.5, fract(local.y / 1.2)));
              }
            }
            // Warm pools under the corner streetlights.
            vec2 corner = abs(local) - (HALF - 0.9);
            col += vec3(1.0, 0.72, 0.42) * exp(-dot(corner, corner) / 24.0) * 0.32;
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  );
  useDispose(geometry, material);
  return <mesh geometry={geometry} material={material} />;
}

/** Shared water clock (module scope: frame updates must not mutate hook values). */
const tide = { value: 0 };

/** The harbour around the island: dark water with moonlight and city-glow reflections. */
export function Harbor({ animate }: { animate: boolean }) {
  const geometry = useMemo(() => new PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        fog: true,
        uniforms: { ...UniformsUtils.merge([UniformsLib.fog, { moonDir: { value: MOON_DIR }, horizon: { value: NIGHT.horizon }, glow: { value: NIGHT.glow } }]), time: tide },
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          #include <fog_pars_vertex>
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          uniform vec3 moonDir, horizon, glow;
          varying vec3 vWorld;
          #include <fog_pars_fragment>
          float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
          void main() {
            vec2 p = vWorld.xz * 0.06;
            float n = vn(p + time * 0.15) * 0.6 + vn(p * 2.3 - time * 0.2) * 0.4;
            vec3 nrm = normalize(vec3((n - 0.5) * 0.5, 1.0, (vn(p * 1.7 + 4.0 + time * 0.1) - 0.5) * 0.5));
            vec3 v = normalize(cameraPosition - vWorld);
            float fres = pow(1.0 - max(dot(v, nrm), 0.0), 4.0);
            vec3 col = mix(vec3(0.01, 0.02, 0.05), horizon * 0.6 + glow * 0.12, fres);
            col += vec3(0.8, 0.9, 1.0) * pow(max(dot(reflect(-moonDir, nrm), v), 0.0), 200.0) * 2.0;
            float shore = max(abs(vWorld.x) - ${ISLAND_X.toFixed(1)}, abs(vWorld.z) - ${ISLAND_Z.toFixed(1)});
            col += vec3(1.0, 0.6, 0.35) * step(0.92, vn(vec2(vWorld.x * 0.4, vWorld.z * 0.02 + time))) * exp(-max(shore, 0.0) / 60.0) * 0.4;
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  );
  useDispose(geometry, material);
  useFrame((_, dt) => {
    if (animate) tide.value += dt;
  });
  return <mesh geometry={geometry} material={material} position={[0, -1.4, 0]} />;
}

/** Seawall around the island, with a glowing railing line. */
export function Seawall() {
  const sides = useMemo(
    () => [
      { p: [0, ISLAND_Z] as const, s: [ISLAND_X * 2 + 2, 2] as const },
      { p: [0, -ISLAND_Z] as const, s: [ISLAND_X * 2 + 2, 2] as const },
      { p: [ISLAND_X, 0] as const, s: [2, ISLAND_Z * 2 + 2] as const },
      { p: [-ISLAND_X, 0] as const, s: [2, ISLAND_Z * 2 + 2] as const },
    ],
    [],
  );
  return (
    <group>
      {sides.map((side, i) => (
        <group key={i}>
          <mesh position={[side.p[0], -0.7, side.p[1]]}>
            <boxGeometry args={[side.s[0], 1.6, side.s[1]]} />
            <meshStandardMaterial color="#2a2d36" roughness={0.9} />
          </mesh>
          <mesh position={[side.p[0], 0.55, side.p[1]]}>
            <boxGeometry args={[side.s[0] === 2 ? 0.12 : side.s[0], 0.06, side.s[1] === 2 ? 0.12 : side.s[1]]} />
            <meshBasicMaterial color="#25e6ff" toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Every intersection corner, on the sidewalk. `pick` chooses which corners (0..3). */
function corners(pick: number[]) {
  const ox = AVENUE / 2 + 0.9;
  const oz = STREET / 2 + 0.9;
  const out: [number, number, number][] = [];
  for (const x of avenueLines) {
    for (const z of streetLines) {
      for (const k of pick) {
        const sx = k === 0 || k === 3 ? 1 : -1;
        const sz = k < 2 ? 1 : -1;
        const px = x + sx * ox;
        const pz = z + sz * oz;
        if (Math.abs(px) < ISLAND_X - 2 && Math.abs(pz) < ISLAND_Z - 2) out.push([px, pz, k]);
      }
    }
  }
  return out;
}

function useInstances(count: number, place: (o: Object3D, i: number) => void, deps: unknown[]) {
  const refs = useRef<(InstancedMesh | null)[]>([]);
  useLayoutEffect(() => {
    const o = new Object3D();
    for (let i = 0; i < count; i++) {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.scale.set(1, 1, 1);
      place(o, i);
      o.updateMatrix();
      for (const m of refs.current) m?.setMatrixAt(i, o.matrix);
    }
    for (const m of refs.current) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return (i: number) => (m: InstancedMesh | null) => void (refs.current[i] = m);
}

/** Streetlights on two corners of every intersection. */
export function StreetLights() {
  const spots = useMemo(() => corners([0, 2]), []);
  const assets = useMemo(
    () => ({
      pole: new CylinderGeometry(0.09, 0.14, 7.5, 6).translate(0, 3.75, 0),
      lamp: new SphereGeometry(0.32, 10, 8).translate(0, 7.6, 0),
      poleMat: new MeshStandardMaterial({ color: "#2f343d", roughness: 0.6, metalness: 0.4 }),
      lampMat: new MeshBasicMaterial({ color: "#ffd9a0", toneMapped: false }),
    }),
    [],
  );
  useDispose(...Object.values(assets));
  const ref = useInstances(spots.length, (o, i) => o.position.set(spots[i][0], 0, spots[i][1]), [spots]);
  return (
    <group>
      <instancedMesh ref={ref(0)} args={[assets.pole, assets.poleMat, spots.length]} />
      <instancedMesh ref={ref(1)} args={[assets.lamp, assets.lampMat, spots.length]} />
    </group>
  );
}

/** Shared signal clock. */
const signals = { value: 0 };

/**
 * Traffic lights on the other two corners: pole and arm (one draw) and a three-lamp head whose
 * colours cycle in the shader, avenues and streets out of phase (one draw).
 */
export function TrafficLights({ animate }: { animate: boolean }) {
  const spots = useMemo(() => corners([1, 3]), []);
  const assets = useMemo(() => {
    const pole = mergeGeometries([new CylinderGeometry(0.1, 0.12, 5.2, 6).translate(0, 2.6, 0), new BoxGeometry(0.1, 0.1, 3.2).translate(0, 5, -1.5)])!;
    const lamps = mergeGeometries([0, 1, 2].map((k) => new SphereGeometry(0.17, 8, 6).translate(0, 5.0 - k * 0.42, -3.05)))!;
    // Which lamp of the three each vertex belongs to (0 red, 1 amber, 2 green).
    const which = new Float32Array(lamps.attributes.position.count);
    const per = which.length / 3;
    for (let i = 0; i < which.length; i++) which[i] = Math.floor(i / per);
    lamps.setAttribute("aLamp", new BufferAttribute(which, 1));
    const head = new BoxGeometry(0.5, 1.4, 0.4).translate(0, 4.58, -3.05);
    const phase = new Float32Array(spots.map(([, , k]) => (k === 1 ? 0 : 0.5)));
    lamps.setAttribute("aPhase", new InstancedBufferAttribute(phase, 1));
    const lampMat = new ShaderMaterial({
      uniforms: { time: signals },
      vertexShader: `attribute float aLamp; attribute float aPhase; varying float vLamp; varying float vPhase;
        void main() { vLamp = aLamp; vPhase = aPhase; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float time; varying float vLamp; varying float vPhase;
        void main() {
          float t = fract(time / 16.0 + vPhase);
          float state = t < 0.45 ? 2.0 : t < 0.5 ? 1.0 : 0.0; // green, amber, red
          vec3 c = vLamp < 0.5 ? vec3(1.0, 0.1, 0.08) : vLamp < 1.5 ? vec3(1.0, 0.6, 0.05) : vec3(0.1, 1.0, 0.45);
          float on = abs(vLamp - state) < 0.5 ? 2.2 : 0.06;
          gl_FragColor = vec4(c * on, 1.0);
        }`,
    });
    return { pole, lamps, head, lampMat, poleMat: new MeshStandardMaterial({ color: "#2b2f37", roughness: 0.55, metalness: 0.5 }), headMat: new MeshStandardMaterial({ color: "#1a1c20", roughness: 0.6 }) };
  }, [spots]);
  useDispose(assets.pole, assets.lamps, assets.head, assets.lampMat, assets.poleMat, assets.headMat);
  useFrame((_, dt) => {
    if (animate) signals.value += dt;
  });
  // Arms reach over the road: rotate so the arm points away from the corner, across the avenue.
  const ref = useInstances(spots.length, (o, i) => {
    const [x, z, k] = spots[i];
    o.position.set(x, 0, z);
    o.rotation.y = k === 1 ? Math.PI / 2 : -Math.PI / 2;
  }, [spots]);
  return (
    <group>
      <instancedMesh ref={ref(0)} args={[assets.pole, assets.poleMat, spots.length]} />
      <instancedMesh ref={ref(1)} args={[assets.head, assets.headMat, spots.length]} />
      <instancedMesh ref={ref(2)} args={[assets.lamps, assets.lampMat, spots.length]} />
    </group>
  );
}

/** Subway entrances: railed stair openings flanked by green globe lamps. */
export function SubwayEntrances() {
  const spots = useMemo(() => {
    const rnd = mulberry32(1904);
    return corners([0]).filter(() => rnd() < 0.18);
  }, []);
  const assets = useMemo(
    () => ({
      rail: mergeGeometries([new BoxGeometry(1.8, 0.9, 0.06).translate(0, 0.45, -1.4), new BoxGeometry(0.06, 0.9, 2.8).translate(-0.9, 0.45, 0), new BoxGeometry(0.06, 0.9, 2.8).translate(0.9, 0.45, 0)])!,
      post: mergeGeometries([-0.95, 0.95].map((x) => new CylinderGeometry(0.05, 0.05, 1.8, 6).translate(x, 0.9, 1.35)))!,
      globe: mergeGeometries([-0.95, 0.95].map((x) => new SphereGeometry(0.2, 12, 8).translate(x, 1.95, 1.35)))!,
      hole: new BoxGeometry(1.7, 0.02, 2.7).translate(0, 0.01, 0),
      railMat: new MeshStandardMaterial({ color: "#2e5a3a", roughness: 0.5, metalness: 0.5 }),
      globeMat: new MeshBasicMaterial({ color: "#7dff9a", toneMapped: false }),
      holeMat: new MeshBasicMaterial({ color: "#050506" }),
    }),
    [],
  );
  useDispose(...(Object.values(assets) as (BufferGeometry | Material)[]));
  const ref = useInstances(spots.length, (o, i) => o.position.set(spots[i][0] - 2.4, 0, spots[i][1] - 2.4), [spots]);
  return (
    <group>
      <instancedMesh ref={ref(0)} args={[assets.rail, assets.railMat, spots.length]} />
      <instancedMesh ref={ref(1)} args={[assets.post, assets.railMat, spots.length]} />
      <instancedMesh ref={ref(2)} args={[assets.globe, assets.globeMat, spots.length]} />
      <instancedMesh ref={ref(3)} args={[assets.hole, assets.holeMat, spots.length]} />
    </group>
  );
}

/** Wooden rooftop water towers: legs, barrel and conical cap (three draws for all of them). */
export function WaterTowers() {
  const assets = useMemo(
    () => ({
      legs: mergeGeometries([[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].map(([x, z]) => new BoxGeometry(0.15, 2.4, 0.15).translate(x, 1.2, z)))!,
      barrel: new CylinderGeometry(1.35, 1.35, 3, 12).translate(0, 3.9, 0),
      cap: new ConeGeometry(1.5, 1.2, 12).translate(0, 6, 0),
      wood: new MeshStandardMaterial({ color: "#4a3426", roughness: 0.9 }),
      steel: new MeshStandardMaterial({ color: "#2b2b30", roughness: 0.7, metalness: 0.4 }),
    }),
    [],
  );
  useDispose(...Object.values(assets));
  const ref = useInstances(waterTowers.length, (o, i) => {
    const w = waterTowers[i];
    o.position.set(w.x, w.y, w.z);
    o.scale.setScalar(w.s);
  }, []);
  return (
    <group>
      <instancedMesh ref={ref(0)} args={[assets.legs, assets.steel, waterTowers.length]} />
      <instancedMesh ref={ref(1)} args={[assets.barrel, assets.wood, waterTowers.length]} />
      <instancedMesh ref={ref(2)} args={[assets.cap, assets.wood, waterTowers.length]} />
    </group>
  );
}

/** Trees across Central Park (skipping the central path). */
export function ParkTrees() {
  const spots = useMemo(() => {
    const rnd = mulberry32(42);
    const out: [number, number, number][] = [];
    for (let k = 0; k < 360; k++) {
      const x = PARK_RECT.x + 4 + rnd() * (PARK_RECT.z - PARK_RECT.x - 8);
      const z = PARK_RECT.y + 4 + rnd() * (PARK_RECT.w - PARK_RECT.y - 8);
      if (Math.abs(x) < 4) continue;
      // Leave room for the fountain at the park's heart.
      if (Math.hypot(x - 0, z - blockCenter(0, -5)[1]) < 16) continue;
      out.push([x, z, 0.8 + rnd() * 0.7]);
    }
    return out;
  }, []);
  const assets = useMemo(
    () => ({
      crown: new ConeGeometry(2, 5, 7).translate(0, 5, 0),
      trunk: new BoxGeometry(0.3, 2.8, 0.3).translate(0, 1.4, 0),
      leaf: new MeshStandardMaterial({ color: "#1f4d2c", roughness: 0.9 }),
      bark: new MeshStandardMaterial({ color: "#3b2c22", roughness: 1 }),
    }),
    [],
  );
  useDispose(...Object.values(assets));
  const ref = useInstances(spots.length, (o, i) => {
    o.position.set(spots[i][0], 0, spots[i][1]);
    o.scale.setScalar(spots[i][2]);
  }, [spots]);
  return (
    <group>
      <instancedMesh ref={ref(0)} args={[assets.crown, assets.leaf, spots.length]} />
      <instancedMesh ref={ref(1)} args={[assets.trunk, assets.bark, spots.length]} />
    </group>
  );
}
