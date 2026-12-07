import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group, Mesh, Object3D } from "three";
import { body, fx } from "./fx";
import type { HeroDef } from "./heroes";
import { toCharacterSpace, type Vec3 } from "./rig/math";
import { useHeroModel } from "./rig/model";
import { bodyTargets, type BodyTargets } from "./rig/posing";
import { aimArm, PERCH_SEAT, type SpiderPoseName, spiderTargets } from "./rig/spiderPoses";
import { isGroundRoll, rt, useGame } from "./state";
import { gestureArm, humanLayer, layerRight, ROLL_KIND, saluteArm } from "./human/humanPoses";
import { film } from "./film";
import { rideTargets } from "./rig/ridePose";
import { cars, isBike } from "./vehicles";
import { pad } from "./input";
import { opening } from "./landing";
import { chutePose, downPose, dropPose, LAND3_DROP, land3Pose } from "./human/scriptedPoses";
import { avatar, seq, seqTargets } from "./suitup/seq";
import { director } from "./stunts/director";
import { ctl } from "./motion/adapters";
import { attachUnmask, type Unmask } from "./rig/unmask";

const damp = (c: number, t: number, rate: number, dt: number) => c + (t - c) * (1 - Math.exp(-rate * dt));

function dampVec(c: Vec3, t: Vec3, rate: number, dt: number): Vec3 {
  const k = 1 - Math.exp(-rate * dt);
  const o: Vec3 = [c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k];
  const l = Math.hypot(o[0], o[1], o[2]) || 1;
  return [o[0] / l, o[1] / l, o[2] / l];
}

/** Eases every limb toward its target so poses blend instead of snapping. */
function dampTargets(c: BodyTargets | null, t: BodyTargets, dt: number, rate: number): BodyTargets {
  if (!c) return t;
  const arm = (a: BodyTargets["leftArm"], b: BodyTargets["leftArm"]) => ({ upper: dampVec(a.upper, b.upper, rate, dt), fore: dampVec(a.fore, b.fore, rate, dt), fingers: dampVec(a.fingers, b.fingers, rate, dt), palm: dampVec(a.palm, b.palm, rate, dt) });
  const leg = (a: BodyTargets["leftLeg"], b: BodyTargets["leftLeg"]) => ({ thigh: dampVec(a.thigh, b.thigh, rate, dt), shin: dampVec(a.shin, b.shin, rate, dt), toe: dampVec(a.toe, b.toe, rate, dt), sole: b.sole });
  return { leftArm: arm(c.leftArm, t.leftArm), rightArm: arm(c.rightArm, t.rightArm), leftLeg: leg(c.leftLeg, t.leftLeg), rightLeg: leg(c.rightLeg, t.rightLeg), lean: damp(c.lean, t.lean, rate, dt), hands: t.hands };
}

/** Wall run: how far the body tips towards the wall (rad). */
const WALLRUN_TILT = 0.95;

/** The avatar's smile morph (Ready Player Me heads carry "mouthSmile"). */
const smileMesh = new WeakMap<Object3D, { mesh: Mesh; index: number } | null>();
function setSmile(scene: Object3D, k: number) {
  let found = smileMesh.get(scene);
  if (found === undefined) {
    found = null;
    scene.traverse((o) => {
      const m = o as Mesh;
      const i = m.morphTargetDictionary?.mouthSmile;
      if (!found && i !== undefined && m.morphTargetInfluences) found = { mesh: m, index: i };
    });
    smileMesh.set(scene, found);
  }
  if (found?.mesh.morphTargetInfluences) found.mesh.morphTargetInfluences[found.index] = k;
}

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/** The selected hero's rigged model, posed procedurally from the gameplay state every frame. */
export function HeroAvatar({ hero }: { hero: HeroDef }) {
  const model = useHeroModel(hero);
  const root = useRef<Group>(null);
  const pivot = useRef<Group>(null);
  const tilt = useRef<Group>(null);
  const pose = useRef<BodyTargets | null>(null);
  const gait = useRef(0);
  const flight = useRef({ pitch: 0, roll: 0, lastYaw: rt.yaw, sink: 0 });
  // Spider-Man unmasked (film only): built once per model, the first time a shot asks.
  const unmask = useRef<Unmask | null>(null);
  const unmaskFor = useRef<Object3D | null>(null);
  useEffect(() => {
    unmask.current = null;
    unmaskFor.current = null;
  }, [model]);

  useFrame(({ clock }, rawDt) => {
    if (!model || !root.current || !pivot.current || !tilt.current) return;
    const dt = Math.min(rawDt, 0.05) * rt.timeScale;
    // In a car the hero is inside it; on a bike he rides it.
    const vehicle = rt.mode === "drive" && rt.car >= 0 ? cars[rt.car] : null;
    const riding = Boolean(vehicle && isBike(vehicle));
    root.current.visible = rt.mode !== "drive" || riding;
    root.current.position.copy(rt.pos);
    root.current.rotation.y = rt.yaw + Math.PI;
    pivot.current.position.y = riding ? 0.86 : model.feet * model.fit;
    pivot.current.position.z = riding ? -0.22 : 0;
    // A ground roll tucks low; a vault lifts the knees over.
    if ((hero.id === "human" || isGroundRoll()) && rt.stunt.t < 1 && rt.mode === "ground") pivot.current.position.y -= 0.5 * Math.sin(Math.PI * rt.stunt.t);
    // Three-point landings (the arrival's, and hard landings in play) and the perch sink the
    // pelvis; it rises smoothly as he stands.
    const landW = hero.id !== "human" && rt.mode === "ground" ? Math.min(1, rt.landing * 1.6) : 0;
    // Sitting on a ledge: the pelvis comes down to seat height above the roof.
    const seat = model.feet * model.fit - PERCH_SEAT * (hero.height / 1.8);
    // Down after a fatal fall: the pelvis is at the ground, the body flat.
    const down = hero.id === "human" && useGame.getState().fall === "down";
    const sink = down ? model.feet * model.fit - 0.14 : opening.pose === "land3" ? LAND3_DROP : rt.mode === "perch" ? seat : landW * LAND3_DROP;
    flight.current.sink = damp(flight.current.sink, sink, sink > flight.current.sink ? 40 : 3.5, Math.min(rawDt, 0.05));
    pivot.current.position.y -= flight.current.sink;

    const front: Vec3 = [-Math.sin(rt.yaw), 0, -Math.cos(rt.yaw)];
    const toChar = (x: number, y: number, z: number) => toCharacterSpace([x, y, z], [0, 1, 0], front);
    const hspeed = Math.hypot(rt.vel.x, rt.vel.z);
    const speed = rt.vel.length();

    let targets: BodyTargets;
    let head = { turn: 0, nod: 0, tilt: 0 };
    const human = hero.id === "human";
    const rolling = (human && rt.attackKind === ROLL_KIND && rt.stunt.t < 1) || isGroundRoll();
    let rate = 10;
    let pitch = 0;
    let roll = 0;

    const shoulder = rt.pos.y + 1.5;
    avatar.scene = model.scene;
    if (down) {
      targets = downPose();
      head = { turn: 1.15, nod: 0.1, tilt: 0 };
      rate = 26;
      pitch = Math.PI / 2;
    } else if (seq.active) {
      // A suit-up or suit-off: stand in the stance the suit is fitted to.
      targets = seqTargets(clock.elapsedTime);
      rate = 7;
    } else if (opening.pose) {
      // The arrival cinematic: feet-first drop, then the superhero landing.
      targets = opening.pose === "drop" ? dropPose(clock.elapsedTime) : opening.pose === "chute" ? chutePose(clock.elapsedTime) : land3Pose();
      rate = opening.pose === "land3" ? 40 : 8;
      if (opening.pose === "land3") head = { turn: 0, nod: -0.5 - Math.min(1, Math.max(0, opening.since - 0.9) / 0.8) * 0.45, tilt: 0 };
    } else if (riding && vehicle) {
      targets = rideTargets(Math.min(1, Math.abs(vehicle.speed) / 40), pad.move.x);
      rate = 12;
      // The root faces backwards relative to the bike's frame, so the bike's lean and pitch flip.
      pitch = -vehicle.pitch;
      roll = -vehicle.lean;
    } else if (hero.id === "ironman" && rt.mode === "fly") {
      const f = Math.min(1, Math.max(0, (speed - 5) / 22));
      const climbing = rt.vel.y / Math.max(1, speed);
      targets = bodyTargets({ flight: f, brake: 0, talk: 0, cheer: 0, hipsHands: 0, wave: 0, crouch: 0 }, clock.elapsedTime);
      if (rt.attackT < 0.35 && rt.attackKind === 0) {
        targets.rightArm = aimArm(toChar(rt.aimPoint.x - rt.pos.x, rt.aimPoint.y - shoulder, rt.aimPoint.z - rt.pos.z));
        rate = 18;
      }
      // Head-first at speed, nose following the climb; bank into turns.
      pitch = f * (1.35 - climbing * 0.9);
      const yawRate = Math.atan2(Math.sin(rt.yaw - flight.current.lastYaw), Math.cos(rt.yaw - flight.current.lastYaw)) / Math.max(dt, 1e-4);
      roll = Math.max(-0.9, Math.min(0.9, -yawRate * 0.18 * f));
    } else {
      const w: Partial<Record<SpiderPoseName, number>> = {};
      const input: Parameters<typeof spiderTargets>[0] = { weights: w, swingHand: "right" };
      if (rt.mode === "ground" || rt.mode === "drive") {
        const run = Math.min(1, hspeed / (hero.id === "ironman" ? 5 : 7));
        gait.current += (hspeed * dt) / (hero.id === "ironman" ? 1.8 : human ? (hspeed < 4.5 ? 1.45 : 2.3) : 2.6);
        input.phase = gait.current;
        if (run > 0.05) w.run = run;
        if (rt.landing > 0) {
          w.land = Math.min(1, rt.landing * 1.6);
          w.run = 0;
        }
        if (rolling) {
          w.tuck = 1;
          w.run = 0;
          rate = 16;
        }
      } else if (rt.mode === "swing") {
        w.swing = 1;
        // The arm that fired holds the web; the other is free for balance.
        input.swingHand = rt.webHand;
        const toAnchor = toChar(rt.anchor.x - rt.pos.x, rt.anchor.y - shoulder, rt.anchor.z - rt.pos.z);
        if (rt.webHand === "left") input.aimLeft = toAnchor;
        else input.aimRight = toAnchor;
        // Lean into the arc.
        pitch = Math.max(-0.6, Math.min(0.6, -rt.vel.y * 0.02));
        roll = Math.max(-0.5, Math.min(0.5, (rt.vel.x * Math.cos(rt.yaw) - rt.vel.z * Math.sin(rt.yaw)) * -0.02));
        // Device tilt: lean into the side he's steering to, tuck forward or pull back.
        roll -= ctl.lean * 0.3;
        pitch += ctl.tiltPitch * 0.3;
      } else if (rt.mode === "zip") {
        w.aimRight = 1;
        w.leap = 0.6;
        input.aimRight = toChar(rt.zipTarget.x - rt.pos.x, rt.zipTarget.y - shoulder, rt.zipTarget.z - rt.pos.z);
      } else if (rt.mode === "perch") {
        w.perch = 1;
        rate = 9;
        // A slow look around the skyline.
        head = { turn: Math.sin(clock.elapsedTime * 0.45) * 0.35, nod: -0.3, tilt: 0 };
      } else if (rt.mode === "wallrun") {
        // Running along the facade: the run cycle, body tipped so the feet are on the wall.
        w.run = 1;
        gait.current += (hspeed * dt) / 2.6;
        input.phase = gait.current;
        rate = 14;
        const wallRight = rt.wallNormal.x * Math.cos(rt.yaw) - rt.wallNormal.z * Math.sin(rt.yaw);
        roll = wallRight > 0 ? WALLRUN_TILT : -WALLRUN_TILT;
      } else if (rt.mode === "wall") {
        w.climb = 1;
        gait.current += (Math.abs(rt.vel.y) + hspeed) * dt * 0.45;
        input.phase = gait.current;
      } else {
        const flipping = rt.stunt.t < 1;
        // Off a ledge without a jump (or a long drop): a real fall, snapped in at once so he
        // never seems to walk on air. The human flails; the suited heroes spread into a dive.
        const offLedge = rt.jumps === 0 && rt.clock - rt.releasedAt > 1.2;
        const falling = !flipping && (offLedge || rt.vel.y < -14);
        if (flipping) w.tuck = 1;
        else if (falling && human) w.fall = 1;
        else if (falling && rt.vel.y < -3) w.skydive = 1;
        else w.leap = rt.vel.y < -6 ? 0.9 : 0.6;
        rate = flipping ? 16 : falling ? 18 : 10;
        if (falling && !human && rt.vel.y < -3) pitch = 0.9;
        if (rt.mode === "air" && hero.id === "spiderman") {
          // Tilt posture: forward dives head-first, back pulls up, sideways leans.
          pitch += ctl.tiltPitch > 0 ? ctl.tiltPitch * 0.75 : ctl.tiltPitch * 0.45;
          roll -= ctl.lean * 0.4;
        }
      }
      if (hero.id === "ironman" && rt.attackT < 0.35) {
        w.aimRight = 1;
        input.aimRight = toChar(rt.aimPoint.x - rt.pos.x, rt.aimPoint.y - shoulder, rt.aimPoint.z - rt.pos.z);
      }
      targets = spiderTargets(input, clock.elapsedTime);
      if (human) {
        // Swagger: hands in pockets while idle or strolling; signature moves on the right hand.
        const pockets = rt.mode === "ground" && !rolling && rt.landing <= 0 ? Math.max(0, Math.min(1, (5 - hspeed) / 1.5)) : 0;
        const layered = humanLayer(targets, pockets, rt.mode === "ground" || rt.mode === "drive" ? { kind: rt.attackKind, t: rt.attackT } : null);
        targets = layered.targets;
        head = layered.head;
      }
    }

    // Film mode (trailer takes): the shot's pose and orientation.
    const fp = film.pose;
    if (fp) {
      targets = fp.targets
        ? fp.targets
        : fp.iron
        ? bodyTargets({ flight: 0, brake: 0, talk: 0, cheer: 0, hipsHands: 0, wave: 0, crouch: 0, ...fp.iron }, clock.elapsedTime)
        : spiderTargets({ weights: fp.weights ?? {}, swingHand: "right", phase: fp.phase }, clock.elapsedTime);
      if (fp.pockets) targets = humanLayer(targets, fp.pockets, null).targets;
      if (fp.likeThis !== undefined) {
        const g = gestureArm(0, fp.likeThis);
        targets = { ...targets, rightArm: g.arm, hands: { left: targets.hands?.left ?? g.hand, right: g.hand } };
        head = g.head;
      }
      if (fp.head) head = fp.head;
      pitch = fp.pitch ?? 0;
      roll = fp.roll ?? 0;
      rate = fp.rate ?? 12;
      if (fp.sink) pivot.current.position.y -= fp.sink;
    }

    // Film mode, layered over his own walk: the salute, a glance at the lens, the smile.
    if (human && film.salute !== null) {
      const s = saluteArm(film.salute);
      targets = layerRight(targets, s.arm, s.hand, s.w);
      rate = Math.max(rate, 14);
    }
    if (film.look) head = film.look;
    if (human) setSmile(model.scene, film.smile);
    if (hero.id === "spiderman" && (film.unmask || unmask.current)) {
      if (unmaskFor.current !== model.scene) {
        const scene = model.scene;
        unmaskFor.current = scene;
        attachUnmask(scene)
          .then((u) => {
            if (unmaskFor.current === scene) unmask.current = u;
          })
          .catch((e) => console.error("unmask failed", e));
      }
      unmask.current?.set(film.unmask);
      if (film.face) unmask.current?.express(film.face);
    }

    // Whole-body stunts around the pelvis.
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (rt.stunt.t < 1) {
      const e = easeInOut(rt.stunt.t) * Math.PI * 2;
      if (rt.stunt.kind === 4) sx = 0; // vault: no flip
      else if (rt.stunt.kind === 0) sx = e;
      else if (rt.stunt.kind === 1) sx = -e;
      else if (rt.stunt.kind === 2) sy = e;
      else sz = e;
    }
    flight.current.pitch = down || fp?.snap ? pitch : damp(flight.current.pitch, pitch, 5, dt);
    flight.current.roll = fp?.snap ? roll : damp(flight.current.roll, roll, 4, dt);
    flight.current.lastYaw = rt.yaw;
    tilt.current.rotation.set(flight.current.pitch + sx, sy, flight.current.roll + sz, "YXZ");

    pose.current = dampTargets(pose.current, targets, dt, rate);
    model.rig.apply(pose.current, { turn: head.turn, nod: hero.id === "ironman" && rt.mode === "fly" ? -flight.current.pitch * 0.5 : head.nod, tilt: head.tilt });

    // Publish hand/chest/thruster positions for effects.
    root.current.updateMatrixWorld(true);
    model.rig.worldPosition("RightHand", body.rightHand);
    model.rig.worldPosition("LeftHand", body.leftHand);
    model.rig.worldPosition("Spine2", body.chest);
    model.rig.worldPosition("Head", body.head);
    if (hero.id === "spiderman") unmask.current?.update();
    body.pelvis = model.feet * model.fit;
    if (hero.id === "ironman") {
      const t = model.rig.thrusters();
      [t.leftHand, t.rightHand, t.leftFoot, t.rightFoot].forEach((a, i) => {
        body.thrusters[i].copy(a.position);
        body.thrustDirs[i].copy(a.direction);
      });
    }
    body.ready = true;
    // The boost shot flares the repulsors.
    fx.thrust = hero.id === "ironman" ? (rt.mode === "fly" ? 0.6 + Math.min(1.2, speed / 40) + director.thrust * 0.9 : 0) : 0;
  });

  if (!model) return null;
  const { fit, pelvis } = model;
  return (
    <group ref={root}>
      <group ref={pivot}>
        <group ref={tilt}>
          <group scale={fit} position={[-pelvis.x * fit, -pelvis.y * fit, -pelvis.z * fit]}>
            <primitive object={model.scene} dispose={null} />
          </group>
        </group>
      </group>
    </group>
  );
}
