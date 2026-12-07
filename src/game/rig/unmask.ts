import { Box3, type BufferGeometry, DynamicDrawUsage, Euler, Float32BufferAttribute, Matrix3, Matrix4, Mesh, type MeshStandardMaterial, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { HEROES } from "../heroes";
import { MIXAMO_PROFILE, MixamoRig } from "./mixamoRig";
import { applyFace, loadFace, loadGltf } from "./model";
import { SPIDER_PROFILE } from "./profiles";

/**
 * Spider-Man without the mask, as Kamalan: the suit's head (the mask) is hidden, triangle by
 * triangle, wherever the suit mesh is skinned to the head, and Kamalan's own head (his baked
 * face, eyes, teeth, hair and glasses, from his avatar) rides on the suit's head bone in its
 * place. The suit's neck stays and meets his.
 *
 * His avatar's head has only two expressions (mouth open, smile), so the face rig adds the
 * ones a quiet, sad performance needs, built from the head mesh around his eyes, brows and
 * mouth: inner brows up, brows down, heavy lids, blink, mouth corners down. Eyes turn for gaze.
 */

export type Expression = {
  /** Inner brows raised (sadness), 0..1. */
  browInnerUp?: number;
  /** Brows lowered and drawn in (tension), 0..1. */
  browDown?: number;
  /** Upper lids lowered (tiredness), 0..1. */
  lids?: number;
  /** Full blink, 0..1. */
  blink?: number;
  /** Mouth corners down, 0..1. */
  frown?: number;
  /** Lips parted (breathing), 0..1 of the avatar's own mouth-open. */
  mouthOpen?: number;
  smile?: number;
  /** Gaze, radians: + looks to his left / up. */
  gazeX?: number;
  gazeY?: number;
};

export type Unmask = {
  set(on: boolean): void;
  express(e: Expression): void;
  /** After the skeleton is posed and its world matrices updated: bends the neck. */
  update(): void;
  ready: boolean;
};

const HEAD_PARTS = ["Wolf3D_Head", "EyeLeft", "EyeRight", "Wolf3D_Teeth", "Wolf3D_Hair", "Wolf3D_Glasses"];

/** Rest-pose world matrix of a node in a freshly loaded (never posed) scene. */
function restWorld(o: Object3D) {
  o.updateWorldMatrix(true, false);
  return o.matrixWorld.clone();
}

/** Adds the expressions to a clone of the head geometry; returns the names in order. */
function addExpressions(geo: BufferGeometry, meshWorld: Matrix4, eyeL: Vector3, eyeR: Vector3) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const n = pos.count;
  const toLocal = new Matrix3().setFromMatrix4(meshWorld).invert();
  const normalM = new Matrix3().getNormalMatrix(meshWorld);
  const world = new Vector3();
  const wn = new Vector3();
  const eyeY = (eyeL.y + eyeR.y) / 2;
  const eyeX = Math.abs(eyeL.x - eyeR.x) / 2;
  const cx = (eyeL.x + eyeR.x) / 2;
  const front = Math.max(eyeL.z, eyeR.z);
  // Scale everything to his face: the distance between the eyes.
  const u = eyeX * 2;
  const g = (d: number, r: number) => Math.exp(-(d * d) / (2 * r * r));
  const shapes: Record<string, Float32Array> = { browInnerUp: new Float32Array(n * 3), browDown: new Float32Array(n * 3), lids: new Float32Array(n * 3), blink: new Float32Array(n * 3), frown: new Float32Array(n * 3) };
  const put = (name: string, i: number, d: Vector3) => {
    d.applyMatrix3(toLocal);
    const a = shapes[name];
    a[i * 3] += d.x;
    a[i * 3 + 1] += d.y;
    a[i * 3 + 2] += d.z;
  };
  const d = new Vector3();
  for (let i = 0; i < n; i++) {
    world.fromBufferAttribute(pos, i).applyMatrix4(meshWorld);
    wn.fromBufferAttribute(nrm, i).applyMatrix3(normalM).normalize();
    if (wn.z < 0.15 || world.z < front - u * 0.9) continue; // the face's front only
    const x = world.x - cx;
    const y = world.y - eyeY;
    const ax = Math.abs(x);
    const side = Math.sign(x) || 1;
    // Brows sit about a third of the eye spacing above the eyes.
    const browY = u * 0.36;
    const onBrow = g(y - browY, u * 0.13);
    // Inner brow: the ends nearest the nose rise and draw together a little.
    const inner = onBrow * g(ax - u * 0.28, u * 0.2);
    if (inner > 0.01) put("browInnerUp", i, d.set(-side * u * 0.045 * inner, u * 0.12 * inner, u * 0.01 * inner));
    const brow = onBrow * g(ax - u * 0.5, u * 0.42);
    if (brow > 0.01) put("browDown", i, d.set(-side * u * 0.04 * brow, -u * 0.06 * brow, u * 0.01 * brow));
    // Upper lid: just above each eye's centre, across the eye's width.
    const ex = ax - eyeX;
    const across = g(ex, u * 0.2);
    if (y > -u * 0.04 && y < u * 0.26 && across > 0.05) {
      // The lid folds over the eyeball: most at the lash line, less towards the brow.
      const lid = across * g(y - u * 0.08, u * 0.075);
      if (lid > 0.01) {
        put("lids", i, d.set(0, -u * 0.1 * lid, u * 0.02 * lid));
        put("blink", i, d.set(0, -u * 0.25 * lid, u * 0.045 * lid));
      }
    }
    // Mouth corners: about 0.95 eye spacings below the eyes, out at 0.35.
    const corner = g(ax - u * 0.36, u * 0.12) * g(y + u * 0.95, u * 0.1);
    if (corner > 0.01) put("frown", i, d.set(0, -u * 0.08 * corner, -u * 0.012 * corner));
  }
  const names = Object.keys(shapes);
  const morphs = geo.morphAttributes.position ?? [];
  for (const name of names) morphs.push(new Float32BufferAttribute(shapes[name], 3));
  geo.morphAttributes.position = morphs;
  geo.morphTargetsRelative = true;
  return names;
}

/** Hides the suit's head: a copy of its geometry without the triangles skinned to the head. */
function maskless(mesh: SkinnedMesh, headBones: Set<number>) {
  const geo = mesh.geometry.clone();
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const headW = new Float32Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (headBones.has(si.getComponent(v, k))) w += sw.getComponent(v, k);
    headW[v] = w;
  }
  const src = geo.index ? Array.from(geo.index.array) : Array.from({ length: si.count }, (_, i) => i);
  const keep: number[] = [];
  for (let t = 0; t < src.length; t += 3) {
    const a = src[t];
    const b = src[t + 1];
    const c = src[t + 2];
    if (Math.max(headW[a], headW[b], headW[c]) < 0.6) keep.push(a, b, c);
  }
  geo.setIndex(keep);
  return geo;
}

/**
 * Builds the unmasked head for a Spider-Man model clone (hidden until `set(true)`).
 * `spider` is the clone the avatar poses; both source scenes come from the loader cache in
 * their rest pose.
 */
export async function attachUnmask(spider: Object3D): Promise<Unmask> {
  const human = HEROES.human;
  const [sp, rpm, face] = await Promise.all([loadGltf(HEROES.spiderman.model), loadGltf(human.model), human.face ? loadFace(human.face.map).catch(() => null) : null]);
  const spRaw = sp.scene;
  const rpmRaw = rpm.scene;
  spRaw.updateMatrixWorld(true);
  rpmRaw.updateMatrixWorld(true);

  // Where the heads are, at rest, in each model's own space.
  const spRig = new MixamoRig(spRaw, SPIDER_PROFILE);
  const hmRig = new MixamoRig(rpmRaw, MIXAMO_PROFILE);
  const spHeadNode = spRaw.getObjectByName("Head_017");
  const hmHeadNode = rpmRaw.getObjectByName("Head");
  if (!spHeadNode || !hmHeadNode) throw new Error("unmask: head bones not found");
  const spHead = new Vector3().setFromMatrixPosition(restWorld(spHeadNode));
  const hmHead = new Vector3().setFromMatrixPosition(restWorld(hmHeadNode));
  const spFeet = Math.min(spRig.restPosition("LeftToeBase").y, spRig.restPosition("RightToeBase").y);
  const hmFeet = Math.min(hmRig.restPosition("LeftToeBase").y, hmRig.restPosition("RightToeBase").y);
  // His head, scaled with the body heights so it sits on the suit like his own.
  const s = ((spHead.y - spFeet) / (hmHead.y - hmFeet)) * 1.0;
  const place = new Matrix4().makeTranslation(spHead.x, spHead.y, spHead.z).multiply(new Matrix4().makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(-hmHead.x, -hmHead.y, -hmHead.z));
  const toBone = restWorld(spHeadNode).invert();

  // The clone's head bone (what the rig turns) carries his head.
  const bone = spider.getObjectByName("Head_017");
  if (!bone) throw new Error("unmask: clone has no head bone");
  const group: Mesh[] = [];
  const eyes: { mesh: Mesh; base: Matrix4; centre: Vector3 }[] = [];
  let head: Mesh | null = null;
  const eyeCentre = (name: string) => {
    const m = rpmRaw.getObjectByName(name) as Mesh | undefined;
    if (!m) return new Vector3();
    const b = new Box3().setFromObject(m);
    return b.getCenter(new Vector3());
  };
  const eyeL = eyeCentre("EyeLeft");
  const eyeR = eyeCentre("EyeRight");
  // The suit's skinned mesh (in the clone and at rest), and the bones the neck hangs between.
  // The bone the neck hangs from (the head's parent), in the clone and at rest.
  const spine = bone.parent;
  const spineRaw = spine ? spRaw.getObjectByName(spine.name) ?? null : null;
  let neck: { mesh: Mesh; ids: number[]; ks: number[]; ph: number[]; ps: number[]; attr: Float32BufferAttribute; spine: Object3D } | null = null;
  for (const name of HEAD_PARTS) {
    const src = rpmRaw.getObjectByName(name) as SkinnedMesh | undefined;
    if (!src?.isMesh) continue;
    const meshWorld = restWorld(src);
    const geo = src.geometry.clone();
    const extra = name === "Wolf3D_Head" ? addExpressions(geo, meshWorld, eyeL, eyeR) : [];
    // The same materials the human hero wears: his baked face, the clear-lensed glasses.
    const m = new Mesh(geo, (src.material as MeshStandardMaterial).clone());
    m.name = name;
    if (face && human.face) applyFace(m, human.face, face);
    m.name = `unmask-${name}`;
    m.frustumCulled = false;
    m.visible = false;
    m.matrixAutoUpdate = false;
    m.matrix.copy(toBone).multiply(place).multiply(meshWorld);
    if (name === "Wolf3D_Head" && spineRaw && spine) {
      // The neck: on the head bone above the chin, blending down onto the spine, so a nod bends
      // the neck inside the collar instead of swinging its base out of it. Those vertices are
      // re-placed each frame (update()) between where each bone would carry them.
      const pos = geo.attributes.position;
      const plain = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
      for (let i = 0; i < pos.count; i++) plain.setXYZ(i, pos.getX(i), pos.getY(i), pos.getZ(i));
      plain.setUsage(DynamicDrawUsage);
      geo.setAttribute("position", plain);
      const toSpine = restWorld(spineRaw).invert();
      const w = new Vector3();
      const sstep = (lo: number, hi: number, x: number) => {
        const k = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
        return k * k * (3 - 2 * k);
      };
      const ids: number[] = [];
      const ks: number[] = [];
      const ph: number[] = [];
      const ps: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        w.fromBufferAttribute(plain, i).applyMatrix4(meshWorld);
        const back = sstep(hmHead.y - 0.088, hmHead.y - 0.013, w.y);
        const jaw = sstep(hmHead.z + 0.028, hmHead.z + 0.062, w.z) * sstep(hmHead.y - 0.064, hmHead.y - 0.039, w.y);
        const k = Math.max(back, jaw);
        if (k > 0.999) continue;
        const raw = w.clone().applyMatrix4(place);
        const inHead = raw.clone().applyMatrix4(toBone);
        const inSpine = raw.clone().applyMatrix4(toSpine);
        ids.push(i);
        ks.push(k);
        ph.push(inHead.x, inHead.y, inHead.z);
        ps.push(inSpine.x, inSpine.y, inSpine.z);
      }
      neck = { mesh: m, ids, ks, ph, ps, attr: plain, spine };
      // The back of his neck below the skull lives inside the suit's collar: drop it, so no nod
      // can swing it out into view.
      if (geo.index) {
        const src2 = Array.from(geo.index.array);
        const keep: number[] = [];
        const q = new Vector3();
        const hidden = (i: number) => {
          q.fromBufferAttribute(plain, i).applyMatrix4(meshWorld);
          return q.y < hmHead.y + 0.012 && q.z < hmHead.z + 0.01;
        };
        for (let t = 0; t < src2.length; t += 3) if (!(hidden(src2[t]) && hidden(src2[t + 1]) && hidden(src2[t + 2]))) keep.push(src2[t], src2[t + 1], src2[t + 2]);
        geo.setIndex(keep);
      }
    }
    if (geo.morphAttributes.position) {
      // The avatar's own targets keep their names (glTF stores them on the mesh); ours follow.
      const own = Object.entries(src.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1]).map(([k]) => k);
      const names = [...own, ...extra];
      m.morphTargetDictionary = Object.fromEntries(names.map((k, i) => [k, i]));
      m.morphTargetInfluences = names.map(() => 0);
    }
    bone.add(m);
    group.push(m);
    if (name === "Wolf3D_Head") head = m;
    if (name === "EyeLeft" || name === "EyeRight") {
      const c = (name === "EyeLeft" ? eyeL : eyeR).clone().applyMatrix4(meshWorld.clone().invert());
      eyes.push({ mesh: m, base: m.matrix.clone(), centre: c });
    }
  }

  // The suit without its head.
  const suits: { mesh: SkinnedMesh; full: BufferGeometry; open: BufferGeometry }[] = [];
  spider.traverse((o) => {
    const m = o as SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const inHead = new Set<number>();
    m.skeleton.bones.forEach((b, i) => {
      let p: Object3D | null = b;
      while (p) {
        if (p.name === "Head_017") {
          inHead.add(i);
          break;
        }
        p = p.parent;
      }
    });
    suits.push({ mesh: m, full: m.geometry, open: maskless(m, inHead) });
  });

  let on = false;
  const rot = new Matrix4();
  const euler = new Euler();
  const t1 = new Matrix4();
  const t2 = new Matrix4();
  const tmp = new Matrix4();
  const hW = new Vector3();
  const sW = new Vector3();
  const toMesh = new Matrix4();
  const api: Unmask = {
    ready: true,
    update() {
      const n = neck;
      if (!on || !n) return;
      // Into the head mesh's own space: (bone · mesh.matrix)⁻¹.
      toMesh.multiplyMatrices(bone.matrixWorld, n.mesh.matrix).invert();
      const a = n.attr;
      for (let j = 0; j < n.ids.length; j++) {
        hW.set(n.ph[j * 3], n.ph[j * 3 + 1], n.ph[j * 3 + 2]).applyMatrix4(bone.matrixWorld);
        sW.set(n.ps[j * 3], n.ps[j * 3 + 1], n.ps[j * 3 + 2]).applyMatrix4(n.spine.matrixWorld);
        hW.lerp(sW, 1 - n.ks[j]).applyMatrix4(toMesh);
        a.setXYZ(n.ids[j], hW.x, hW.y, hW.z);
      }
      a.needsUpdate = true;
    },
    set(v) {
      if (v === on) return;
      on = v;
      for (const m of group) m.visible = v;
      for (const s of suits) s.mesh.geometry = v ? s.open : s.full;
    },
    express(e) {
      if (!on) return;
      const set = (m: Mesh | null, key: string, k = 0) => {
        const i = m?.morphTargetDictionary?.[key];
        if (m?.morphTargetInfluences && i !== undefined) m.morphTargetInfluences[i] = Math.max(0, Math.min(1, k));
      };
      set(head, "browInnerUp", e.browInnerUp);
      set(head, "browDown", e.browDown);
      set(head, "lids", e.lids);
      set(head, "blink", e.blink);
      set(head, "frown", e.frown);
      for (const m of group) {
        set(m, "mouthOpen", e.mouthOpen);
        set(m, "mouthSmile", e.smile);
      }
      for (const eye of eyes) {
        rot.makeRotationFromEuler(euler.set(-(e.gazeY ?? 0), e.gazeX ?? 0, 0));
        t1.makeTranslation(eye.centre.x, eye.centre.y, eye.centre.z);
        t2.makeTranslation(-eye.centre.x, -eye.centre.y, -eye.centre.z);
        eye.mesh.matrix.copy(eye.base).multiply(tmp.copy(t1).multiply(rot).multiply(t2));
      }
    },
  };
  return api;
}
