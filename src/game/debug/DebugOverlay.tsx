import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, CapsuleGeometry, Color, DynamicDrawUsage, type InstancedMesh, LineBasicMaterial, type LineSegments, Matrix4, type Mesh, MeshBasicMaterial, type Object3D, SphereGeometry, Vector3 } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { buildings, surfaceBelow } from "../city/layout";
import { rt } from "../state";
import { PAD, ZONE_R } from "../suitup/dock";
import { avatar, seq } from "../suitup/seq";
import { diag } from "./diag";

/**
 * Scene overlays for the diagnostics panel: building colliders near the hero, the collision
 * capsule, the ground ray, the last web search (rays and qualifying facade hits), the rope,
 * the perch point, the helipad zone, recorded armour flight paths and skeletal attachment
 * points. All drawn from live runtime data; nothing here affects gameplay.
 */
const MAX_V = 12000;
const MAX_DOTS = 220;
const BONES = /(Head|Hips|Spine2|LeftHand|RightHand|LeftFoot|RightFoot|LeftForeArm|RightForeArm|LeftLeg|RightLeg)$/;

const c = new Color();
const m4 = new Matrix4();
const p = new Vector3();

export function DebugOverlay() {
  const lines = useRef<LineSegments>(null);
  const dots = useRef<InstancedMesh>(null);
  const capsule = useRef<Mesh>(null);
  const bones = useRef<{ scene: Object3D | null; list: Object3D[] }>({ scene: null, list: [] });
  const lastSeq = useRef<string | null>(null);
  const kit = useMemo(() => {
    const geo = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array(MAX_V * 3), 3).setUsage(DynamicDrawUsage);
    const col = new BufferAttribute(new Float32Array(MAX_V * 3), 3).setUsage(DynamicDrawUsage);
    geo.setAttribute("position", pos);
    geo.setAttribute("color", col);
    const lineMat = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, toneMapped: false });
    const dotGeo = new SphereGeometry(0.12, 8, 6);
    const dotMat = new MeshBasicMaterial({ depthTest: false, transparent: true, toneMapped: false });
    const capGeo = new CapsuleGeometry(diag.radius, Math.max(0.01, diag.height - diag.radius * 2), 4, 12);
    const capMat = new MeshBasicMaterial({ color: "#7dd3fc", wireframe: true, depthTest: false, transparent: true, opacity: 0.6 });
    return { geo, pos, col, lineMat, dotGeo, dotMat, capGeo, capMat };
  }, []);
  useDispose(kit.geo, kit.lineMat, kit.dotGeo, kit.dotMat, kit.capGeo, kit.capMat);

  useFrame((_, dt) => {
    const L = lines.current;
    if (!L) return;
    // Written through the mounted objects (not the memoised kit).
    const pos = L.geometry.getAttribute("position") as BufferAttribute;
    const col = L.geometry.getAttribute("color") as BufferAttribute;
    const s = diag.show;
    let n = 0;
    const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, hex: string) => {
      if (n + 2 > MAX_V) return;
      c.set(hex);
      pos.setXYZ(n, ax, ay, az);
      col.setXYZ(n++, c.r, c.g, c.b);
      pos.setXYZ(n, bx, by, bz);
      col.setXYZ(n++, c.r, c.g, c.b);
    };
    let d = 0;
    const dot = (v: Vector3, hex: string, scale = 1) => {
      if (!dots.current || d >= MAX_DOTS) return;
      m4.makeScale(scale, scale, scale).setPosition(v);
      dots.current.setMatrixAt(d, m4);
      dots.current.setColorAt(d++, c.set(hex));
    };

    if (s.colliders) {
      let k = 0;
      for (const b of buildings) {
        if (b.hidden || k >= 48) continue;
        const cx = Math.max(b.minX, Math.min(rt.pos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(rt.pos.z, b.maxZ));
        if (Math.hypot(cx - rt.pos.x, cz - rt.pos.z) > 60) continue;
        k++;
        const hex = b.landmark ? "#f0abfc" : "#facc15";
        const y0 = b.bottom;
        const y1 = b.top;
        const xs = [b.minX, b.maxX];
        const zs = [b.minZ, b.maxZ];
        for (const y of [y0, y1]) {
          seg(xs[0], y, zs[0], xs[1], y, zs[0], hex);
          seg(xs[1], y, zs[0], xs[1], y, zs[1], hex);
          seg(xs[1], y, zs[1], xs[0], y, zs[1], hex);
          seg(xs[0], y, zs[1], xs[0], y, zs[0], hex);
        }
        for (const x of xs) for (const z of zs) seg(x, y0, z, x, y1, z, hex);
      }
    }
    if (s.ground) {
      const g = surfaceBelow(rt.pos.x, rt.pos.z, rt.pos.y + 0.3);
      seg(rt.pos.x, rt.pos.y + 1, rt.pos.z, rt.pos.x, g, rt.pos.z, "#fde047");
      seg(rt.pos.x - 0.3, g, rt.pos.z, rt.pos.x + 0.3, g, rt.pos.z, "#fde047");
      seg(rt.pos.x, g, rt.pos.z - 0.3, rt.pos.x, g, rt.pos.z + 0.3, "#fde047");
    }
    if (s.web) {
      diag.rayAge += dt;
      if (diag.rayAge < 4) {
        for (const r of diag.rays) seg(r.from.x, r.from.y, r.from.z, r.to.x, r.to.y, r.to.z, r.ok ? "#4ade80" : "#ef4444");
        for (const h of diag.hits) dot(h, "#4ade80");
      }
      if (rt.aimHit) dot(rt.aimPoint, "#22d3ee", 1.4);
    }
    if (s.rope && rt.mode === "swing") {
      const dist = rt.pos.distanceTo(rt.anchor);
      seg(rt.pos.x, rt.pos.y + 1.5, rt.pos.z, rt.anchor.x, rt.anchor.y, rt.anchor.z, dist >= rt.ropeLength - 0.05 ? "#f97316" : "#a3e635");
      // The constraint sphere's horizontal circle at his height.
      const dy = rt.pos.y - rt.anchor.y;
      const r = Math.sqrt(Math.max(0, rt.ropeLength * rt.ropeLength - dy * dy));
      for (let k = 0; k < 48; k++) {
        const a0 = (k / 48) * Math.PI * 2;
        const a1 = ((k + 1) / 48) * Math.PI * 2;
        seg(rt.anchor.x + Math.cos(a0) * r, rt.pos.y, rt.anchor.z + Math.sin(a0) * r, rt.anchor.x + Math.cos(a1) * r, rt.pos.y, rt.anchor.z + Math.sin(a1) * r, "#f97316");
      }
      dot(rt.anchor, "#f97316", 1.6);
    }
    if (s.perch && diag.perch) dot(diag.perch, "#e879f9", 1.8);
    if (s.helipad) {
      for (const [rad, hex] of [
        [ZONE_R, "#38bdf8"],
        [PAD.r, "#0ea5e9"],
      ] as const) {
        for (let k = 0; k < 64; k++) {
          const a0 = (k / 64) * Math.PI * 2;
          const a1 = ((k + 1) / 64) * Math.PI * 2;
          seg(PAD.x + Math.cos(a0) * rad, PAD.y + 0.05, PAD.z + Math.sin(a0) * rad, PAD.x + Math.cos(a1) * rad, PAD.y + 0.05, PAD.z + Math.sin(a1) * rad, hex);
        }
      }
    }
    if (s.armour) {
      const key = seq.active ? `${seq.kind}` : null;
      if (key && key !== lastSeq.current) diag.trails.clear();
      lastSeq.current = key;
      diag.trails.forEach((t) => {
        for (let k = 1; k < t.length; k++) seg(t[k - 1].x, t[k - 1].y, t[k - 1].z, t[k].x, t[k].y, t[k].z, "#fb923c");
      });
    }
    if (s.skeleton && avatar.scene) {
      if (bones.current.scene !== avatar.scene) {
        bones.current.scene = avatar.scene;
        bones.current.list = [];
        avatar.scene.traverse((o) => {
          if ((o as { isBone?: boolean }).isBone && BONES.test(o.name)) bones.current.list.push(o);
        });
      }
      for (const b of bones.current.list) dot(b.getWorldPosition(p), /Hand|ForeArm/.test(b.name) ? "#f472b6" : /Foot|Leg/.test(b.name) ? "#60a5fa" : "#fbbf24", 0.6);
    }

    L.geometry.setDrawRange(0, n);
    pos.needsUpdate = true;
    col.needsUpdate = true;
    L.visible = n > 0;
    if (dots.current) {
      dots.current.count = d;
      dots.current.instanceMatrix.needsUpdate = true;
      if (dots.current.instanceColor) dots.current.instanceColor.needsUpdate = true;
      dots.current.visible = d > 0;
    }
    if (capsule.current) {
      capsule.current.visible = s.capsule;
      capsule.current.position.set(rt.pos.x, rt.pos.y + diag.height / 2, rt.pos.z);
    }
  });

  return (
    <group renderOrder={999}>
      <lineSegments ref={lines} geometry={kit.geo} material={kit.lineMat} frustumCulled={false} renderOrder={999} />
      <instancedMesh ref={dots} args={[kit.dotGeo, kit.dotMat, MAX_DOTS]} frustumCulled={false} renderOrder={999} />
      <mesh ref={capsule} geometry={kit.capGeo} material={kit.capMat} visible={false} renderOrder={999} />
    </group>
  );
}
