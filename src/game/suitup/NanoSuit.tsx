import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, Color, type Group, type Mesh, MeshBasicMaterial, Vector3 } from "three";
import { mask as nano, MaskSlot, maskScene } from "./avatarMask";
import { useDispose } from "@/world/scene/useDispose";
import { body } from "../fx";
import { HEROES } from "../heroes";
import { useHeroModel } from "../rig/model";
import { rt } from "../state";
import { avatar, NANO_OFF, nanoTimes, seq, seqTargets } from "./seq";

/**
 * The nanotech suit-up: Kamalan taps the emblem on his chest and the suit flows out from it
 * over his body, a glowing front of nanites eating across the clothes; on the way off it
 * flows back into the emblem. Done with a distance mask from the chest: inside the radius
 * the suit shows and the clothes are hidden, with a bright seam at the edge.
 */

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/** The suit's radius from the emblem at time t. */
function radius() {
  const t = seq.t;
  const NANO = nanoTimes();
  // Past the end of the spread it keeps growing, so the glowing front leaves the feet.
  if (seq.kind === "nano-on" || seq.kind === "nano-catch") return NANO.radius * ease((t - NANO.spreadFrom) / (NANO.spreadTo - NANO.spreadFrom)) + (t >= NANO.spreadFrom ? 0.04 : 0) + Math.max(0, t - NANO.spreadTo) * 1.5;
  return NANO.radius * (1 - ease((t - NANO_OFF.from) / (NANO_OFF.to - NANO_OFF.from)));
}

export function NanoSuit() {
  const model = useHeroModel(HEROES.spiderman);
  const root = useRef<Group>(null);
  const emblem = useRef<Mesh>(null);
  const [skin] = useState(() => new MaskSlot());
  const emblemMat = useMemo(() => new MeshBasicMaterial({ color: new Color("#9fd4ff").multiplyScalar(2.4), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  useDispose(emblemMat);

  useEffect(() => {
    if (!model) return;
    seq.nanoReady = true;
    const restore = maskScene(model.scene, "suit");
    return () => {
      restore();
      seq.nanoReady = false;
    };
  }, [model]);

  // Unmask Kamalan's clothes when the cinematic ends.
  useEffect(() => () => skin.clear(), [skin]);

  useFrame(({ clock }, dt) => {
    nano.uNanoT.value += dt;
    // Mask whichever avatar is live (it changes when the hero swaps).
    skin.set(avatar.scene, "skin");
    const r = radius();
    nano.uNanoR.value = r;
    nano.uNanoC.value.copy(body.chest).addScaledVector(new Vector3(-Math.sin(rt.yaw), 0, -Math.cos(rt.yaw)), 0.1);
    if (emblem.current) {
      const t = seq.t;
      const on = seq.kind === "nano-on" || seq.kind === "nano-catch";
      const NANO = nanoTimes();
      const pulse = on ? Math.max(0, Math.min(1, (t - NANO.tap) / 0.2)) * (1 - Math.max(0, Math.min(1, (t - NANO.spreadFrom - 0.4) / 0.5))) : Math.max(0, Math.min(1, (t - NANO_OFF.to + 0.4) / 0.3)) * (1 - Math.max(0, Math.min(1, (t - NANO_OFF.to) / 0.6)));
      emblem.current.visible = pulse > 0.01;
      emblem.current.position.copy(nano.uNanoC.value);
      emblem.current.rotation.set(0, rt.yaw, 0);
      emblem.current.scale.setScalar(0.08 + pulse * 0.05 + Math.sin(t * 30) * 0.008);
      (emblem.current.material as MeshBasicMaterial).opacity = pulse;
    }
    if (!model || !root.current) return;
    // Exactly where (and posed exactly like) the avatar.
    root.current.position.copy(rt.pos);
    root.current.rotation.y = rt.yaw + Math.PI;
    model.rig.apply(seqTargets(clock.elapsedTime), { turn: 0, nod: 0, tilt: 0 });
    root.current.visible = r > 0.001;
  });

  return (
    <>
      {model && (
        <group ref={root}>
          <group position-y={model.feet * model.fit}>
            <group scale={model.fit} position={[-model.pelvis.x * model.fit, -model.pelvis.y * model.fit, -model.pelvis.z * model.fit]}>
              <primitive object={model.scene} dispose={null} />
            </group>
          </group>
        </group>
      )}
      <mesh ref={emblem} material={emblemMat} visible={false}>
        <circleGeometry args={[1, 6]} />
      </mesh>
    </>
  );
}
