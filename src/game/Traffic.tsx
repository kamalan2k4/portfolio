import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, type BufferGeometry, Color, CylinderGeometry, type InstancedMesh, MeshBasicMaterial, Matrix4, MeshStandardMaterial, Object3D, SphereGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useDispose } from "@/world/scene/useDispose";
import { rt } from "./state";
import { cars, isBike } from "./vehicles";

// Index 11 is the New York yellow cab (vehicles.TAXI).
const PAINT = ["#c7ccd6", "#1e2230", "#b3261e", "#6b6f78", "#2f6fdb", "#f2f2f2", "#3c3f46", "#0f8f7a", "#ff3b3b", "#ffb020", "#3b6bff", "#f3b81c"].map((c) => new Color(c));

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = new BoxGeometry(w, h, d).translate(x, y, z);
  g.deleteAttribute("uv");
  return g;
}

/** A low-poly car, front toward -Z, split by material so each part is one instanced draw. */
function carGeometry() {
  const wheel = (x: number, z: number) => {
    const g = new CylinderGeometry(0.42, 0.42, 0.32, 12).rotateZ(Math.PI / 2).translate(x, 0.42, z);
    g.deleteAttribute("uv");
    return g;
  };
  const merge = (parts: BufferGeometry[]) => mergeGeometries(parts)!;
  return {
    body: merge([box(1.95, 0.62, 4.4, 0, 0.62, 0), box(1.75, 0.18, 1.0, 0, 0.98, -1.55), box(1.8, 0.16, 0.8, 0, 0.98, 1.7)]),
    cabin: merge([box(1.62, 0.58, 2.1, 0, 1.2, 0.15)]),
    wheels: merge([wheel(0.95, -1.35), wheel(-0.95, -1.35), wheel(0.95, 1.4), wheel(-0.95, 1.4)]),
    head: merge([box(0.45, 0.14, 0.05, 0.62, 0.72, -2.21), box(0.45, 0.14, 0.05, -0.62, 0.72, -2.21)]),
    tail: merge([box(0.5, 0.14, 0.05, 0.62, 0.74, 2.21), box(0.5, 0.14, 0.05, -0.62, 0.74, 2.21)]),
    sign: merge([box(0.7, 0.22, 0.3, 0, 1.6, 0.25)]),
  };
}

/** A sport bike, front toward -Z, plus a helmeted rider for traffic bikes. */
function bikeGeometry() {
  const wheel = (z: number) => {
    const g = new CylinderGeometry(0.34, 0.34, 0.14, 16).rotateZ(Math.PI / 2).translate(0, 0.34, z);
    g.deleteAttribute("uv");
    return g;
  };
  const merge = (parts: BufferGeometry[]) => mergeGeometries(parts)!;
  const fork = new BoxGeometry(0.07, 0.75, 0.07).rotateX(-0.42).translate(0, 0.72, -0.62);
  fork.deleteAttribute("uv");
  const helmet = new SphereGeometry(0.16, 12, 10).translate(0, 1.62, -0.05);
  helmet.deleteAttribute("uv");
  return {
    frame: merge([box(0.3, 0.32, 1.05, 0, 0.62, 0.02), box(0.36, 0.24, 0.5, 0, 0.88, -0.22), box(0.3, 0.1, 0.55, 0, 0.86, 0.32), box(0.26, 0.34, 0.3, 0, 0.98, -0.62), box(0.2, 0.08, 0.4, 0, 0.98, 0.62)]),
    metal: merge([fork, box(0.72, 0.05, 0.05, 0, 1.12, -0.58), box(0.08, 0.08, 0.6, 0.16, 0.45, 0.5)]),
    bwheels: merge([wheel(-0.78), wheel(0.74)]),
    bhead: merge([box(0.18, 0.12, 0.05, 0, 0.98, -0.79)]),
    btail: merge([box(0.16, 0.06, 0.04, 0, 0.98, 0.83)]),
    rider: merge([box(0.38, 0.52, 0.26, 0, 1.22, 0.12).rotateX(0), box(0.14, 0.42, 0.14, 0.18, 1.18, -0.2), box(0.14, 0.42, 0.14, -0.18, 1.18, -0.2), box(0.15, 0.5, 0.15, 0.17, 0.75, -0.05), box(0.15, 0.5, 0.15, -0.17, 0.75, -0.05), helmet]),
  };
}

/** Car parts, body first (it carries the per-car paint); bike parts, frame first (paint). */
const CAR_PARTS = ["body", "cabin", "wheels", "head", "tail", "sign"] as const;
const BIKE_PARTS = ["frame", "metal", "bwheels", "bhead", "btail", "rider"] as const;
const PARTS = [...CAR_PARTS, ...BIKE_PARTS] as const;
const SIGN = PARTS.indexOf("sign");
const FRAME = PARTS.indexOf("frame");
const RIDER = PARTS.indexOf("rider");
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** Every vehicle (traffic, parked hero cars and bikes) in a dozen instanced draws. */
export function Traffic() {
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const geo = useMemo(() => ({ ...carGeometry(), ...bikeGeometry() }), []);
  const mats = useMemo(
    () => ({
      body: new MeshStandardMaterial({ roughness: 0.35, metalness: 0.6 }),
      cabin: new MeshStandardMaterial({ color: "#0b1018", roughness: 0.08, metalness: 0.9 }),
      wheels: new MeshStandardMaterial({ color: "#111214", roughness: 0.9 }),
      head: new MeshBasicMaterial({ color: new Color("#fff4d6").multiplyScalar(2.2), toneMapped: false }),
      tail: new MeshBasicMaterial({ color: new Color("#ff2a2a").multiplyScalar(1.8), toneMapped: false }),
      sign: new MeshBasicMaterial({ color: new Color("#fff1b8").multiplyScalar(1.6), toneMapped: false }),
      frame: new MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 }),
      metal: new MeshStandardMaterial({ color: "#b8bec6", roughness: 0.25, metalness: 1 }),
      bwheels: new MeshStandardMaterial({ color: "#0e0f11", roughness: 0.85 }),
      bhead: new MeshBasicMaterial({ color: new Color("#f4f8ff").multiplyScalar(2.4), toneMapped: false }),
      btail: new MeshBasicMaterial({ color: new Color("#ff2a2a").multiplyScalar(1.8), toneMapped: false }),
      rider: new MeshStandardMaterial({ color: "#16181d", roughness: 0.55, metalness: 0.2 }),
    }),
    [],
  );
  useDispose(...Object.values(geo), ...Object.values(mats));
  const o = useMemo(() => new Object3D(), []);

  useFrame(() => {
    const list = meshes.current;
    if (list.length < PARTS.length || list.some((m) => !m)) return;
    cars.forEach((c, i) => {
      const bike = isBike(c);
      o.position.set(c.x, c.y, c.z);
      o.rotation.set(c.rot.x, c.yaw + c.rot.y, c.rot.z, "YXZ");
      const s = c.kind === 1 ? 1 : 1.04;
      o.scale.set(s, c.kind === 1 ? 0.86 : 1, s);
      if (bike) o.scale.setScalar(1);
      o.updateMatrix();
      const shown = o.matrix;
      for (let k = 0; k < PARTS.length; k++) {
        const isBikePart = k >= FRAME;
        let visible = isBikePart === bike;
        if (k === SIGN) visible = c.kind === 2;
        // Traffic bikes carry a rider; parked and player bikes don't (the hero rides).
        if (k === RIDER) visible = bike && c.state !== "parked" && !(c.state === "player" && rt.car === i);
        list[k]!.setMatrixAt(i, visible ? shown : HIDDEN);
      }
    });
    for (const m of list) m!.instanceMatrix.needsUpdate = true;
  });

  // Paint before the first render so the shader compiles with instance colours.
  useLayoutEffect(() => {
    for (const k of [0, FRAME]) {
      const m = meshes.current[k];
      if (!m) continue;
      cars.forEach((c, i) => m.setColorAt(i, PAINT[c.color % PAINT.length]));
      m.instanceColor!.needsUpdate = true;
    }
  }, []);

  return (
    <group>
      {PARTS.map((k, i) => (
        <instancedMesh key={k} ref={(m) => void (meshes.current[i] = m)} args={[geo[k], mats[k], cars.length]} frustumCulled={false} />
      ))}
    </group>
  );
}
