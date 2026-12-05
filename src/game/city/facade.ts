import { Color, ShaderMaterial, UniformsLib, UniformsUtils, Vector4 } from "three";
import { MASONRY_TINTS } from "./layout";
import { MOON_DIR } from "./palette";

// [0, MASONRY_TINTS): prewar brick and limestone; the rest: glass and steel.
const TINTS = ["#4a2a22", "#5a3428", "#6b5e50", "#7a6d5c", "#3f3a36", "#141a26", "#1b2130", "#232731", "#0f141c", "#2a2e38"].map((c) => new Color(c));

export type FacadeOptions = {
  tint: number;
  lit: number;
  seed: number;
  /** Height of the mesh's base (storefronts only glow at street level). */
  bottom?: number;
  /** Wrap windows around a vertical axis at (x, z) with radius r (curved or twisted towers). */
  cylinder?: [x: number, z: number, r: number];
};

/**
 * Procedural, anti-aliased windows (randomly lit, warm or cool), dark glass, glowing storefronts
 * and rooftops in world space. Without options it reads per-instance data (`aInfo`) for the
 * instanced city; with options it is a single-mesh material for sculpted landmarks.
 */
export function facadeMaterial(single?: FacadeOptions) {
  const cyl = single?.cylinder;
  return new ShaderMaterial({
    fog: true,
    defines: single ? { SINGLE: "" } : {},
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        tints: { value: TINTS },
        moonDir: { value: MOON_DIR },
        uInfo: { value: new Vector4(single?.tint ?? 0, single?.lit ?? 0, (single?.seed ?? 0) % 997, single?.bottom ?? 0) },
        uCyl: { value: new Vector4(cyl?.[0] ?? 0, cyl?.[1] ?? 0, cyl?.[2] ?? 1, cyl ? 1 : 0) },
      },
    ]),
    vertexShader: /* glsl */ `
      #ifdef SINGLE
        uniform vec4 uInfo;
        #define INFO uInfo
        #define MODEL modelMatrix
      #else
        attribute vec4 aInfo;
        #define INFO aInfo
        #define MODEL (modelMatrix * instanceMatrix)
      #endif
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec4 vInfo;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = MODEL * vec4(position, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(MODEL) * normal);
        vInfo = INFO;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tints[10];
      uniform vec3 moonDir;
      uniform vec4 uCyl;
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec4 vInfo;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 n = normalize(vN);
        vec3 base = tints[int(vInfo.x + 0.5)];
        float shade = 0.35 + 0.5 * max(dot(n, moonDir), 0.0) + 0.2 * n.y;
        vec3 col = base * shade;
        if (abs(n.y) < 0.5) {
          float u = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
          if (uCyl.w > 0.5) u = atan(vWorld.x - uCyl.x, vWorld.z - uCyl.y) * uCyl.z;
          // Prewar masonry: narrower, more widely spaced windows; glass towers: dense grids.
          bool masonry = vInfo.x < ${MASONRY_TINTS}.0 - 0.5;
          vec2 g = masonry ? vec2(u / 2.6, vWorld.y / 3.3) : vec2(u / 1.9, vWorld.y / 3.4);
          vec2 cell = floor(g);
          vec2 f = fract(g);
          vec2 w = fwidth(g);
          float wx = masonry ? 0.3 : 0.16;
          float mx = smoothstep(wx - w.x, wx + w.x, f.x) * (1.0 - smoothstep(1.0 - wx - w.x, 1.0 - wx + w.x, f.x));
          float my = smoothstep(0.26 - w.y, 0.26 + w.y, f.y) * (1.0 - smoothstep(0.88 - w.y, 0.88 + w.y, f.y));
          float win = mx * my;
          // Whole floors tend to be lit or dark together, with individual exceptions.
          float floorLit = hash(vec2(cell.y, vInfo.z));
          float r = mix(hash(cell + vInfo.z), floorLit, 0.55);
          float on = step(r, vInfo.y * 0.62);
          float tone = hash(cell * 1.7 + vInfo.z);
          vec3 lamp = tone < 0.62 ? vec3(1.0, 0.68, 0.38) : tone < 0.9 ? vec3(0.55, 0.78, 1.0) : vec3(0.9, 0.92, 1.0);
          lamp *= 0.55 + 1.3 * hash(cell + 9.0);
          vec3 glass = (masonry ? vec3(0.02, 0.022, 0.03) : mix(vec3(0.015, 0.025, 0.05), vec3(0.07, 0.09, 0.18), clamp(vWorld.y / 220.0, 0.0, 1.0))) + vec3(0.05, 0.04, 0.08) * pow(1.0 - abs(f.x - 0.5) * 2.0, 6.0);
          vec3 winCol = mix(glass, lamp, on);
          // Far away, average the pattern instead of shimmering.
          float far = smoothstep(0.22, 0.55, max(w.x, w.y));
          win = mix(win, 0.5, far);
          winCol = mix(winCol, mix(glass, vec3(1.0, 0.72, 0.45), vInfo.y * 0.35), far);
          // Floor slabs.
          col *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.06 + w.y, f.y)) * (1.0 - far);
          // Ground-floor storefronts glow (only on buildings that start at street level).
          float store = (1.0 - step(0.5, vInfo.w)) * (1.0 - smoothstep(3.6, 4.2, vWorld.y)) * step(0.7, vWorld.y);
          col = mix(col, winCol, win * (1.0 - store));
          col = mix(col, mix(vec3(1.0, 0.55, 0.3), vec3(0.3, 0.8, 1.0), step(0.5, hash(cell.xx + vInfo.z))) * (0.35 + 0.9 * hash(cell.xx * 3.1)), store * 0.7 * win);
        } else if (n.y > 0.5) {
          col = base * 0.45 + vec3(0.02);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
