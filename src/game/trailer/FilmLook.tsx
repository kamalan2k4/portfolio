"use client";

import { useFrame } from "@react-three/fiber";
import { Bloom, BrightnessContrast, DepthOfField, EffectComposer, HueSaturation, Noise, Vignette } from "@react-three/postprocessing";
import type { DepthOfFieldEffect } from "postprocessing";
import { BlendFunction } from "postprocessing";
import { useRef, useState } from "react";
import { BoxGeometry, Color, DirectionalLight, type Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, Vector3 } from "three";
import { NIGHT, SKY } from "../city/palette";
import { film } from "../film";
import { body } from "../fx";

/**
 * The look of a trailer take (film.grade), and its props. Inert unless a director sets it.
 *
 * "blue-hour": the night city re-lit as the last of the dusk — a deep blue-grey sky with a faint
 * warm band low down, a cool blue haze, soft cool key light; the windows and amber street lamps
 * stay warm. In post: depth of field focused on his face, restrained bloom, a muted grade and
 * fine grain. Everything is put back when the grade is cleared.
 */

const BLUE_HOUR = {
  zenith: new Color("#22365e"),
  horizon: new Color("#7486aa"),
  glow: new Color("#d49a74"),
  fog: new Color("#4a5677"),
  hemiSky: new Color("#97a6cc"),
  hemiGround: new Color("#2a2a33"),
  moon: new Color("#b4c3e6"),
};
type Saved = { zenith: Color; horizon: Color; glow: Color; fog: Color | null; near: number; far: number; hemi: { sky: Color; ground: Color; i: number } | null; key: { c: Color; i: number } | null };

/** Re-lights the scene for the grade (sky, haze, ambient, key) while it's on. */
export function FilmGrade() {
  const saved = useRef<Saved | null>(null);
  const on = useRef(false);
  useFrame(({ scene }) => {
    const want = film.grade === "blue-hour";
    if (want === on.current) return;
    on.current = want;
    const fog = scene.fog as Fog | null;
    let hemi: HemisphereLight | null = null;
    let key: DirectionalLight | null = null;
    scene.traverse((o) => {
      if (!hemi && (o as HemisphereLight).isHemisphereLight) hemi = o as HemisphereLight;
      if (!key && (o as DirectionalLight).isDirectionalLight) key = o as DirectionalLight;
    });
    const h = hemi as HemisphereLight | null;
    const k = key as DirectionalLight | null;
    if (want) {
      saved.current = {
        zenith: NIGHT.zenith.clone(),
        horizon: NIGHT.horizon.clone(),
        glow: NIGHT.glow.clone(),
        fog: fog ? fog.color.clone() : null,
        near: fog?.near ?? 0,
        far: fog?.far ?? 0,
        hemi: h ? { sky: h.color.clone(), ground: h.groundColor.clone(), i: h.intensity } : null,
        key: k ? { c: k.color.clone(), i: k.intensity } : null,
      };
      NIGHT.zenith.copy(BLUE_HOUR.zenith);
      NIGHT.horizon.copy(BLUE_HOUR.horizon);
      NIGHT.glow.copy(BLUE_HOUR.glow);
      SKY.stars.value = 0.08;
      if (fog) {
        fog.color.copy(BLUE_HOUR.fog);
        fog.near = 40;
        fog.far = 620;
      }
      if (h) {
        h.color.copy(BLUE_HOUR.hemiSky);
        h.groundColor.copy(BLUE_HOUR.hemiGround);
        h.intensity = 1.15;
      }
      if (k) {
        k.color.copy(BLUE_HOUR.moon);
        k.intensity = 1.15;
      }
    } else if (saved.current) {
      const s = saved.current;
      NIGHT.zenith.copy(s.zenith);
      NIGHT.horizon.copy(s.horizon);
      NIGHT.glow.copy(s.glow);
      SKY.stars.value = 1;
      if (fog && s.fog) {
        fog.color.copy(s.fog);
        fog.near = s.near;
        fog.far = s.far;
      }
      if (h && s.hemi) {
        h.color.copy(s.hemi.sky);
        h.groundColor.copy(s.hemi.ground);
        h.intensity = s.hemi.i;
      }
      if (k && s.key) {
        k.color.copy(s.key.c);
        k.intensity = s.key.i;
      }
      saved.current = null;
    }
  });
  return null;
}

/** True while a take wants its own post chain (checked each frame, re-rendered on change). */
export function useFilmGrade() {
  const [grade, setGrade] = useState<typeof film.grade>(null);
  useFrame(() => {
    if (film.grade !== grade) setGrade(film.grade);
  });
  return grade;
}

/** The take's post chain: focus on his face, soft bloom, a muted grade, grain, vignette. */
export function FilmComposer() {
  const dof = useRef<DepthOfFieldEffect>(null);
  useFrame(() => {
    const d = dof.current;
    const f = film.dof;
    if (!d || !f) return;
    d.target?.copy(f.focus);
    d.bokehScale = f.bokeh;
  });
  return (
    <EffectComposer multisampling={0}>
      <DepthOfField ref={dof} target={[0, 0, 0]} worldFocusRange={1.6} bokehScale={2} />
      <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.25} intensity={0.45} radius={0.6} />
      <HueSaturation saturation={-0.22} hue={0} />
      <BrightnessContrast brightness={0.01} contrast={0.08} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.38} />
      <Vignette offset={0.32} darkness={0.55} />
    </EffectComposer>
  );
}

/**
 * The props: his phone (held in both hands, or the right as he puts it away; the screen a plain
 * glow, no content) with its light on his face, and a soft fill on the face for every close-up.
 */
const parts = (() => {
  const group = new Group();
  const caseMat = new MeshStandardMaterial({ color: "#16171b", roughness: 0.4, metalness: 0.5 });
  const screenMat = new MeshBasicMaterial({ color: new Color("#cfe0ff"), toneMapped: false });
  const phone = new Mesh(new BoxGeometry(0.074, 0.008, 0.152), caseMat);
  const screen = new Mesh(new PlaneGeometry(0.068, 0.144), screenMat);
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.0042;
  phone.add(screen);
  const glow = new PointLight(new Color("#bcd2ff"), 0, 1.1, 2);
  glow.position.set(0, 0.06, 0);
  phone.add(glow);
  phone.visible = false;
  group.add(phone);
  const fill = new PointLight(new Color("#e9eefc"), 0, 4.5, 2);
  fill.visible = false;
  group.add(fill);
  return { group, phone, screenMat, glow, fill };
})();
const mid = new Vector3();
const to = new Vector3();
const Y = new Vector3(0, 1, 0);

export function FilmProps() {
  useFrame(({ camera }) => {
    const p = film.phone;
    parts.phone.visible = Boolean(p) && body.ready;
    if (p && body.ready) {
      // Between the hands (or in the right), a little forward of the wrists, screen up to his face.
      if (p.hold === "both") mid.copy(body.leftHand).add(body.rightHand).multiplyScalar(0.5);
      else mid.copy(body.rightHand);
      to.copy(body.head).sub(mid).normalize();
      mid.addScaledVector(to, 0.07);
      parts.phone.position.copy(mid);
      parts.phone.quaternion.setFromUnitVectors(Y, to);
      parts.screenMat.color.setRGB(0.05 + 0.76 * p.glow, 0.06 + 0.82 * p.glow, 0.08 + 0.92 * p.glow);
      parts.glow.intensity = 0.55 * p.glow;
    }
    // Face fill: a soft light between the lens and his face (film takes only).
    const on = film.grade === "blue-hour" && body.ready;
    parts.fill.visible = on;
    if (on) {
      to.copy(camera.position).sub(body.head);
      const d = to.length();
      to.normalize();
      parts.fill.position.copy(body.head).addScaledVector(to, Math.min(1.4, d * 0.5));
      parts.fill.position.y += 0.35;
      parts.fill.intensity = 1.1;
    }
  });
  return <primitive object={parts.group} />;
}
