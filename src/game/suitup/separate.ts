import { type Bone, BufferAttribute, BufferGeometry, Group, type Material, Matrix3, Matrix4, Mesh, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { mixamoKey } from "../rig/mixamoRig";

/**
 * Splits the Mark 85 into armour components. The model is skinned but split by material
 * only, so each triangle goes to the bone with the most skin weight over its three
 * vertices; bones map to components (helmet, chest plate, back plate, thigh, boot…), and
 * each component is baked, in the rest pose, into rigid meshes in its bone's local space.
 * A piece placed at its bone's world matrix sits exactly where the armour would.
 */

export type PieceKind = "boot" | "shin" | "thigh" | "waist" | "abdomen" | "chest" | "back" | "shoulder" | "upperArm" | "forearm" | "gauntlet" | "helmet";

export type ArmourPiece = {
  name: string;
  kind: PieceKind;
  /** Assembly group: 0 boots, 1 legs, 2 waist, 3 torso, 4 arms, 5 helmet. */
  group: number;
  side: -1 | 0 | 1;
  bone: Bone;
  /** Rigid meshes in the bone's space (one per material). */
  object: Object3D;
  /** Rough centre of the piece in bone space, for spins and sparks. */
  centre: Vector3;
};

export const GROUP_NAMES = ["Boots", "Legs", "Waist", "Torso", "Arms", "Helmet"] as const;

const GROUP: Record<PieceKind, number> = { boot: 0, shin: 1, thigh: 1, waist: 2, abdomen: 2, chest: 3, back: 3, shoulder: 4, upperArm: 4, forearm: 4, gauntlet: 4, helmet: 5 };

/** Which component a bone's triangles belong to, and the bone the piece rides on. */
function componentOf(key: string): { kind: PieceKind; side: -1 | 0 | 1; attach: string } | null {
  const side: -1 | 0 | 1 = key.startsWith("Left") ? 1 : key.startsWith("Right") ? -1 : 0;
  const s = side === 1 ? "Left" : "Right";
  if (key === "Head" || key === "HeadTop_End") return { kind: "helmet", side: 0, attach: "Head" };
  if (key === "Neck" || key === "Spine2") return { kind: "chest", side: 0, attach: "Spine2" };
  if (key === "Spine1" || key === "Spine") return { kind: "abdomen", side: 0, attach: "Spine1" };
  if (key === "Hips") return { kind: "waist", side: 0, attach: "Hips" };
  if (key.endsWith("Shoulder")) return { kind: "shoulder", side, attach: `${s}Shoulder` };
  if (key.endsWith("ForeArm")) return { kind: "forearm", side, attach: `${s}ForeArm` };
  if (key.endsWith("Arm")) return { kind: "upperArm", side, attach: `${s}Arm` };
  if (key.includes("Hand")) return { kind: "gauntlet", side, attach: `${s}Hand` };
  if (key.endsWith("UpLeg")) return { kind: "thigh", side, attach: `${s}UpLeg` };
  if (key.endsWith("Leg")) return { kind: "shin", side, attach: `${s}Leg` };
  if (key.endsWith("Foot") || key.includes("Toe")) return { kind: "boot", side, attach: `${s}Foot` };
  return null;
}

type Tri = { material: Material; pos: number[]; nor: number[]; uv: number[]; cz: number };
type Bucket = { kind: PieceKind; side: -1 | 0 | 1; bone: Bone; byMaterial: Map<Material, { pos: number[]; nor: number[]; uv: number[] }> };

/**
 * Bakes the pieces from a rigged armour scene that is still in its rest pose.
 * `scene` must not have been posed yet (the rest pose is the bind pose).
 */
export function separateArmour(scene: Object3D): ArmourPiece[] {
  scene.updateMatrixWorld(true);
  const bonesByKey = new Map<string, Bone>();
  scene.traverse((o) => {
    if ((o as Bone).isBone) {
      const k = mixamoKey(o.name);
      if (!bonesByKey.has(k)) bonesByKey.set(k, o as Bone);
    }
  });
  const buckets = new Map<string, Bucket>();
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const n = new Vector3();
  const toBone = new Matrix4();
  const normalM = new Matrix3();
  const skinM = new Matrix4();
  const chestTris: Tri[] = [];
  const add = (kind: PieceKind, side: -1 | 0 | 1, bone: Bone, t: Tri) => {
    const id = `${kind}:${side}`;
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = { kind, side, bone, byMaterial: new Map() };
      buckets.set(id, bucket);
    }
    let arr = bucket.byMaterial.get(t.material);
    if (!arr) {
      arr = { pos: [], nor: [], uv: [] };
      bucket.byMaterial.set(t.material, arr);
    }
    arr.pos.push(...t.pos);
    arr.nor.push(...t.nor);
    arr.uv.push(...t.uv);
  };

  scene.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    const uv = g.getAttribute("uv");
    const si = g.getAttribute("skinIndex");
    const sw = g.getAttribute("skinWeight");
    const index = g.getIndex();
    const tris = index ? index.count / 3 : pos.count / 3;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const keys = mesh.skeleton.bones.map((b) => mixamoKey(b.name));
    const weight = new Map<number, number>();
    for (let t = 0; t < tris; t++) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
      weight.clear();
      for (const id of ids) {
        for (let c = 0; c < 4; c++) {
          const w = sw.getComponent(id, c);
          if (w > 0) {
            const b = si.getComponent(id, c);
            weight.set(b, (weight.get(b) ?? 0) + w);
          }
        }
      }
      let best = -1;
      let bestW = -1;
      for (const [b, w] of weight) if (w > bestW) [best, bestW] = [b, w];
      const comp = best >= 0 ? componentOf(keys[best]) : null;
      if (!comp) continue;
      const bone = bonesByKey.get(comp.attach);
      if (!bone) continue;
      // Rest-pose world positions exactly as the GPU skins them.
      for (let k = 0; k < 3; k++) mesh.applyBoneTransform(ids[k], v[k].fromBufferAttribute(pos, ids[k])).applyMatrix4(mesh.matrixWorld);
      // Normals follow the dominant bone's skin transform.
      skinM.multiplyMatrices(mesh.skeleton.bones[best].matrixWorld, mesh.skeleton.boneInverses[best]);
      skinM.premultiply(mesh.bindMatrixInverse).multiply(mesh.bindMatrix).premultiply(mesh.matrixWorld);
      toBone.copy(bone.matrixWorld).invert();
      normalM.getNormalMatrix(toBone.clone().multiply(skinM));
      const tri: Tri = { material, pos: [], nor: [], uv: [], cz: (v[0].z + v[1].z + v[2].z) / 3 };
      for (let k = 0; k < 3; k++) {
        const p = v[k].clone().applyMatrix4(toBone);
        tri.pos.push(p.x, p.y, p.z);
        if (nor) {
          n.fromBufferAttribute(nor, ids[k]).applyMatrix3(normalM).normalize();
          tri.nor.push(n.x, n.y, n.z);
        }
        if (uv) tri.uv.push(uv.getX(ids[k]), uv.getY(ids[k]));
      }
      if (comp.kind === "chest") chestTris.push(tri);
      else add(comp.kind, comp.side, bone, tri);
    }
  });
  // The torso shell splits into a chest plate and a back plate about its mean depth (the model faces +Z).
  if (chestTris.length) {
    const mid = chestTris.reduce((a, t) => a + t.cz, 0) / chestTris.length;
    const chestBone = bonesByKey.get("Spine2")!;
    for (const t of chestTris) add(t.cz >= mid ? "chest" : "back", 0, chestBone, t);
  }

  const pieces: ArmourPiece[] = [];
  for (const b of buckets.values()) {
    const object = new Group();
    const centre = new Vector3();
    let count = 0;
    for (const [material, arr] of b.byMaterial) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(arr.pos), 3));
      if (arr.nor.length) geometry.setAttribute("normal", new BufferAttribute(new Float32Array(arr.nor), 3));
      else geometry.computeVertexNormals();
      if (arr.uv.length) geometry.setAttribute("uv", new BufferAttribute(new Float32Array(arr.uv), 2));
      geometry.computeBoundingSphere();
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      object.add(mesh);
      for (let i = 0; i < arr.pos.length; i += 9) {
        centre.x += arr.pos[i];
        centre.y += arr.pos[i + 1];
        centre.z += arr.pos[i + 2];
        count++;
      }
    }
    if (count < 4) continue;
    centre.divideScalar(count);
    const sideName = b.side === 1 ? "left " : b.side === -1 ? "right " : "";
    pieces.push({ name: `${sideName}${b.kind}`, kind: b.kind, group: GROUP[b.kind], side: b.side, bone: b.bone, object, centre });
  }
  return pieces.sort((a, b) => a.group - b.group || a.side - b.side);
}

export function disposePieces(pieces: ArmourPiece[]) {
  for (const p of pieces) p.object.traverse((o) => (o as Mesh).isMesh && (o as Mesh).geometry.dispose());
}
