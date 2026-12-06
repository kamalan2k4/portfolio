import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { CanvasTexture, Color, DoubleSide, type Group, type Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SRGBColorSpace, Vector3 } from "three";
import { useDispose } from "@/world/scene/useDispose";
import { armBase, DOCK, PAD, RING, riseAt, tipAt, UNITS, unfoldAt } from "./dock";
import { seq } from "./seq";

/**
 * The helipad's extraction gantry: a steel ring stowed in a slot across the pad that rises for
 * the docking, with nine two-segment robotic arms (one per armour unit) and two holographic
 * diagnostic panels. Arm tips follow `tipAt` (dock.ts); the armour reads the same function,
 * so a held piece stays in its gripper.
 */

/** Live unit centres on his body (written by IronArmour each frame) and at their release. */
export const gantry = {
  grip: UNITS.map(() => new Vector3()),
  held: UNITS.map(() => new Vector3()),
  /** A unit's centre has been published at least once. */
  known: UNITS.map(() => false),
};

const L1 = 1.45;
const L2 = 1.35;
const UP = new Vector3(0, 1, 0);
const Y = new Vector3(0, 1, 0);
const a = new Vector3();
const b = new Vector3();
const elbow = new Vector3();
const tip = new Vector3();
const dir = new Vector3();
const pole = new Vector3();
const q = new Quaternion();

/** Two-bone IK in the plane of base→target and a pole; returns the elbow. */
function solveElbow(base: Vector3, target: Vector3, poleDir: Vector3, out: Vector3) {
  dir.subVectors(target, base);
  let d = dir.length();
  const reach = L1 + L2 - 1e-3;
  if (d > reach) {
    dir.multiplyScalar(reach / d);
    target.copy(base).add(dir);
    d = reach;
  }
  dir.normalize();
  const cosA = Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const along = L1 * cosA;
  const h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
  // Bend direction: the pole, made perpendicular to the base→target line.
  pole.copy(poleDir).addScaledVector(dir, -poleDir.dot(dir)).normalize();
  return out.copy(base).addScaledVector(dir, along).addScaledVector(pole, h);
}

/** Places a unit-length box (along Y) between two points. */
function span(m: Mesh | null, from: Vector3, to: Vector3) {
  if (!m) return;
  dir.subVectors(to, from);
  const len = dir.length();
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.scale.set(1, Math.max(1e-3, len), 1);
  q.setFromUnitVectors(Y, dir.divideScalar(Math.max(len, 1e-6)));
  m.quaternion.copy(q);
}

function panelTexture(lines: string[]) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 320;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(10,40,60,0.35)";
  g.fillRect(0, 0, 512, 320);
  g.strokeStyle = "#8fe6ff";
  g.lineWidth = 3;
  g.strokeRect(6, 6, 500, 308);
  g.fillStyle = "#bff3ff";
  g.font = "bold 34px ui-monospace, Menlo, monospace";
  lines.forEach((l, i) => g.fillText(l, 26, 62 + i * 52));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function Gantry() {
  const root = useRef<Group>(null);
  const ring = useRef<Group>(null);
  const seg1 = useRef<(Mesh | null)[]>([]);
  const seg2 = useRef<(Mesh | null)[]>([]);
  const joints = useRef<(Mesh | null)[]>([]);
  const claws = useRef<(Group | null)[]>([]);
  const panels = useRef<(Mesh | null)[]>([]);
  const glow = useRef<Mesh>(null);
  const kit = useMemo(() => {
    const steel = new MeshStandardMaterial({ color: "#3a424c", metalness: 0.9, roughness: 0.3 });
    const dark = new MeshStandardMaterial({ color: "#14181d", metalness: 0.7, roughness: 0.5 });
    const strip = new MeshBasicMaterial({ color: new Color("#9fe8ff").multiplyScalar(1.6), toneMapped: false, transparent: true });
    const gold = new MeshBasicMaterial({ color: new Color("#ffcf6a").multiplyScalar(1.8), toneMapped: false });
    const t1 = panelTexture(["MARK 85 · DOCKING", "SUIT ID   VERIFIED", "LOCKS     9 / 9", "CHAMBER   03"]);
    const t2 = panelTexture(["EXTRACTION", "SERVOS    ONLINE", "POWER     STANDBY", "PILOT     KAMALAN"]);
    const p1 = new MeshBasicMaterial({ map: t1, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, toneMapped: false });
    const p2 = new MeshBasicMaterial({ map: t2, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, toneMapped: false });
    return { steel, dark, strip, gold, t1, t2, p1, p2 };
  }, []);
  useDispose(kit.steel, kit.dark, kit.strip, kit.gold, kit.t1, kit.t2, kit.p1, kit.p2);

  useFrame(() => {
    const docking = seq.active && seq.kind === "iron-dock";
    const t = docking ? seq.t : 0;
    const rise = docking ? riseAt(t) : 0;
    if (root.current) root.current.visible = docking && rise > 0.001;
    if (!docking) return;
    if (ring.current) ring.current.position.y = RING.y - (1 - rise) * 3.7;
    const unfold = unfoldAt(t);
    UNITS.forEach((u, i) => {
      armBase(u, rise, a);
      const grip = gantry.known[i] ? gantry.grip[i] : a;
      tipAt(u, t, grip, gantry.held[i], tip);
      // Bend away from the walkway: outward from the ring centre, and back towards the face.
      pole.set(u.face * 0.6, a.y - (RING.y - (1 - rise) * 3.7), a.z - RING.z).normalize();
      b.copy(tip);
      // Folded arms stay short; unfolding extends them to their reach.
      if (unfold < 1 && t < u.at - 1.1) b.lerpVectors(a, tip, 0.35 + 0.65 * unfold);
      solveElbow(a, b, pole, elbow);
      span(seg1.current[i], a, elbow);
      span(seg2.current[i], elbow, b);
      const j = joints.current[i];
      if (j) j.position.copy(elbow);
      const c = claws.current[i];
      if (c) {
        c.position.copy(b);
        dir.subVectors(b, elbow).normalize();
        c.quaternion.setFromUnitVectors(UP, dir);
        // Grippers close as they meet the unit and stay closed while holding it.
        const closed = t > u.at - 0.12 && t < u.at + DOCK.draw ? 1 : 0;
        c.children.forEach((k, n) => (k.rotation.z = (n === 0 ? 1 : -1) * (0.55 - closed * 0.4)));
      }
    });
    const pa = Math.min(1, Math.max(0, (t - 2.4) / 0.6)) * (1 - Math.min(1, Math.max(0, (t - 12.6) / 0.8)));
    panels.current.forEach((p, n) => {
      if (!p) return;
      p.position.y = PAD.y + 1.9 + Math.sin(t * 1.4 + n) * 0.03;
      (p.material as MeshBasicMaterial).opacity = pa * 0.95;
    });
    if (glow.current) (glow.current.material as MeshBasicMaterial).opacity = 0.4 + 0.6 * unfold;
    if (glow.current) glow.current.visible = rise > 0.05;
  });

  return (
    <group ref={root} visible={false}>
      {/* The slot in the pad the gantry rises from. */}
      <mesh position={[RING.x, PAD.y + 0.012, RING.z]} rotation-x={-Math.PI / 2} material={kit.dark}>
        <planeGeometry args={[RING.depth + 0.2, RING.r * 2 + 0.6]} />
      </mesh>
      <group ref={ring} position={[RING.x, RING.y, RING.z]}>
        {/* Two steel rings (front and back faces) joined by struts, with a light strip. */}
        {[-1, 1].map((s) => (
          <mesh key={s} position-x={(s * RING.depth) / 2} rotation-y={Math.PI / 2} material={kit.steel}>
            <torusGeometry args={[RING.r, RING.tube, 10, 64]} />
          </mesh>
        ))}
        <mesh ref={glow} rotation-y={Math.PI / 2} material={kit.strip}>
          <torusGeometry args={[RING.r - 0.16, 0.03, 6, 64]} />
        </mesh>
        {Array.from({ length: 12 }, (_, k) => {
          const an = (k / 12) * Math.PI * 2;
          return (
            <mesh key={k} position={[0, Math.sin(an) * RING.r, Math.cos(an) * RING.r]} rotation-z={Math.PI / 2} material={kit.dark}>
              <cylinderGeometry args={[0.06, 0.06, RING.depth, 6]} />
            </mesh>
          );
        })}
        {/* Side posts down into the pad. */}
        {[-1, 1].map((s) => (
          <mesh key={`p${s}`} position={[0, -RING.r * 0.55, s * (RING.r + 0.05)]} material={kit.steel}>
            <boxGeometry args={[RING.depth + 0.1, RING.r * 1.1, 0.22]} />
          </mesh>
        ))}
      </group>
      {UNITS.map((u, i) => (
        <group key={i}>
          <mesh
            ref={(el) => {
              seg1.current[i] = el;
            }}
            material={kit.steel}
          >
            <boxGeometry args={[0.13, 1, 0.13]} />
          </mesh>
          <mesh
            ref={(el) => {
              joints.current[i] = el;
            }}
            material={kit.dark}
          >
            <sphereGeometry args={[0.11, 12, 8]} />
          </mesh>
          <mesh
            ref={(el) => {
              seg2.current[i] = el;
            }}
            material={kit.steel}
          >
            <boxGeometry args={[0.1, 1, 0.1]} />
          </mesh>
          <group
            ref={(el) => {
              claws.current[i] = el;
            }}
          >
            {[0, 1].map((n) => (
              <mesh key={n} position={[n === 0 ? -0.07 : 0.07, 0.1, 0]} material={u.group === 5 ? kit.gold : kit.dark}>
                <boxGeometry args={[0.04, 0.22, 0.08]} />
              </mesh>
            ))}
          </group>
        </group>
      ))}
      {/* Holographic diagnostics either side of the walkway. */}
      {[kit.p1, kit.p2].map((m, n) => (
        <mesh
          key={n}
          ref={(el) => {
            panels.current[n] = el;
          }}
          position={[RING.x - 1.9, PAD.y + 1.9, RING.z + (n === 0 ? -1 : 1) * (RING.r + 0.5)]}
          rotation-y={Math.PI / 2 + (n === 0 ? -0.45 : 0.45)}
          material={m}
        >
          <planeGeometry args={[1.3, 0.8]} />
        </mesh>
      ))}
    </group>
  );
}
