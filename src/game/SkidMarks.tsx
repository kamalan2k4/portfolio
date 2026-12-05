import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { type InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, PlaneGeometry } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { skids } from "./vehicles";

const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** Rubber left on the asphalt by drifts and hard braking (one instanced draw, refreshed on change). */
export function SkidMarks() {
  const ref = useRef<InstancedMesh>(null);
  const seen = useRef(-1);
  const assets = useMemo(
    () => ({
      geometry: new PlaneGeometry(0.28, 0.95).rotateX(-Math.PI / 2),
      material: new MeshBasicMaterial({ color: "#050505", transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    }),
    [],
  );
  useDispose(assets.geometry, assets.material);
  const o = useMemo(() => new Object3D(), []);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh || seen.current === skids.version) return;
    seen.current = skids.version;
    skids.list.forEach((s, i) => {
      if (!s.on) {
        mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      o.position.set(s.x, 0.03, s.z);
      o.rotation.set(0, s.yaw, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[assets.geometry, assets.material, skids.list.length]} frustumCulled={false} renderOrder={1} />;
}
