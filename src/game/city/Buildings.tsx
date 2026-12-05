import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, InstancedBufferAttribute, type InstancedMesh, Object3D } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { facadeMaterial } from "./facade";
import { buildings } from "./layout";

/** Box towers that are drawn as boxes (sculpted landmark parts are drawn by Landmarks). */
const visible = buildings.filter((b) => !b.hidden);

/** Every box tower in one instanced draw, with the procedural facade shader. */
export function Buildings() {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    g.deleteAttribute("uv");
    const info = new Float32Array(visible.length * 4);
    visible.forEach((b, i) => info.set([b.tint, b.lit, b.seed % 997, b.bottom], i * 4));
    g.setAttribute("aInfo", new InstancedBufferAttribute(info, 4));
    return g;
  }, []);
  const material = useMemo(() => facadeMaterial(), []);
  useDispose(geometry, material);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    visible.forEach((b, i) => {
      o.position.set((b.minX + b.maxX) / 2, b.bottom, (b.minZ + b.maxZ) / 2);
      o.scale.set(b.maxX - b.minX, b.top - b.bottom, b.maxZ - b.minZ);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);

  return <instancedMesh ref={ref} args={[geometry, material, visible.length]} />;
}
