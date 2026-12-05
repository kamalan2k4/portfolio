import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, DoubleSide, InstancedBufferAttribute, type InstancedMesh, Object3D, PlaneGeometry, ShaderMaterial, SphereGeometry, UniformsLib, UniformsUtils } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { buildings, type Face, type FaceId, faceWidth, mulberry32, onFace, squareFronts, TS_TOWER } from "./layout";
import { NEON } from "./palette";

/** Shared sign/beacon clock (module scope: frame updates must not mutate hook values). */
export const signClock = { value: 0 };

const canyon = new Set(squareFronts.map((f) => f.b));

/** Animated neon signs scattered over the skyline: one instanced draw. */
export function NeonSigns({ animate }: { animate: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const signs = useMemo(() => {
    const rnd = mulberry32(2026);
    const out: (Face & { color: number; seed: number })[] = [];
    for (const b of buildings) {
      if (b.bottom > 0 || b.top < 24 || rnd() > 0.34 || b.landmark || b.hidden || canyon.has(b) || b === TS_TOWER) continue;
      const face = Math.floor(rnd() * 4) as FaceId;
      const vertical = rnd() < 0.4;
      const w = Math.min(faceWidth(b, face) * 0.6, vertical ? 3.5 : 11);
      const h = vertical ? 9 + rnd() * 8 : 4 + rnd() * 3;
      const y = 7 + h / 2 + rnd() * Math.max(0, Math.min(b.top, 60) - h - 10);
      out.push({ ...onFace(b, face, y, w, h), color: Math.floor(rnd() * NEON.length), seed: rnd() * 100 });
    }
    return out;
  }, []);
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(1, 1);
    const data = new Float32Array(signs.length * 4);
    signs.forEach((s, i) => {
      const c = new Color(NEON[s.color]);
      data.set([c.r, c.g, c.b, s.seed], i * 4);
    });
    g.setAttribute("aSign", new InstancedBufferAttribute(data, 4));
    return g;
  }, [signs]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        fog: true,
        side: DoubleSide,
        uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), time: signClock },
        vertexShader: /* glsl */ `
          attribute vec4 aSign;
          varying vec2 vUv;
          varying vec4 vSign;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vSign = aSign;
            vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          varying vec2 vUv;
          varying vec4 vSign;
          #include <fog_pars_fragment>
          void main() {
            float s = vSign.w;
            float kind = mod(floor(s), 3.0);
            float t = time + s;
            float pattern;
            if (kind < 0.5) pattern = step(0.5, fract(vUv.x * 6.0 - t * 0.6 + vUv.y * 2.0));            // scrolling chevrons
            else if (kind < 1.5) pattern = smoothstep(0.35, 0.3, abs(fract(vUv.y * 3.0 + t * 0.3) - 0.5)); // bars
            else pattern = 0.5 + 0.5 * sin(length(vUv - 0.5) * 30.0 - t * 4.0);                         // ripples
            float frame = 1.0 - step(0.05, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
            float pulse = 0.75 + 0.25 * sin(t * 2.3);
            vec3 col = vSign.rgb * (0.35 + 0.9 * pattern) * pulse + vSign.rgb * frame * 1.4;
            gl_FragColor = vec4(col * 1.6, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  );
  useDispose(geometry, material);
  useFrame((_, dt) => {
    if (animate) signClock.value += dt;
  });
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    signs.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.set(0, s.rot, 0);
      o.scale.set(s.w, s.h, 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [signs]);
  return <instancedMesh ref={ref} args={[geometry, material, signs.length]} />;
}

/** Red aviation lights blinking on the tallest towers. */
export function AviationLights() {
  const ref = useRef<InstancedMesh>(null);
  const tops = useMemo(() => buildings.filter((b) => b.top > 85 && !b.hidden), []);
  const assets = useMemo(() => {
    const geometry = new SphereGeometry(0.45, 8, 6);
    geometry.setAttribute("aPhase", new InstancedBufferAttribute(new Float32Array(tops.map((_, i) => (i * 0.37) % 1)), 1));
    const material = new ShaderMaterial({
      uniforms: { time: signClock },
      vertexShader: `attribute float aPhase; varying float vPhase;
        void main() { vPhase = aPhase; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float time; varying float vPhase;
        void main() { float on = step(0.6, fract(time * 0.6 + vPhase)); gl_FragColor = vec4(vec3(1.0, 0.12, 0.1) * (0.25 + 2.5 * on), 1.0); }`,
    });
    return { geometry, material };
  }, [tops]);
  useDispose(assets.geometry, assets.material);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    tops.forEach((b, i) => {
      o.position.set((b.minX + b.maxX) / 2, b.top + 0.6, (b.minZ + b.maxZ) / 2);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [tops]);
  return <instancedMesh ref={ref} args={[assets.geometry, assets.material, tops.length]} />;
}
