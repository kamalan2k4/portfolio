import { useEffect, useMemo } from "react";
import { BoxGeometry, CylinderGeometry, MeshStandardMaterial } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { registerRoofUnits, ROOF_UNITS } from "./roofUnitData";

/** Rooftop air-con units: a galvanised box, a darker fan housing on top, a grille. */
export function RoofUnits() {
  const assets = useMemo(
    () => ({
      box: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      fan: new CylinderGeometry(0.42, 0.42, 0.14, 16).translate(0, 0.07, 0),
      grille: new BoxGeometry(1, 1, 1),
      steel: new MeshStandardMaterial({ color: "#7d838c", roughness: 0.55, metalness: 0.6 }),
      dark: new MeshStandardMaterial({ color: "#2a2d33", roughness: 0.6, metalness: 0.5 }),
    }),
    [],
  );
  useDispose(...Object.values(assets));
  useEffect(() => registerRoofUnits(), []);
  return (
    <group>
      {ROOF_UNITS.map((u, i) => (
        <group key={i} position={[u.x, u.y, u.z]} rotation={[0, u.yaw, 0]}>
          <mesh geometry={assets.box} material={assets.steel} scale={[u.w, u.h, u.d]} />
          <mesh geometry={assets.fan} material={assets.dark} position={[u.w * 0.22, u.h, 0]} />
          <mesh geometry={assets.grille} material={assets.dark} position={[0, u.h * 0.45, u.d / 2 + 0.005]} scale={[u.w * 0.8, u.h * 0.5, 0.01]} />
        </group>
      ))}
    </group>
  );
}
