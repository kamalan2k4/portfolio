import { type Material, type Mesh, type Object3D, Vector3 } from "three";

/**
 * Masks for the suit cinematics, patched into cloned materials (originals restored after):
 *  - "suit":  the nanotech suit, shown only inside the radius from the chest emblem;
 *  - "skin":  Kamalan's clothes, hidden inside that radius (the suit replaces them);
 *  - "clip":  Kamalan's body, hidden below a rising line as each armour group locks on
 *             (the armour is a different shape than his body; this keeps him inside it).
 */
export const mask = {
  uNanoC: { value: new Vector3() },
  uNanoR: { value: 0 },
  uNanoT: { value: 0 },
  /** World height of the feet and the clip line above them. */
  uClipBase: { value: 0 },
  uClipH: { value: 0 },
  /** Strength of the warm glow along the clip line (the suit-up's lock-on; soft when docking). */
  uClipGlow: { value: 1 },
};

export type MaskMode = "suit" | "skin" | "clip";

const DISCARD: Record<MaskMode, string> = {
  suit: `
  vec3 nanoCell = floor(vMaskPos * 55.0);
  float nanoN = fract(sin(dot(nanoCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float nanoEdge = uNanoR - distance(vMaskPos, uNanoC) - nanoN * 0.06;
  if (nanoEdge < 0.0) discard;`,
  skin: `
  vec3 nanoCell = floor(vMaskPos * 55.0);
  float nanoN = fract(sin(dot(nanoCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float nanoEdge = uNanoR - distance(vMaskPos, uNanoC) - nanoN * 0.06;
  if (nanoEdge > 0.012) discard;`,
  clip: `
  float clipEdge = (vMaskPos.y - uClipBase) - uClipH;
  if (clipEdge < 0.0) discard;`,
};

const GLOW: Record<MaskMode, string> = {
  suit: `
  float nanoRim = smoothstep(0.1, 0.0, nanoEdge);
  float nanoHex = step(0.82, fract(vMaskPos.y * 60.0 + nanoN)) + step(0.82, fract((vMaskPos.x + vMaskPos.z) * 60.0));
  gl_FragColor.rgb += vec3(0.35, 0.7, 1.0) * nanoRim * (1.6 + nanoHex * 1.4) * (0.8 + 0.2 * sin(uNanoT * 40.0 + nanoN * 6.0));`,
  skin: `
  float nanoRim = smoothstep(-0.07, 0.012, nanoEdge);
  gl_FragColor.rgb += vec3(0.35, 0.7, 1.0) * nanoRim * 1.8;`,
  clip: `
  gl_FragColor.rgb += vec3(1.0, 0.75, 0.3) * smoothstep(0.05, 0.0, clipEdge) * step(0.001, uClipH) * 2.0 * uClipGlow;`,
};

function patch(m: Material, mode: MaskMode): Material {
  const c = m.clone();
  c.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mask);
    shader.vertexShader = `varying vec3 vMaskPos;\n${shader.vertexShader}`.replace("#include <project_vertex>", "#include <project_vertex>\n  vMaskPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = `uniform vec3 uNanoC;\nuniform float uNanoR;\nuniform float uNanoT;\nuniform float uClipBase;\nuniform float uClipH;\nuniform float uClipGlow;\nvarying vec3 vMaskPos;\n${shader.fragmentShader}`
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>${DISCARD[mode]}`)
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>${GLOW[mode]}`);
  };
  c.customProgramCacheKey = () => `mask-${mode}`;
  return c;
}

/** Swaps every mesh's material under `scene` for a masked clone; returns a restore function. */
export function maskScene(scene: Object3D, mode: MaskMode) {
  const saved: [Mesh, Material | Material[]][] = [];
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    saved.push([mesh, mesh.material]);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => patch(m, mode)) : patch(mesh.material, mode);
  });
  return () => {
    for (const [mesh, m] of saved) {
      const now = mesh.material;
      for (const x of Array.isArray(now) ? now : [now]) x.dispose();
      mesh.material = m;
    }
  };
}

/** Keeps one scene masked at a time; re-targets when the live avatar changes. */
export class MaskSlot {
  private scene: Object3D | null = null;
  private restore: (() => void) | null = null;
  set(scene: Object3D | null, mode: MaskMode) {
    if (scene === this.scene) return;
    this.clear();
    if (scene) {
      this.scene = scene;
      this.restore = maskScene(scene, mode);
    }
  }
  clear() {
    this.restore?.();
    this.restore = null;
    this.scene = null;
  }
}
