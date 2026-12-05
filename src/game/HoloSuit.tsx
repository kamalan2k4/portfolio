import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, DoubleSide, type Group, type Mesh, MeshBasicMaterial, type Object3D } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { type HeroDef, HEROES } from "./heroes";
import { useHeroModel } from "./rig/model";
import { spiderTargets } from "./rig/spiderPoses";
import { rt, useGame } from "./state";
import { suitSwap } from "./suits";

/**
 * The suit selector's projection: the highlighted suit stands beside the hero as a rotating
 * hologram on a projector pad. Also the quick-change scan that sweeps up the hero.
 */

const holoTime = { value: 0 };
const CYAN = new Color("#67e8f9");

/** Hologram look: additive, tinted, with moving scanlines and a bright sweep (works on skinned meshes). */
function holoMaterial(accent: string) {
  const m = new MeshBasicMaterial({ color: new Color(accent).lerp(CYAN, 0.55), transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHoloTime = holoTime;
    shader.vertexShader = `varying float vHoloY;\n${shader.vertexShader}`.replace("#include <project_vertex>", "#include <project_vertex>\n  vHoloY = (modelMatrix * vec4(transformed, 1.0)).y;");
    shader.fragmentShader = `uniform float uHoloTime;\nvarying float vHoloY;\n${shader.fragmentShader}`.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
  float scan = 0.45 + 0.55 * step(0.45, fract(vHoloY * 30.0 - uHoloTime * 2.0));
  float sweep = smoothstep(0.06, 0.0, abs(fract(vHoloY * 0.45 - uHoloTime * 0.35) - 0.5));
  float flicker = 0.92 + 0.08 * sin(uHoloTime * 37.0);
  gl_FragColor.rgb = gl_FragColor.rgb * scan * flicker + vec3(0.7, 1.0, 1.0) * sweep * 0.7;`,
    );
  };
  return m;
}

function Hologram({ hero }: { hero: HeroDef }) {
  const model = useHeroModel(hero);
  const root = useRef<Group>(null);
  const material = useMemo(() => holoMaterial(hero.accent), [hero.accent]);
  useDispose(material);
  useEffect(() => {
    if (!model) return;
    model.scene.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) mesh.material = material;
    });
  }, [model, material]);

  useFrame(({ clock }) => {
    if (!model || !root.current) return;
    const t = clock.elapsedTime;
    // Beside the hero, on his right, turning slowly on the pad.
    root.current.position.set(rt.pos.x + Math.cos(rt.yaw) * 2.1, rt.pos.y + 0.12 + Math.sin(t * 1.6) * 0.03, rt.pos.z - Math.sin(rt.yaw) * 2.1);
    root.current.rotation.y = rt.yaw + Math.PI + Math.sin(t * 0.5) * 0.9;
    model.rig.apply(spiderTargets({ weights: {} }, t), { turn: 0, nod: 0, tilt: 0 });
  });
  if (!model) return null;
  const { fit, pelvis } = model;
  return (
    <group ref={root}>
      <group position-y={model.feet * fit}>
        <group scale={fit} position={[-pelvis.x * fit, -pelvis.y * fit, -pelvis.z * fit]}>
          <primitive object={model.scene} dispose={null} />
        </group>
      </group>
    </group>
  );
}

/** Projector pad and light cone under the hologram. */
function Projector() {
  const pad = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!pad.current) return;
    pad.current.position.set(rt.pos.x + Math.cos(rt.yaw) * 2.1, rt.pos.y + 0.03, rt.pos.z - Math.sin(rt.yaw) * 2.1);
    pad.current.rotation.y = clock.elapsedTime * 0.6;
  });
  return (
    <group ref={pad}>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.55, 0.62, 48]} />
        <meshBasicMaterial color="#67e8f9" transparent opacity={0.9} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.2, 0.5, 6, 1]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.25} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position-y={1}>
        <cylinderGeometry args={[0.45, 0.6, 2, 32, 1, true]} />
        <meshBasicMaterial color="#67e8f9" transparent opacity={0.07} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
      </mesh>
    </group>
  );
}

/** The quick-change: a bright ring sweeps up the body, the suit resolves halfway. */
function SwapScan() {
  const ring = useRef<Mesh>(null);
  const column = useRef<Mesh>(null);
  useFrame(() => {
    const on = suitSwap.active;
    const t = suitSwap.t;
    const accent = HEROES[suitSwap.to].accent;
    for (const m of [ring.current, column.current]) {
      if (!m) continue;
      m.visible = on;
      m.position.set(rt.pos.x, rt.pos.y, rt.pos.z);
      (m.material as MeshBasicMaterial).color.set(accent).lerp(CYAN, 0.4);
    }
    if (!on || !ring.current || !column.current) return;
    ring.current.position.y = rt.pos.y + 0.05 + t * 2.05;
    ring.current.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.25);
    column.current.position.y = rt.pos.y + 1;
    (column.current.material as MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.14;
  });
  return (
    <>
      <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.5, 0.62, 48]} />
        <meshBasicMaterial transparent opacity={0.95} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
      </mesh>
      <mesh ref={column} visible={false}>
        <cylinderGeometry args={[0.55, 0.55, 2.1, 32, 1, true]} />
        <meshBasicMaterial transparent opacity={0} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
      </mesh>
    </>
  );
}

export function HoloSuit() {
  const ui = useGame((s) => s.suitUi);
  const focus = useGame((s) => s.suitFocus);
  useFrame((_, dt) => {
    holoTime.value += dt;
  });
  return (
    <>
      {ui === "selector" && (
        <>
          <Hologram key={focus} hero={HEROES[focus]} />
          <Projector />
        </>
      )}
      <SwapScan />
    </>
  );
}
