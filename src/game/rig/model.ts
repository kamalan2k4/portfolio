import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Color, type Mesh, type MeshStandardMaterial, type Object3D, PMREMGenerator, SRGBColorSpace, type Texture, TextureLoader, type Vector3 } from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { HeroDef } from "../heroes";
import { MixamoRig } from "./mixamoRig";
import { buildHuman, type HumanBuild } from "../human/buildHuman";
import { diag } from "../debug/diag";

const cache = new Map<string, Promise<GLTF>>();

export function loadGltf(url: string) {
  let p = cache.get(url);
  if (!p) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    p = loader.loadAsync(url);
    diag.assets.set(url, "loading");
    p.then(
      () => diag.assets.set(url, "ready"),
      () => diag.assets.set(url, "failed"),
    );
    cache.set(url, p);
  }
  return p;
}

export type HeroModel = {
  scene: Object3D;
  rig: MixamoRig;
  /** Scale that brings the model to the hero's height. */
  fit: number;
  /** Pelvis at rest, the body's pivot. */
  pelvis: Vector3;
  /** Feet height below the pelvis at rest, in model units. */
  feet: number;
  /** The procedural human (outfit switching), when this hero is built in code. */
  human?: HumanBuild;
};

export function fitModel(scene: Object3D, hero: HeroDef, human?: HumanBuild): HeroModel {
  const rig = new MixamoRig(scene, hero.profile);
  const top = rig.restPosition("HeadTop_End");
  const feet = Math.min(rig.restPosition("LeftToeBase").y, rig.restPosition("RightToeBase").y);
  const fit = hero.height / Math.max(1e-6, (top.y - feet) * 1.04);
  const pelvis = rig.restPosition("Hips");
  return { scene, rig, fit, pelvis, feet: pelvis.y - feet, human };
}

const faces = new Map<string, Promise<Texture>>();
export function loadFace(url: string) {
  let p = faces.get(url);
  if (!p) {
    p = new TextureLoader().loadAsync(url).then((t) => {
      // glTF texture conventions.
      t.flipY = false;
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    });
    faces.set(url, p);
  }
  return p;
}

/** Puts the baked face on the head and the matching skin tone on the body (hands, neck). */
export function applyFace(scene: Object3D, face: NonNullable<HeroDef["face"]>, map: Texture) {
  scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = m.material as MeshStandardMaterial;
    if (m.name === "Wolf3D_Head") {
      const c = mat.clone();
      c.map = map;
      c.needsUpdate = true;
      m.material = c;
    } else if (m.name === "Wolf3D_Glasses") {
      // Keep the frames solid but make the lenses nearly clear, so the eyes read through them.
      const c = mat.clone();
      c.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include map_fragment",
          "#include map_fragment\n  if (diffuseColor.a < 0.9) diffuseColor.a *= 0.3;",
        );
      };
      c.customProgramCacheKey = () => "kamalan-glasses";
      m.material = c;
    } else if (m.name === "Wolf3D_Body") {
      const c = mat.clone();
      c.map = null;
      c.color = new Color(face.skin);
      c.needsUpdate = true;
      m.material = c;
    }
  });
}

/** Loads (once) and clones the hero's rigged model, normalised to the hero's height. */
/** `onFail` lets a cinematic that waits for the model go ahead without it when loading fails. */
export function useHeroModel(hero: HeroDef, onFail?: () => void): HeroModel | null {
  const [model, setModel] = useState<HeroModel | null>(null);
  const fail = useRef(onFail);
  useEffect(() => {
    fail.current = onFail;
  }, [onFail]);
  useEffect(() => {
    if (hero.model === "procedural:human") {
      // Built in code; resolved on a microtask like a loaded model.
      let alive = true;
      const human = buildHuman();
      void Promise.resolve().then(() => alive && setModel(fitModel(human.scene, hero, human)));
      return () => {
        alive = false;
        human.dispose();
        setModel(null);
      };
    }
    let alive = true;
    let scene: Object3D | null = null;
    Promise.all([loadGltf(hero.model), hero.face ? loadFace(hero.face.map).catch(() => null) : null])
      .then(([gltf, face]) => {
        if (!alive) return;
        scene = cloneSkinned(gltf.scene);
        if (hero.face && face) applyFace(scene, hero.face, face);
        scene.traverse((o) => {
          o.frustumCulled = false;
        });
        setModel(fitModel(scene, hero));
      })
      .catch((e) => {
        console.error(`hero model failed: ${hero.model}`, e);
        if (alive) fail.current?.();
      });
    return () => {
      alive = false;
      scene = null;
      setModel(null);
    };
  }, [hero]);
  return model;
}

/** Studio-style reflections for metal (Iron Man's armour), generated once per renderer. */
export function useEnvironment(intensity = 0.6) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = intensity;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [get, intensity]);
}
