import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  type Mesh,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from "three";
import { useDispose } from "@/world/scene/useDispose";
import { facadeMaterial } from "./facade";
import { blockCenter, LANDMARKS, registerCylinders } from "./layout";
import { signClock } from "./Signage";
import { DECK, DOOR, nearDoor, RAMP, starkDoor } from "./starkDoor";
import { PAD } from "../suitup/dock";
import { rt } from "../state";

const center = (id: keyof typeof LANDMARKS) => blockCenter(...LANDMARKS[id].block);

/** Glowing text on a transparent canvas (signs). */
function signTexture(text: string, { w = 1024, h = 256, color = "#ffffff", glow = "#9fd8ff", font = "900 190px system-ui, sans-serif" } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = font;
  g.shadowColor = glow;
  g.shadowBlur = 28;
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + 8, w - 40);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function helipadTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a3d42";
  g.beginPath();
  g.arc(256, 256, 256, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#e8b931";
  g.lineWidth = 26;
  g.beginPath();
  g.arc(256, 256, 170, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#f2f2f2";
  g.font = "900 230px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("S", 256, 266);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Shared materials for landmark details. */
function useKit() {
  const kit = useMemo(
    () => ({
      concrete: new MeshStandardMaterial({ color: "#b9b3a8", roughness: 0.85 }),
      steel: new MeshStandardMaterial({ color: "#a9b1bb", metalness: 0.85, roughness: 0.3 }),
      dark: new MeshStandardMaterial({ color: "#26292f", roughness: 0.6, metalness: 0.4 }),
      bronze: new MeshStandardMaterial({ color: "#5d7a63", metalness: 0.6, roughness: 0.45 }),
      rim: new MeshBasicMaterial({ color: new Color(2.4, 2.7, 3), toneMapped: false }),
      warm: new MeshBasicMaterial({ color: new Color(2.2, 1.5, 0.8), toneMapped: false }),
      red: new MeshBasicMaterial({ color: new Color(3, 0.25, 0.2), toneMapped: false }),
      white: new MeshBasicMaterial({ color: new Color(3, 3, 3), toneMapped: false }),
    }),
    [],
  );
  useDispose(...Object.values(kit));
  return kit;
}
type Kit = ReturnType<typeof useKit>;

// ---------------------------------------------------------------- Stark Tower
function StarkTower({ kit }: { kit: Kit }) {
  const [cx, cz] = center("stark");
  const assets = useMemo(() => {
    const sign = signTexture("STARK");
    const pad = helipadTexture();
    return {
      sign,
      pad,
      signMat: new MeshBasicMaterial({ map: sign, transparent: true, toneMapped: false, color: new Color(1.8, 1.8, 1.8), depthWrite: false }),
      padMat: new MeshStandardMaterial({ map: pad, roughness: 0.8 }),
      crown: facadeMaterial({ tint: 7, lit: 0.95, seed: 31337, bottom: 154 }),
      spine: facadeMaterial({ tint: 6, lit: 0.9, seed: 4711, bottom: 20 }),
    };
  }, []);
  useDispose(assets.sign, assets.pad, assets.signMat, assets.padMat, assets.crown, assets.spine);
  const shaftFront = cz - 2 + 10; // south face of the shaft
  return (
    <group>
      {/* Cantilevered deck with a light rim. */}
      <group position={[cx, 152, cz]} scale={[1, 1, 14 / 17]}>
        <mesh material={kit.concrete}>
          <cylinderGeometry args={[17, 15.5, 4, 48]} />
        </mesh>
        <mesh position-y={-1.4} material={kit.rim}>
          <cylinderGeometry args={[16.1, 16.1, 0.35, 48, 1, true]} />
        </mesh>
      </group>
      {/* Helipad on the deck's edge. */}
      <group position={[cx + 13, 154.6, cz + 6]}>
        <mesh material={kit.dark}>
          <cylinderGeometry args={[7, 6.6, 1.2, 40]} />
        </mesh>
        <mesh position-y={0.62} rotation-x={-Math.PI / 2} material={assets.padMat}>
          <circleGeometry args={[6.8, 40]} />
        </mesh>
        <mesh position-y={1.2} rotation-x={Math.PI / 2} material={kit.steel}>
          <torusGeometry args={[7, 0.07, 6, 48]} />
        </mesh>
        <mesh position-y={0.66} rotation-x={Math.PI / 2} material={kit.white}>
          <torusGeometry args={[6.85, 0.06, 4, 48]} />
        </mesh>
      </group>
      {/* Leaning glass crown and its concrete fin. */}
      {/* Centre of a 40 m box leaning 0.28 rad north from its base at the deck (y 154). */}
      <mesh position={[cx, 154 + 20 * Math.cos(0.28), cz - 2 - 20 * Math.sin(0.28)]} rotation-x={-0.28} material={assets.crown}>
        <boxGeometry args={[18, 40, 12]} />
      </mesh>
      <mesh position={[cx - 9.5, 174, cz - 5]} material={kit.dark}>
        <boxGeometry args={[4, 44, 16]} />
      </mesh>
      {/* Diagonal glass spine up the south face. */}
      <mesh position={[cx + 2, 82, shaftFront + 0.8]} rotation-z={0.17} material={assets.spine}>
        <boxGeometry args={[6, 118, 1.6]} />
      </mesh>
      <StarkBayDoor kit={kit} />
      {/* STARK under the deck, facing the street and Times Square. */}
      <mesh position={[cx, 145, shaftFront + 0.25]} material={assets.signMat}>
        <planeGeometry args={[24, 6]} />
      </mesh>
      <mesh position={[cx - 13.25, 145, cz - 2]} rotation-y={-Math.PI / 2} material={assets.signMat}>
        <planeGeometry args={[18, 4.5]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Stark armour bay door
/** The ramp from the helipad down to the bay, and the bay's sliding door (east wall), which opens for whoever comes near. */
function StarkBayDoor({ kit }: { kit: Kit }) {
  const door = useRef<Mesh>(null);
  const mats = useMemo(
    () => ({
      door: new MeshStandardMaterial({ color: "#b8e2ff", metalness: 0.5, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false, side: DoubleSide }),
    }),
    [],
  );
  useDispose(mats.door);
  useFrame((_, rawDt) => {
    const want = starkDoor.hold ?? (nearDoor(rt.pos.x, rt.pos.y, rt.pos.z) ? 1 : 0);
    starkDoor.open += (want - starkDoor.open) * Math.min(1, Math.min(rawDt, 0.05) * 5);
    if (door.current) door.current.position.z = DOOR.z + starkDoor.open * (DOOR.w + 0.05);
  });
  const len = Math.hypot(RAMP.x1 - RAMP.x0, PAD.y - DECK);
  const slope = Math.atan2(PAD.y - DECK, RAMP.x1 - RAMP.x0);
  const mid = (RAMP.x0 + RAMP.x1) / 2;
  return (
    <group>
      {/* Ramp: a sloped slab with lit edges, and a landing at the door. */}
      <mesh position={[mid, (DECK + PAD.y) / 2 - 0.1, RAMP.z]} rotation-z={slope} material={kit.dark}>
        <boxGeometry args={[len, 0.2, RAMP.w]} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[mid, (DECK + PAD.y) / 2 + 0.02, RAMP.z + (sd * RAMP.w) / 2]} rotation-z={slope} material={kit.rim}>
          <boxGeometry args={[len, 0.04, 0.05]} />
        </mesh>
      ))}
      <mesh position={[(DOOR.x + RAMP.x0) / 2, DECK + 0.02, RAMP.z]} material={kit.dark}>
        <boxGeometry args={[RAMP.x0 - DOOR.x, 0.04, RAMP.w]} />
      </mesh>
      {/* The sliding door, just outside the bay's east glass; a header over the opening. */}
      <mesh ref={door} position={[DOOR.x + 0.06, DECK + DOOR.h / 2, DOOR.z]} material={mats.door}>
        <boxGeometry args={[0.04, DOOR.h, DOOR.w]} />
      </mesh>
      <mesh position={[DOOR.x + 0.04, DECK + DOOR.h + 0.06, DOOR.z]} material={kit.steel}>
        <boxGeometry args={[0.1, 0.12, DOOR.w + 0.2]} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={`p${sd}`} position={[DOOR.x + 0.04, DECK + DOOR.h / 2, DOOR.z + (sd * DOOR.w) / 2]} material={kit.steel}>
          <boxGeometry args={[0.1, DOOR.h, 0.08]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- Empire State mast
function EmpireMast({ kit }: { kit: Kit }) {
  const [cx, cz] = center("empire");
  const mast = useMemo(
    () =>
      new ShaderMaterial({
        toneMapped: false,
        uniforms: { time: signClock },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          varying vec2 vUv;
          void main() {
            // Art-deco floodlit piers, white at the base fading to a slowly cycling crown colour.
            vec3 top = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + time * 0.03));
            vec3 col = mix(vec3(1.0, 0.86, 0.62), top, smoothstep(0.1, 0.9, vUv.y));
            float pier = 0.45 + 0.75 * step(0.45, fract(vUv.x * 16.0));
            gl_FragColor = vec4(col * pier * 1.7, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useDispose(mast);
  const z = cz - 3;
  return (
    <group position={[cx, 0, z]}>
      <mesh position-y={213} material={mast}>
        <cylinderGeometry args={[2.2, 4.2, 26, 8, 1, true]} />
      </mesh>
      <mesh position-y={244} material={kit.steel}>
        <cylinderGeometry args={[0.25, 0.6, 36, 6]} />
      </mesh>
      <mesh position-y={262.4} material={kit.red}>
        <sphereGeometry args={[0.55, 8, 6]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Chrysler crown
function ChryslerCrown({ kit }: { kit: Kit }) {
  const [cx, cz] = center("chrysler");
  const crown = useMemo(
    () =>
      new ShaderMaterial({
        fog: true,
        uniforms: UniformsUtils.merge([UniformsLib.fog]),
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vN;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vN = normal;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vN;
          #include <fog_pars_fragment>
          void main() {
            vec3 steel = vec3(0.5, 0.53, 0.58) * (0.6 + 0.4 * vUv.y);
            vec3 col = steel;
            if (abs(vN.y) < 0.5) {
              // Sunburst: triangular windows, three per face, lit warm white.
              float f = fract(vUv.x * 12.0);
              float tri = step(abs(f - 0.5) * 2.0, (0.92 - vUv.y) * 1.1) * step(0.12, vUv.y);
              float rib = smoothstep(0.08, 0.0, abs(abs(f - 0.5) * 2.0 - (0.92 - vUv.y) * 1.1 - 0.12));
              col = mix(steel, vec3(2.4, 2.1, 1.6), tri) + rib * vec3(0.5, 0.52, 0.6);
            }
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  );
  useDispose(crown);
  const rings = [8.5, 7.3, 6.1, 4.9, 3.7, 2.5];
  const z = cz - 2;
  return (
    <group position={[cx, 168, z]}>
      {rings.map((r, k) => (
        <mesh key={k} position-y={k * 5.2 + 2.8} rotation-y={Math.PI / 4} material={crown}>
          <cylinderGeometry args={[r - 0.8, r, 5.6, 4, 1]} />
        </mesh>
      ))}
      <mesh position-y={6 * 5.2 + 14} material={kit.steel}>
        <coneGeometry args={[1.3, 28, 8]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Flatiron
function Flatiron({ kit }: { kit: Kit }) {
  const [cx, cz] = center("flatiron");
  const assets = useMemo(() => {
    // Plan view (x, -z): broad base to the south, a narrow prow to the north.
    const s = new Shape();
    s.moveTo(-22, -12);
    s.lineTo(22, -12);
    s.lineTo(2, 15);
    s.lineTo(-2, 15);
    s.closePath();
    const body = new ExtrudeGeometry(s, { depth: 70, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const cornice = new ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false }).rotateX(-Math.PI / 2);
    return { body, cornice, material: facadeMaterial({ tint: 3, lit: 0.55, seed: 1902 }) };
  }, []);
  useDispose(assets.body, assets.cornice, assets.material);
  return (
    <group position={[cx, 0, cz]}>
      <mesh geometry={assets.body} material={assets.material} />
      <mesh geometry={assets.cornice} position-y={70} scale={[1.04, 1, 1.04]} material={kit.concrete} />
    </group>
  );
}

// ---------------------------------------------------------------- One World Trade Center
function twistedShaft(base: number, top: number, height: number) {
  // Square base, square top rotated 45°: eight triangles (the tower's tapering facets).
  const b = [
    [base, base],
    [-base, base],
    [-base, -base],
    [base, -base],
  ];
  const t = b.map((p, k) => {
    const q = b[(k + 1) % 4];
    const m = new Vector3(p[0] + q[0], 0, p[1] + q[1]).normalize().multiplyScalar(top);
    return [m.x, m.z];
  });
  const tris: number[][][] = [];
  for (let k = 0; k < 4; k++) {
    const k1 = (k + 1) % 4;
    tris.push([[...b[k], 0], [...b[k1], 0], [...t[k], height]]);
    tris.push([[...b[k1], 0], [...t[k1], height], [...t[k], height]]);
  }
  const pos: number[] = [];
  for (const tri of tris) {
    const v = tri.map(([x, z, y]) => new Vector3(x, y, z));
    const n = new Vector3().subVectors(v[1], v[0]).cross(new Vector3().subVectors(v[2], v[0]));
    const c = v[0].clone().add(v[1]).add(v[2]).setY(0);
    if (n.dot(c) < 0) v.reverse(); // wind outward
    for (const p of v) pos.push(p.x, p.y, p.z);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function OneWTC({ kit }: { kit: Kit }) {
  const [cx, cz] = center("wtc");
  const z = cz - 2;
  const assets = useMemo(
    () => ({
      shaft: twistedShaft(14, 10, 210),
      material: facadeMaterial({ tint: 6, lit: 0.5, seed: 1776, bottom: 20, cylinder: [cx, z, 12] }),
    }),
    [cx, z],
  );
  useDispose(assets.shaft, assets.material);
  return (
    <group position={[cx, 0, z]}>
      <mesh position-y={20} geometry={assets.shaft} material={assets.material} />
      <mesh position-y={233} material={kit.dark}>
        <cylinderGeometry args={[10, 10, 6, 4]} />
      </mesh>
      <mesh position-y={268} material={kit.steel}>
        <cylinderGeometry args={[0.35, 0.9, 64, 8]} />
      </mesh>
      <mesh position-y={300.5} material={kit.white}>
        <sphereGeometry args={[0.7, 10, 8]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Brooklyn studio (Freelance)
function Studio({ kit }: { kit: Kit }) {
  const [cx, cz] = center("studio");
  const assets = useMemo(() => {
    // Sawtooth roof profile across the depth, extruded along the building's length.
    const s = new Shape();
    s.moveTo(-8, 0);
    for (let k = 0; k < 4; k++) {
      s.lineTo(-8 + 4 * k, 3);
      s.lineTo(-8 + 4 * (k + 1), 0);
    }
    s.closePath();
    const roof = new ExtrudeGeometry(s, { depth: 38, bevelEnabled: false }).rotateY(-Math.PI / 2);
    const sign = signTexture("FREELANCE STUDIO", { color: "#ffe1f7", glow: "#ff3df2", font: "900 130px system-ui, sans-serif" });
    return { roof, sign, signMat: new MeshBasicMaterial({ map: sign, transparent: true, toneMapped: false, color: new Color(1.6, 1.6, 1.6), depthWrite: false, side: DoubleSide }) };
  }, []);
  useDispose(assets.roof, assets.sign, assets.signMat);
  const z = cz - 4;
  return (
    <group>
      <mesh geometry={assets.roof} position={[cx + 19, 14, z]} material={kit.dark} />
      {/* North-light glazing in each tooth. */}
      {[0, 1, 2, 3].map((k) => (
        <mesh key={k} position={[cx, 15.5, z - 8 + 4 * k - 0.06]} rotation-y={Math.PI} material={kit.warm}>
          <planeGeometry args={[37, 2.6]} />
        </mesh>
      ))}
      {/* Rooftop sign on a steel frame, facing the street. */}
      <mesh position={[cx, 19.5, z + 6.5]} material={assets.signMat}>
        <planeGeometry args={[26, 6.5]} />
      </mesh>
      {[-11, 11].map((x) => (
        <mesh key={x} position={[cx + x, 16.2, z + 6.4]} material={kit.steel}>
          <boxGeometry args={[0.25, 4.4, 0.25]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- Central Park fountain (Blog)
const FOUNTAIN = { r: 9.3, rim: 0.9 };

function ParkFountain({ kit }: { kit: Kit }) {
  const [x, z] = blockCenter(0, -5);
  useEffect(
    () =>
      registerCylinders([
        { x, z, r: FOUNTAIN.r, top: FOUNTAIN.rim },
        { x, z, r: 2.4, top: 5.2 },
      ]),
    [x, z],
  );
  const water = useMemo(
    () => ({
      pool: new ShaderMaterial({
        fog: true,
        uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), time: signClock },
        vertexShader: `varying vec2 vUv;
          #include <fog_pars_vertex>
          void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          varying vec2 vUv;
          #include <fog_pars_fragment>
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            float ring = 0.5 + 0.5 * sin(d * 40.0 - time * 3.0);
            vec3 col = mix(vec3(0.02, 0.06, 0.12), vec3(0.1, 0.35, 0.55), ring * (1.0 - d) * 0.6);
            col += vec3(0.6, 0.8, 1.0) * smoothstep(0.92, 1.0, d) * 0.5; // underwater rim lights
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
      sheet: new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: { time: signClock },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          varying vec2 vUv;
          void main() {
            float s = 0.5 + 0.5 * sin(vUv.x * 90.0 + sin(vUv.x * 13.0) * 3.0);
            float fall = fract(vUv.y * 3.0 + time * 1.6);
            float a = (0.25 + 0.45 * s * fall) * smoothstep(0.0, 0.15, vUv.y);
            gl_FragColor = vec4(vec3(0.75, 0.9, 1.0) * 1.3, a);
          }`,
      }),
    }),
    [],
  );
  useDispose(water.pool, water.sheet);
  return (
    <group position={[x, 0, z]}>
      <mesh position-y={FOUNTAIN.rim / 2} material={kit.concrete}>
        <cylinderGeometry args={[FOUNTAIN.r, FOUNTAIN.r + 0.3, FOUNTAIN.rim, 48]} />
      </mesh>
      <mesh position-y={FOUNTAIN.rim + 0.01} rotation-x={-Math.PI / 2} material={water.pool}>
        <circleGeometry args={[FOUNTAIN.r - 0.7, 48]} />
      </mesh>
      <mesh position-y={2.1} material={kit.concrete}>
        <cylinderGeometry args={[1.8, 2.4, 2.4, 24]} />
      </mesh>
      <mesh position-y={3.55} material={kit.concrete}>
        <cylinderGeometry args={[3.4, 1.2, 0.6, 32]} />
      </mesh>
      {/* Water spilling from the upper bowl into the pool. */}
      <mesh position-y={2.15} material={water.sheet}>
        <cylinderGeometry args={[3.35, 3.9, 2.6, 40, 1, true]} />
      </mesh>
      <mesh position-y={4.6} material={kit.concrete}>
        <cylinderGeometry args={[0.6, 0.95, 1.6, 16]} />
      </mesh>
      {/* Bronze angel. */}
      <group position-y={5.4}>
        <mesh position-y={1.1} material={kit.bronze}>
          <coneGeometry args={[0.7, 2.2, 12]} />
        </mesh>
        <mesh position-y={2.45} material={kit.bronze}>
          <sphereGeometry args={[0.32, 12, 10]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.75, 1.9, -0.15]} rotation={[0.2, 0, s * -0.6]} material={kit.bronze}>
            <boxGeometry args={[1.3, 0.12, 0.7]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** The sculpted New York landmarks (their collision boxes live in layout.ts). */
/** Water and lights run on the shared sign clock (NeonSigns advances it; paused for reduced motion). */
export function Landmarks() {
  const kit = useKit();
  return (
    <group>
      <StarkTower kit={kit} />
      <EmpireMast kit={kit} />
      <ChryslerCrown kit={kit} />
      <Flatiron kit={kit} />
      <OneWTC kit={kit} />
      <Studio kit={kit} />
      <ParkFountain kit={kit} />
    </group>
  );
}
