import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { AdditiveBlending, DoubleSide, type Group, type Mesh } from "three";
import { surfaceBelow } from "./city/layout";
import { opening } from "./landing";
import { useShader } from "./useShader";

/** The arrival's effects: the dimensional tear in the sky and the landing shockwave. */

const portalUniforms = { uTime: { value: 0 }, uOpen: { value: 0 } };
const shockUniforms = { uLife: { value: 1 } };
const beamUniforms = { uOpen: { value: 0 } };
const crackUniforms = { uFade: { value: 0 }, uHeat: { value: 0 } };

const PORTAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// A swirling disc in the fall's palette (gold, cyan, violet, magenta) with a white-hot core and rim.
const PORTAL_FRAG = /* glsl */ `
uniform float uTime; uniform float uOpen; varying vec2 vUv;
vec3 pal(float t) {
  t = fract(t);
  vec3 a = vec3(1.0, 0.72, 0.25), b = vec3(0.13, 0.83, 0.93), c = vec3(0.55, 0.36, 0.96), d = vec3(0.93, 0.28, 0.6);
  return t < 0.25 ? mix(a, b, t * 4.0) : t < 0.5 ? mix(b, c, t * 4.0 - 1.0) : t < 0.75 ? mix(c, d, t * 4.0 - 2.0) : mix(d, a, t * 4.0 - 3.0);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float swirl = a / 6.2831 * 3.0 + 1.6 / (r + 0.15) - uTime * 0.6;
  vec3 col = pal(swirl * 0.5 + r * 0.3);
  float arms = 0.55 + 0.45 * sin(swirl * 6.2831);
  col *= 0.6 + arms * 0.9;
  col = mix(col, vec3(1.0), smoothstep(0.22, 0.0, r));
  float rim = smoothstep(0.86, 0.97, r) * smoothstep(1.0, 0.97, r);
  col += vec3(1.0, 0.9, 0.7) * rim * 2.0;
  float alpha = smoothstep(1.0, 0.9, r) * uOpen;
  gl_FragColor = vec4(col * 1.05, alpha);
}`;

const SHOCK_FRAG = /* glsl */ `
uniform float uLife; varying vec2 vUv;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  float ring = smoothstep(0.7, 0.95, r) * smoothstep(1.0, 0.95, r);
  float dust = smoothstep(1.0, 0.2, r) * 0.25;
  float a = (ring + dust) * (1.0 - uLife);
  gl_FragColor = vec4(mix(vec3(0.75, 0.9, 1.0), vec3(1.0, 0.8, 0.5), r) * 1.8, a);
}`;

const BEAM_FRAG = /* glsl */ `
uniform float uOpen; varying vec2 vUv;
void main() {
  float edge = sin(vUv.x * 3.14159);
  gl_FragColor = vec4(vec3(0.75, 0.6, 1.0), edge * edge * vUv.y * 0.22 * uOpen);
}`;

// Radial cracks and a scorched dent where he landed; glows hot for a moment, fades over seconds.
const CRACK_FRAG = /* glsl */ `
uniform float uFade; uniform float uHeat; varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) / 6.2831 * 14.0;
  float wob = (fract(sin(floor(r * 9.0) * 12.9 + floor(a) * 78.2) * 437.5) - 0.5) * 0.18;
  float line = abs(fract(a + wob) - 0.5);
  float reach = 0.45 + fract(sin(floor(a) * 91.7) * 311.3) * 0.5;
  float crack = smoothstep(0.05, 0.0, line * (0.25 + r * 1.6)) * smoothstep(reach, reach * 0.4, r);
  float dent = smoothstep(0.32, 0.0, r) * 0.75;
  float m = max(crack, dent);
  vec3 col = mix(vec3(0.03, 0.03, 0.04), vec3(1.0, 0.55, 0.2) * 2.0, uHeat * smoothstep(0.6, 0.0, r) * crack);
  gl_FragColor = vec4(col, m * uFade);
}`;

const PORTAL = { vertexShader: PORTAL_VERT, fragmentShader: PORTAL_FRAG, uniforms: portalUniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending };
const BEAM = { vertexShader: PORTAL_VERT, fragmentShader: BEAM_FRAG, uniforms: beamUniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending };
const SHOCK = { vertexShader: PORTAL_VERT, fragmentShader: SHOCK_FRAG, uniforms: shockUniforms, transparent: true, depthWrite: false, blending: AdditiveBlending };
const CRACK = { vertexShader: PORTAL_VERT, fragmentShader: CRACK_FRAG, uniforms: crackUniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 };

export function LandingFx() {
  const portalMat = useShader(PORTAL);
  const beamMat = useShader(BEAM);
  const shockMat = useShader(SHOCK);
  const crackMat = useShader(CRACK);
  const portal = useRef<Group>(null);
  const shock = useRef<Mesh>(null);
  const beam = useRef<Mesh>(null);
  const crack = useRef<Mesh>(null);

  useFrame((_, dt) => {
    portalUniforms.uTime.value += dt;
    const open = opening.portal;
    const eased = open * open * (3 - 2 * open);
    portalUniforms.uOpen.value = eased;
    beamUniforms.uOpen.value = eased;
    if (portal.current) {
      portal.current.visible = open > 0.001;
      portal.current.position.set(opening.x, opening.portalY, opening.z);
      portal.current.scale.setScalar(0.2 + eased * 0.8);
    }
    if (beam.current) {
      beam.current.visible = open > 0.001;
      beam.current.position.set(opening.x, opening.portalY / 2, opening.z);
    }
    if (crack.current) {
      const s = opening.since;
      crack.current.visible = s >= 0 && s < 14;
      crackUniforms.uFade.value = s < 0 ? 0 : Math.min(1, s * 12) * Math.min(1, (14 - s) / 4);
      crackUniforms.uHeat.value = s < 0 ? 0 : Math.max(0, 1 - s / 1.2);
      crack.current.position.set(opening.x, surfaceBelow(opening.x, opening.z, 2) + 0.04, opening.z);
    }
    if (shock.current) {
      const s = opening.since;
      const life = s < 0 ? 1 : Math.min(1, s / 1.3);
      shock.current.visible = life < 1;
      shockUniforms.uLife.value = life;
      const ease = 1 - (1 - life) ** 3;
      shock.current.scale.setScalar(1 + ease * 26);
      shock.current.position.set(opening.x, surfaceBelow(opening.x, opening.z, 2) + 0.06, opening.z);
    }
  });

  return (
    <>
      <group ref={portal} visible={false}>
        <mesh rotation-x={Math.PI / 2} frustumCulled={false} material={portalMat}>
          <circleGeometry args={[11, 64]} />
        </mesh>
      </group>
      <mesh ref={beam} visible={false} frustumCulled={false} material={beamMat}>
        <cylinderGeometry args={[9, 2, 112, 32, 1, true]} />
      </mesh>
      <mesh ref={crack} rotation-x={-Math.PI / 2} visible={false} renderOrder={1} material={crackMat}>
        <circleGeometry args={[3.4, 48]} />
      </mesh>
      <mesh ref={shock} rotation-x={-Math.PI / 2} visible={false} frustumCulled={false} material={shockMat}>
        <circleGeometry args={[1, 48]} />
      </mesh>
    </>
  );
}
