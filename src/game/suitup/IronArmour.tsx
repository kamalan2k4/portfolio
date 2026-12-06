import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  type Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  type PointLight,
  type Points,
  PointsMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { useDispose } from "@/world/scene/useDispose";
import { HEROES } from "../heroes";
import { suitStance } from "../human/scriptedPoses";
import { fitModel, type HeroModel, loadGltf } from "../rig/model";
import { mixamoKey } from "../rig/mixamoRig";
import { rt, useGame } from "../state";
import { CHAMBER_LABELS, CHAMBERS, DECK_Y, HALL, MARK, MARK_INDEX, PAD_H } from "./bay";
import { DOOR } from "../city/starkDoor";
import { type ArmourPiece, disposePieces, separateArmour } from "./separate";
import { avatar, dockPose, IRON, IRON_CATCH, IRON_OFF, seq } from "./seq";
import { DOCK, groupOffAt, handOff, tipAt, UNITS, unitOf } from "./dock";
import { gantry } from "./Gantry";
import { mask, MaskSlot } from "./avatarMask";
import { diag, trail } from "../debug/diag";

/**
 * The Mark 85 as separate armour components. They stand assembled in the Stark Tower bay
 * (at "home"), and during the suit-up they separate, launch, fly across the city to
 * Kamalan and lock on in order; during the suit-off they fly back.
 *
 * Targets come from a hidden Iron Man rig posed exactly like Kamalan (the suit stance) at
 * his live position: each piece's target is its bone's world matrix.
 */

const IRON_DEF = HEROES.ironman;
/** Kamalan's body is hidden below this height (m above his feet) once groups 0..g are on. */
const CLIP_BANDS = [0.2, 0.86, 1.02, 1.12, 1.55, 2.4];

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,220,160,0.8)");
  grad.addColorStop(1, "rgba(255,140,40,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

type Live = {
  pieces: ArmourPiece[];
  /** Bone in the target rig for each piece. */
  bones: Object3D[];
  home: { p: Vector3; q: Quaternion; s: Vector3 }[];
  /** Outward direction of each piece from the suit's centre (home, world). */
  dir: Vector3[];
  axis: Vector3[];
  rig: HeroModel;
  root: Group;
  pivot: Group;
  inner: Group;
  /** Docking: each piece's unit (one robotic arm each), and its pose when the arm took it. */
  unit: number[];
  heldP: Vector3[];
  heldQ: Quaternion[];
  snapped: boolean[];
};

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Places the rig like the avatar (feet on the ground at `pos`, facing `yaw`) in the suit stance
 *  (or, while docking, the same walking stance Kamalan uses). */
function poseRig(l: Live, x: number, y: number, z: number, yaw: number, t: number) {
  l.root.position.set(x, y, z);
  l.root.rotation.y = yaw + Math.PI;
  l.root.updateMatrixWorld(true);
  l.rig.rig.apply(seq.active && seq.kind === "iron-dock" ? dockPose(t) : suitStance(t), { turn: 0, nod: 0, tilt: 0 });
  l.root.updateMatrixWorld(true);
}

function build(scene: Object3D): Live {
  // One copy in its rest pose is cut into pieces; another is the rig that gives the targets.
  const rest = cloneSkinned(scene);
  const pieces = separateArmour(rest);
  const rigScene = cloneSkinned(scene);
  const rig = fitModel(rigScene, IRON_DEF);
  const root = new Group();
  const pivot = new Group();
  const inner = new Group();
  pivot.position.y = rig.feet * rig.fit;
  inner.scale.setScalar(rig.fit);
  inner.position.set(-rig.pelvis.x * rig.fit, -rig.pelvis.y * rig.fit, -rig.pelvis.z * rig.fit);
  root.add(pivot);
  pivot.add(inner);
  inner.add(rigScene);
  const byKey = new Map<string, Object3D>();
  rigScene.traverse((o) => {
    if ((o as { isBone?: boolean }).isBone && !byKey.has(mixamoKey(o.name))) byKey.set(mixamoKey(o.name), o);
  });
  const bones = pieces.map((p) => byKey.get(mixamoKey(p.bone.name))!);
  const l: Live = { pieces, bones, home: [], dir: [], axis: [], rig, root, pivot, inner, unit: [], heldP: [], heldQ: [], snapped: [] };
  // Home: standing in the Mark 85 chamber, facing out of the hall (south, +Z).
  poseRig(l, MARK.x, DECK_Y + PAD_H, MARK.z, Math.PI, 0);
  const m = new Matrix4();
  const centre = new Vector3(MARK.x, DECK_Y + 1.1, MARK.z);
  pieces.forEach((p, i) => {
    m.copy(bones[i].matrixWorld);
    const h = { p: new Vector3(), q: new Quaternion(), s: new Vector3() };
    m.decompose(h.p, h.q, h.s);
    l.home.push(h);
    const c = p.centre.clone().applyMatrix4(m);
    const d = c.sub(centre);
    d.y *= 0.4;
    l.dir.push(d.lengthSq() > 1e-6 ? d.normalize() : new Vector3(0, 0, 1));
    l.axis.push(new Vector3(Math.sin(i * 2.3), Math.cos(i * 1.7), Math.sin(i * 0.9 + 1)).normalize());
    // His side of the body: at home he faces +Z, so his right is -X.
    const side = Math.abs(c.x) < 0.06 ? 0 : -Math.sign(c.x);
    const u = unitOf(p.group, side);
    l.unit.push(u >= 0 ? u : unitOf(p.group, 0) >= 0 ? unitOf(p.group, 0) : 0);
    l.heldP.push(new Vector3());
    l.heldQ.push(new Quaternion());
    l.snapped.push(false);
    p.object.matrixAutoUpdate = false;
  });
  return l;
}

// Scratch.
const tm = new Matrix4();
const tp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c1 = new Vector3();
const c2 = new Vector3();
const q1 = new Quaternion();
const spin = new Quaternion();
const out = new Vector3();
const oq = new Quaternion();
const UP = new Vector3(0, 1, 0);

function bezier(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, u: number, o: Vector3) {
  const k = 1 - u;
  return o
    .copy(p0)
    .multiplyScalar(k * k * k)
    .addScaledVector(p1, 3 * k * k * u)
    .addScaledVector(p2, 3 * k * u * u)
    .addScaledVector(p3, u * u * u);
}

/** Launch apex for a piece: straight up out of the roof, fanned out a little. */
function apex(l: Live, i: number, o: Vector3) {
  return o.copy(l.home[i].p).addScaledVector(l.dir[i], 4).addScaledVector(UP, 30 + (i % 4) * 3);
}

/** Where each piece is in the suit-up at time t. Returns false to hide it. */
function suitUpPose(l: Live, i: number, t: number): boolean {
  const p = l.pieces[i];
  const h = l.home[i];
  const g = p.group;
  if (t < IRON.separate) {
    out.copy(h.p);
    oq.copy(h.q);
    return true;
  }
  // Exploded view in the chamber.
  const e = ease((t - IRON.separate) / 1.1);
  const tl = IRON.launch + g * 0.12 + (i % 3) * 0.04;
  if (t < tl) {
    out.copy(h.p).addScaledVector(l.dir[i], 0.35 * e).addScaledVector(UP, 0.12 * e * (g - 2.5) * 0.3);
    oq.copy(h.q);
    return true;
  }
  const flightFrom = tl + 1.1;
  const lock = IRON.lockAt(g);
  const snapFrom = lock - 0.42;
  spin.setFromAxisAngle(l.axis[i], (t - tl) * 5);
  if (t < flightFrom) {
    const u = (t - tl) / 1.1;
    a.copy(h.p).addScaledVector(l.dir[i], 0.35);
    apex(l, i, b);
    out.lerpVectors(a, b, u * u);
    oq.copy(h.q).multiply(q1.setFromAxisAngle(l.axis[i], u * u * 3));
    return true;
  }
  // Target: the bone on the posed rig at Kamalan.
  tm.copy(l.bones[i].matrixWorld);
  tm.decompose(tp, tq, ts);
  if (t < snapFrom) {
    const u = ease((t - flightFrom) / (snapFrom - flightFrom));
    apex(l, i, a);
    b.copy(tp).addScaledVector(l.dir[i].clone().applyAxisAngle(UP, rt.yaw), 2.4).addScaledVector(UP, 1.6 + g * 0.2);
    const dist = a.distanceTo(b);
    const lift = Math.min(140, Math.max(12, dist * 0.35));
    c1.copy(a).addScaledVector(UP, lift);
    c2.copy(b).addScaledVector(UP, lift * 0.7);
    bezier(a, c1, c2, b, u, out);
    oq.copy(h.q).multiply(spin);
    return true;
  }
  if (t < lock) {
    const u = (t - snapFrom) / 0.42;
    b.copy(tp).addScaledVector(l.dir[i].clone().applyAxisAngle(UP, rt.yaw), 2.4).addScaledVector(UP, 1.6 + g * 0.2);
    out.lerpVectors(b, tp, easeOut(u));
    oq.copy(h.q).multiply(spin).slerp(tq, easeOut(u * 1.15));
    return true;
  }
  out.copy(tp);
  oq.copy(tq);
  return t < IRON.complete + 0.35;
}

/**
 * The mid-air catch: every piece is already streaking in from the tower when it starts; each
 * curves in to a point off his body and snaps onto its bone, boots first, helmet last.
 */
function catchPose(l: Live, i: number, t: number): boolean {
  const g = l.pieces[i].group;
  const lock = IRON_CATCH.lockAt(g);
  const snapFrom = lock - 0.38;
  tm.copy(l.bones[i].matrixWorld);
  tm.decompose(tp, tq, ts);
  const dir = l.dir[i].clone().applyAxisAngle(UP, rt.yaw);
  b.copy(tp).addScaledVector(dir, 2.4).addScaledVector(UP, 1.2 + g * 0.2);
  spin.setFromAxisAngle(l.axis[i], t * 6);
  if (t < snapFrom) {
    // From the tower's side of the sky: spread out, higher for the upper groups.
    toTower.set(MARK.x - rt.pos.x, 0, MARK.z - rt.pos.z).normalize();
    a.copy(rt.pos).addScaledVector(toTower, 70 + (i % 5) * 4).addScaledVector(dir, 8).addScaledVector(UP, 26 + g * 3);
    const u = ease(Math.min(1, t / snapFrom) * 0.85 + 0.15);
    c1.copy(a).addScaledVector(UP, -6);
    c2.copy(b).addScaledVector(toTower, 10).addScaledVector(UP, 4);
    bezier(a, c1, c2, b, u, out);
    oq.copy(l.home[i].q).multiply(spin);
    return true;
  }
  if (t < lock) {
    const u = (t - snapFrom) / 0.38;
    out.lerpVectors(b, tp, easeOut(u));
    oq.copy(l.home[i].q).multiply(spin).slerp(tq, easeOut(u * 1.15));
    return true;
  }
  out.copy(tp);
  oq.copy(tq);
  return t < IRON_CATCH.complete + 0.35;
}
const toTower = new Vector3();

/** Where each piece is in the suit-off: detach helmet first, pop off, fly home. */
function suitOffPose(l: Live, i: number, t: number): boolean {
  const g = l.pieces[i].group;
  tm.copy(l.bones[i].matrixWorld);
  tm.decompose(tp, tq, ts);
  const r = IRON_OFF.releaseAt(g) + (i % 2) * 0.05;
  if (t < r) {
    out.copy(tp);
    oq.copy(tq);
    return true;
  }
  const u = t - r;
  const d = l.dir[i].clone().applyAxisAngle(UP, rt.yaw);
  spin.setFromAxisAngle(l.axis[i], u * 6);
  if (u < 0.45) {
    out.copy(tp).addScaledVector(d, easeOut(u / 0.45) * 0.7).addScaledVector(UP, easeOut(u / 0.45) * 0.4);
    oq.copy(tq).slerp(q1.copy(tq).multiply(spin), u / 0.45);
    return true;
  }
  const v = u - 0.45;
  if (v > 2.2) return false;
  // Up and away toward the tower.
  a.copy(tp).addScaledVector(d, 0.7).addScaledVector(UP, 0.4);
  b.set(MARK.x, DECK_Y + 40, MARK.z).sub(a).setY(0);
  const far = Math.min(1, v / 2.2);
  out.copy(a).addScaledVector(UP, v * v * 26 + v * 6).addScaledVector(b, far * far * 0.25);
  oq.copy(tq).multiply(spin);
  return true;
}

/**
 * Where each piece is while docking: on his body until its unit's arm takes it, then carried in
 * the gripper out to the ring, then flown into chamber 03 (down through the roof slot) where
 * it settles into the stored suit.
 */
const dockTip = new Vector3();
const dockHand = new Vector3();
function dockPieceAt(l: Live, i: number, t: number): boolean {
  const ui = l.unit[i];
  const u = UNITS[ui];
  const h = l.home[i];
  tm.copy(l.bones[i].matrixWorld);
  tm.decompose(tp, tq, ts);
  if (t < u.at) {
    l.snapped[i] = false;
    out.copy(tp);
    oq.copy(tq);
    return true;
  }
  if (!l.snapped[i]) {
    // The moment the gripper closes: remember the piece's pose (and the unit's centre).
    l.snapped[i] = true;
    l.heldP[i].copy(tp);
    l.heldQ[i].copy(tq);
  }
  const held = gantry.held[ui];
  const drawEnd = u.at + DOCK.draw;
  if (t < drawEnd) {
    tipAt(u, t, gantry.grip[ui], held, dockTip);
    out.copy(l.heldP[i]).add(dockTip).sub(held);
    oq.copy(l.heldQ[i]);
    return true;
  }
  // Transport flight to the chamber, then settle into the stored pose.
  handOff(u, dockHand);
  a.copy(l.heldP[i]).add(dockHand).sub(held);
  const k = Math.min(1, (t - drawEnd) / DOCK.flight);
  const e = ease(k);
  c1.copy(a).addScaledVector(UP, 4.5);
  c2.copy(h.p).addScaledVector(UP, 6.5);
  bezier(a, c1, c2, h.p, e, out);
  oq.copy(l.heldQ[i]).slerp(h.q, ease(Math.min(1, k * 1.25)));
  return true;
}

function labelTexture(text: string, accent: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(4,10,18,0.55)";
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = accent;
  g.lineWidth = 4;
  g.strokeRect(6, 6, 500, 116);
  g.fillStyle = accent;
  g.font = "bold 52px ui-monospace, Menlo, monospace";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 66);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The glass hall and its five chambers. */
function ArmourBay({ deployed }: { deployed: boolean }) {
  const tube = useRef<Mesh>(null);
  const light = useRef<PointLight>(null);
  const markRing = useRef<Mesh>(null);
  const kit = useMemo(() => {
    const glass = new MeshStandardMaterial({ color: "#a8dcff", transparent: true, opacity: 0.1, metalness: 0.9, roughness: 0.04, depthWrite: false, side: DoubleSide });
    const tubeGlass = new MeshStandardMaterial({ color: "#d6f0ff", transparent: true, opacity: 0.07, metalness: 0.3, roughness: 0.02, depthWrite: false, side: DoubleSide });
    const frame = new MeshStandardMaterial({ color: "#2a3038", metalness: 0.85, roughness: 0.35 });
    const floor = new MeshStandardMaterial({ color: "#151a20", metalness: 0.6, roughness: 0.45 });
    const strip = new MeshBasicMaterial({ color: new Color("#9fe8ff").multiplyScalar(1.6), toneMapped: false });
    const gold = new MeshBasicMaterial({ color: new Color("#ffcf6a").multiplyScalar(2), toneMapped: false, transparent: true });
    const labels = CHAMBER_LABELS.map((s, i) => labelTexture(i === MARK_INDEX ? "MARK 85 · READY" : s, i === MARK_INDEX ? "#ffd27a" : "#8fb3c9"));
    const deployedLabel = labelTexture("MARK 85 · DEPLOYED", "#ff8a6a");
    const sign = labelTexture("STARK ARMOUR BAY", "#bfefff");
    const labelMats = labels.map((map) => new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    const deployedMat = new MeshBasicMaterial({ map: deployedLabel, transparent: true, depthWrite: false, toneMapped: false });
    const signMat = new MeshBasicMaterial({ map: sign, transparent: true, depthWrite: false, toneMapped: false });
    return { glass, tubeGlass, frame, floor, strip, gold, labels, labelMats, deployedLabel, deployedMat, sign, signMat };
  }, []);
  useDispose(kit.glass, kit.tubeGlass, kit.frame, kit.floor, kit.strip, kit.gold, ...kit.labels, ...kit.labelMats, kit.deployedLabel, kit.deployedMat, kit.sign, kit.signMat);

  useFrame(() => {
    const on = seq.active && seq.kind === "iron-on";
    const docking = seq.active && seq.kind === "iron-dock";
    const t = on ? seq.t : 0;
    // Activation: the Mark 85 chamber glass rises into its cap; gold light floods the bay.
    // Docking: it opens for the returning pieces and closes behind the last one.
    const lift = on ? ease((t - IRON.atBay - 0.6) / 1.6) : docking ? ease((seq.t - DOCK.tubeUp) / 1.2) * (1 - ease((seq.t - DOCK.stored) / 1.0)) : 0;
    if (tube.current) tube.current.position.y = DECK_Y + PAD_H + 1.3 + lift * 2.35;
    const glow = on ? clamp01((t - IRON.atBay) / 0.8) * (t > IRON.cut + 1 ? 0.4 : 1) : 0;
    if (light.current) light.current.intensity = 2 + glow * 26;
    if (markRing.current) (markRing.current.material as MeshBasicMaterial).opacity = 0.35 + glow * 0.65;
  });

  const { x, z, w, d, h } = HALL;
  const y0 = DECK_Y;
  const back = z - d / 2;
  const doorN = DOOR.z - DOOR.w / 2;
  const doorS = DOOR.z + DOOR.w / 2;
  return (
    <group>
      {/* Floor and light strips. */}
      <mesh position={[x, y0 + 0.04, z]} material={kit.floor}>
        <boxGeometry args={[w, 0.08, d]} />
      </mesh>
      <mesh position={[x, y0 + 0.085, z + d / 2 - 0.15]} material={kit.strip}>
        <boxGeometry args={[w, 0.01, 0.06]} />
      </mesh>
      {/* Glass walls (back and sides) and the glass roof with an open launch slot. */}
      <mesh position={[x, y0 + h / 2, back]} material={kit.glass}>
        <planeGeometry args={[w, h]} />
      </mesh>
      <mesh position={[x - w / 2, y0 + h / 2, z]} rotation-y={Math.PI / 2} material={kit.glass}>
        <planeGeometry args={[d, h]} />
      </mesh>
      {/* East wall: glass either side of the door to the helipad ramp (city/starkDoor.ts), and over it. */}
      <mesh position={[x + w / 2, y0 + h / 2, (back + doorN) / 2]} rotation-y={Math.PI / 2} material={kit.glass}>
        <planeGeometry args={[doorN - back, h]} />
      </mesh>
      <mesh position={[x + w / 2, y0 + h / 2, (doorS + z + d / 2) / 2]} rotation-y={Math.PI / 2} material={kit.glass}>
        <planeGeometry args={[z + d / 2 - doorS, h]} />
      </mesh>
      <mesh position={[x + w / 2, y0 + DOOR.h + (h - DOOR.h) / 2, DOOR.z]} rotation-y={Math.PI / 2} material={kit.glass}>
        <planeGeometry args={[DOOR.w, h - DOOR.h]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`r${s}`} position={[x, y0 + h, z + s * (d / 4 + 0.5)]} rotation-x={-Math.PI / 2} material={kit.glass}>
          <planeGeometry args={[w, d / 2 - 1]} />
        </mesh>
      ))}
      {/* Frame: corner posts and roof beams. */}
      {[
        [x - w / 2, back],
        [x + w / 2, back],
        [x - w / 2, z + d / 2],
        [x + w / 2, z + d / 2],
      ].map(([px, pz], i) => (
        <mesh key={i} position={[px, y0 + h / 2, pz]} material={kit.frame}>
          <boxGeometry args={[0.16, h, 0.16]} />
        </mesh>
      ))}
      {[back, z - 1, z + 1, z + d / 2].map((bz, i) => (
        <mesh key={`b${i}`} position={[x, y0 + h, bz]} material={kit.frame}>
          <boxGeometry args={[w + 0.16, 0.14, 0.14]} />
        </mesh>
      ))}
      <mesh position={[x, y0 + h - 0.12, z + d / 2 + 0.01]} material={kit.strip}>
        <boxGeometry args={[w, 0.03, 0.03]} />
      </mesh>
      <mesh position={[x, y0 + h - 0.55, back + 0.02]} material={kit.signMat}>
        <planeGeometry args={[3.2, 0.8]} />
      </mesh>

      {CHAMBERS.map((ch, i) => {
        const mark = i === MARK_INDEX;
        return (
          <group key={i}>
            <mesh position={[ch.x, y0 + PAD_H / 2, ch.z]} material={kit.frame}>
              <cylinderGeometry args={[0.85, 0.92, PAD_H, 32]} />
            </mesh>
            <mesh ref={mark ? markRing : undefined} position={[ch.x, y0 + PAD_H + 0.005, ch.z]} rotation-x={-Math.PI / 2} material={mark ? kit.gold : kit.strip}>
              <ringGeometry args={[0.66, 0.72, 48]} />
            </mesh>
            {/* The glass tube (the Mark 85's slides up on activation). */}
            <mesh ref={mark ? tube : undefined} position={[ch.x, y0 + PAD_H + 1.3, ch.z]} material={kit.tubeGlass}>
              <cylinderGeometry args={[0.78, 0.78, 2.6, 36, 1, true]} />
            </mesh>
            {/* Cap with a downlight. */}
            <mesh position={[ch.x, y0 + h - 0.6, ch.z]} material={kit.frame}>
              <cylinderGeometry args={[0.9, 0.9, 0.3, 32]} />
            </mesh>
            <mesh position={[ch.x, y0 + h - 0.76, ch.z]} rotation-x={Math.PI / 2} material={mark ? kit.gold : kit.strip}>
              <circleGeometry args={[0.55, 32]} />
            </mesh>
            <mesh position={[ch.x, y0 + PAD_H + 0.02, ch.z + 1.02]} rotation-x={-0.9} material={mark && deployed ? kit.deployedMat : kit.labelMats[i]}>
              <planeGeometry args={[1.5, 0.375]} />
            </mesh>
          </group>
        );
      })}
      <pointLight ref={light} position={[MARK.x, y0 + 2.6, MARK.z + 1.2]} color="#ffd590" intensity={2} distance={9} decay={1.6} />
    </group>
  );
}

/** Lock flashes: a ring that snaps tight around each group as it locks on. */
const ringMat = () => new MeshBasicMaterial({ color: new Color("#ffd27a").multiplyScalar(2.2), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
const GROUP_HEIGHT = [0.12, 0.55, 0.98, 1.3, 1.15, 1.75];

function LockRings() {
  const rings = useRef<(Mesh | null)[]>([]);
  const mats = useMemo(() => Array.from({ length: 6 }, ringMat), []);
  useDispose(...mats);
  useFrame(() => {
    const on = seq.active && (seq.kind === "iron-on" || seq.kind === "iron-catch");
    for (let g = 0; g < 6; g++) {
      const r = rings.current[g];
      if (!r) continue;
      const u = on ? (seq.t - (seq.kind === "iron-catch" ? IRON_CATCH.lockAt(g) : IRON.lockAt(g))) / 0.5 : -1;
      r.visible = u >= 0 && u < 1;
      if (!r.visible) continue;
      r.position.set(rt.pos.x, rt.pos.y + GROUP_HEIGHT[g], rt.pos.z);
      r.scale.setScalar(1.6 - easeOut(u) * 1.1);
      (r.material as MeshBasicMaterial).opacity = (1 - u) * 0.9;
    }
  });
  return (
    <>
      {mats.map((m, g) => (
        <mesh
          key={g}
          ref={(el) => {
            rings.current[g] = el;
          }}
          rotation-x={-Math.PI / 2}
          material={m}
          visible={false}
        >
          <ringGeometry args={[0.5, 0.56, 48]} />
        </mesh>
      ))}
    </>
  );
}

export function IronArmour() {
  const [want, setWant] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const hero = useGame((s) => s.hero);
  const seqKind = useGame((s) => s.seq);
  const armour = useGame((s) => s.armour);
  const bay = useRef<Group>(null);
  const holder = useRef<Group>(null);
  const glows = useRef<Points>(null);
  const glowGeo = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(40 * 3), 3));
    return g;
  }, []);
  const glowMap = useMemo(() => glowTexture(), []);
  const glowMat = useMemo(() => new PointsMaterial({ map: glowMap, color: new Color("#ffc27a").multiplyScalar(1.6), size: 1.1, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), [glowMap]);
  useDispose(glowGeo, glowMat, glowMap);
  const [clip] = useState(() => new MaskSlot());
  useEffect(() => () => clip.clear(), [clip]);

  // Load and cut the armour once it's likely to be needed (near the tower, the selector open, or a suit-up).
  useEffect(() => {
    if (!want) return;
    let alive = true;
    let built: Live | null = null;
    loadGltf(IRON_DEF.model)
      .then((gltf) => {
        if (!alive) return;
        built = build(gltf.scene);
        setLive(built);
      })
      .catch((e) => console.error("armour failed to load", e));
    return () => {
      alive = false;
      if (built) disposePieces(built.pieces);
      setLive(null);
    };
  }, [want]);

  useEffect(() => {
    seq.ironReady = Boolean(live);
  }, [live]);

  useFrame(({ clock }) => {
    const g = useGame.getState();
    const near = Math.hypot(rt.pos.x - MARK.x, rt.pos.z - MARK.z) < 420;
    if (!want && (near || g.suitUi === "selector" || g.fall === "danger" || g.hero === "ironman" || (seq.active && seq.kind.startsWith("iron")))) setWant(true);
    if (bay.current) bay.current.visible = near || (seq.active && seq.kind.startsWith("iron"));
    if (!live || !holder.current) return;
    const ironSeq = seq.active && seq.kind.startsWith("iron");
    const catching = ironSeq && seq.kind === "iron-catch";
    const t = seq.t;
    // Keep Kamalan inside the armour: hide his body below the highest group that's on.
    if (ironSeq && g.hero === "human") {
      clip.set(avatar.scene, "clip");
      let top = -1;
      if (seq.kind === "iron-on" || catching) top = seq.locked - 1;
      else if (seq.kind === "iron-dock") for (let k = 0; k < 6; k++) if (t < groupOffAt(k)) top = k;
      else for (let k = 0; k < 6; k++) if (t < IRON_OFF.releaseAt(k)) top = k;
      const goal = top >= 0 ? CLIP_BANDS[top] : 0;
      mask.uClipH.value += (goal - mask.uClipH.value) * (goal > mask.uClipH.value ? (seq.kind === "iron-on" || catching ? 0.35 : 1) : 0.12);
      mask.uClipBase.value = rt.pos.y;
      // Docking is filmed up close: the cut line only glows faintly there.
      mask.uClipGlow.value = seq.kind === "iron-dock" ? 0.12 : 1;
    } else {
      clip.clear();
      mask.uClipH.value = (seq.kind === "iron-off" || seq.kind === "iron-dock") && ironSeq ? 2.4 : 0;
    }
    // Pose the target rig at Kamalan whenever the pieces need targets.
    if (ironSeq && (seq.kind !== "iron-on" || t >= IRON.launch)) poseRig(live, rt.pos.x, rt.pos.y, rt.pos.z, rt.yaw, clock.elapsedTime);
    // Docking: publish each unit's centre on his body for the arms to reach (and freeze it at
    // the release for the gripper).
    const docking = ironSeq && seq.kind === "iron-dock";
    if (docking) {
      for (let k = 0; k < UNITS.length; k++) {
        if (t < UNITS[k].at) gantry.grip[k].set(0, 0, 0);
      }
      const counts = UNITS.map(() => 0);
      live.pieces.forEach((p, i) => {
        const k = live.unit[i];
        if (t >= UNITS[k].at) return;
        tm.copy(live.bones[i].matrixWorld);
        gantry.grip[k].add(b.copy(p.centre).applyMatrix4(tm));
        counts[k]++;
      });
      UNITS.forEach((u, k) => {
        if (t < u.at && counts[k] > 0) {
          gantry.grip[k].divideScalar(counts[k]);
          gantry.known[k] = true;
          gantry.held[k].copy(gantry.grip[k]);
        }
      });
    }
    const pos = glowGeo.getAttribute("position") as BufferAttribute;
    let glowing = 0;
    live.pieces.forEach((p, i) => {
      let shown: boolean;
      if (ironSeq && seq.kind === "iron-on") shown = suitUpPose(live, i, t);
      else if (catching) shown = catchPose(live, i, t);
      else if (docking) shown = dockPieceAt(live, i, t);
      else if (ironSeq) shown = suitOffPose(live, i, t);
      else {
        // At rest in the bay, unless the suit is being worn.
        shown = g.hero !== "ironman";
        out.copy(live.home[i].p);
        oq.copy(live.home[i].q);
      }
      p.object.visible = shown && (ironSeq || Boolean(bay.current?.visible));
      if (!shown) return;
      p.object.matrix.compose(out, oq, live.home[i].s);
      p.object.matrixWorldNeedsUpdate = true;
      // Thruster glow on pieces in flight.
      const flying = ironSeq && (catching ? t < IRON_CATCH.lockAt(p.group) - 0.1 : seq.kind === "iron-on" ? t > IRON.launch && t < IRON.lockAt(p.group) - 0.1 : docking ? t > UNITS[live.unit[i]].at + DOCK.draw && t < UNITS[live.unit[i]].at + DOCK.draw + DOCK.flight - 0.2 : t > IRON_OFF.releaseAt(p.group) + 0.3);
      if (flying && glowing < 40) {
        b.copy(p.centre).applyMatrix4(p.object.matrix);
        pos.setXYZ(glowing++, b.x, b.y, b.z);
      }
      if (flying && diag.on && diag.show.armour) trail(i, b.copy(p.centre).applyMatrix4(p.object.matrix));
    });
    pos.needsUpdate = true;
    glowGeo.setDrawRange(0, glowing);
    if (glows.current) glows.current.visible = glowing > 0;
  });

  return (
    <>
      <group ref={bay}>
        <ArmourBay deployed={armour === "deployed" || (hero === "ironman" && seqKind !== "iron-off" && seqKind !== "iron-dock")} />
      </group>
      <group ref={holder}>
        {live?.pieces.map((p) => (
          <primitive key={p.name} object={p.object} dispose={null} />
        ))}
      </group>
      <points ref={glows} geometry={glowGeo} material={glowMat} frustumCulled={false} visible={false} />
      <LockRings />
    </>
  );
}

