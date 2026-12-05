import { useMemo } from "react";
import { ShaderMaterial, type ShaderMaterialParameters } from "three";
import { useDispose } from "@/world/scene/useDispose";

/**
 * A ShaderMaterial that uses `params.uniforms` by reference, so writing to those uniform
 * objects (module-level clocks, per-frame values) reaches the GPU. Passing `uniforms` as a
 * JSX prop does not: React Three Fiber copies them into the material's own objects.
 * `params` must be a stable (module-level) object.
 */
export function useShader(params: ShaderMaterialParameters) {
  const material = useMemo(() => new ShaderMaterial(params), [params]);
  useDispose(material);
  return material;
}
