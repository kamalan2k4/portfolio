import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, type Group, LineBasicMaterial, type LineSegments, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useDispose } from "@/world/scene/useDispose";
import { body } from "./fx";
import { opening } from "./landing";
import { rt } from "./state";

/**
 * The arrival's parachute: a ram-air canopy (nine cells on an arc, black and gold) that
 * inflates over him when he pulls it, lines down to his hands on the toggles, and, when he cuts
 * it away a few metres up, drifts off, folding and fading.
 */
const CELLS = 9;
const SPAN = 7.2;
const CHORD = 2.7;
const ARC_R = 5.4;
const ABOVE = 5.3; // canopy height above his hands
const INFLATE = 0.85; // real seconds
const FADE = 2.4;

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/** Canopy geometry, centred on the canopy's middle; the cells sit on an arc that droops at the tips. */
function canopyGeometry() {
  const parts: BufferGeometry[] = [];
  const gold = new Color("#e8b33a");
  const dark = new Color("#18181c");
  const half = (CELLS - 1) / 2;
  const step = SPAN / CELLS / ARC_R;
  for (let i = 0; i < CELLS; i++) {
    const a = (i - half) * step;
    const g = new BoxGeometry((SPAN / CELLS) * 1.02, 0.24, CHORD);
    // Taper the nose (front, -z) a little thicker than the tail.
    const pos = g.getAttribute("position") as BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const z = pos.getZ(k);
      if (pos.getY(k) > 0) pos.setY(k, pos.getY(k) + (z < 0 ? 0.12 : -0.06));
    }
    g.applyMatrix4(new Matrix4().makeRotationZ(-a).setPosition(Math.sin(a) * ARC_R, Math.cos(a) * ARC_R - ARC_R, 0));
    const c = i % 2 === 0 ? gold : dark;
    const cols = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) c.toArray(cols, k * 3);
    g.setAttribute("color", new BufferAttribute(cols, 3));
    parts.push(g.toNonIndexed());
    g.dispose();
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Line attachment points under the canopy (canopy space): each cell edge, front and back. */
const ATTACH: Vector3[] = (() => {
  const pts: Vector3[] = [];
  const step = SPAN / CELLS / ARC_R;
  for (let e = 0; e <= CELLS; e += 3) {
    const a = (e - CELLS / 2) * step;
    for (const z of [-CHORD * 0.38, CHORD * 0.3]) pts.push(new Vector3(Math.sin(a) * ARC_R, Math.cos(a) * ARC_R - ARC_R - 0.16, z));
  }
  return pts;
})();

const v = new Vector3();
const hand = new Vector3();
const cutPos = new Vector3();
let cutYaw = 0;

export function Parachute() {
  const root = useRef<Group>(null);
  const lines = useRef<LineSegments>(null);
  const kit = useMemo(() => {
    const geo = canopyGeometry();
    const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.75, metalness: 0.05, transparent: true });
    const lineGeo = new BufferGeometry();
    lineGeo.setAttribute("position", new BufferAttribute(new Float32Array(ATTACH.length * 2 * 3), 3));
    const lineMat = new LineBasicMaterial({ color: "#d9d9d9", transparent: true, opacity: 0.75 });
    return { geo, mat, lineGeo, lineMat };
  }, []);
  useDispose(kit.geo, kit.mat, kit.lineGeo, kit.lineMat);

  useFrame(({ clock }) => {
    const g = root.current;
    const L = lines.current;
    if (!g || !L) return;
    const open = opening.chuteAt >= 0;
    const since = opening.t - opening.chuteAt;
    const cut = opening.cutAt >= 0 ? opening.t - opening.cutAt : -1;
    const fading = cut >= 0;
    const visible = open && (!fading || cut < FADE) && (opening.active || fading);
    g.visible = visible;
    L.visible = visible && !fading;
    if (!visible) return;
    const mat = g.children[0] as unknown as { material: MeshStandardMaterial };
    const u = ease(since / INFLATE);
    if (!fading) {
      // Over his hands, facing his way, swaying a touch; it shoots up out of the pack as it opens.
      const sway = Math.sin(clock.elapsedTime * 1.6) * 0.06;
      g.position.set(rt.pos.x, rt.pos.y + 1.95 + 0.6 + (ABOVE - 0.6) * u, rt.pos.z);
      g.rotation.set(0.12 * u, rt.yaw, sway, "YXZ");
      // Inflation: a narrow bag that spreads into the wing (with a little overshoot).
      const spread = u < 1 ? 0.12 + 0.88 * u + Math.sin(u * Math.PI) * 0.08 : 1;
      g.scale.set(spread, 0.6 + 0.4 * u, 0.35 + 0.65 * u);
      mat.material.opacity = 1;
      cutPos.copy(g.position);
      cutYaw = rt.yaw;
      // Lines from the canopy to the toggles in his hands.
      g.updateMatrixWorld(true);
      const pos = L.geometry.getAttribute("position") as BufferAttribute;
      ATTACH.forEach((p, i) => {
        v.copy(p).applyMatrix4(g.matrixWorld);
        hand.copy(p.x > 0 ? body.rightHand : body.leftHand);
        if (!body.ready) hand.set(rt.pos.x, rt.pos.y + 1.9, rt.pos.z);
        pos.setXYZ(i * 2, v.x, v.y, v.z);
        pos.setXYZ(i * 2 + 1, hand.x, hand.y, hand.z);
      });
      pos.needsUpdate = true;
      L.geometry.computeBoundingSphere();
    } else {
      // Cut away: it lifts, slides off downwind, rolls and folds as it empties, then fades.
      const k = cut / FADE;
      g.position.set(cutPos.x + cut * 2.2, cutPos.y + cut * 1.4, cutPos.z + cut * 0.8);
      g.rotation.set(0.12 + k * 0.9, cutYaw + k * 0.6, k * 1.4, "YXZ");
      g.scale.set(1 - k * 0.55, 1, 1 - k * 0.3);
      mat.material.opacity = Math.max(0, 1 - k * k);
    }
  });

  return (
    <>
      <group ref={root} visible={false}>
        <mesh geometry={kit.geo} material={kit.mat} castShadow={false} frustumCulled={false} />
      </group>
      <lineSegments ref={lines} geometry={kit.lineGeo} material={kit.lineMat} frustumCulled={false} visible={false} />
    </>
  );
}
