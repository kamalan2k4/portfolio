import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  type Material,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { profile } from "@/content/profile";

/**
 * The everyday hero, built entirely in code: a Mixamo-named skeleton (so the procedural pose
 * solver drives it like the other heroes) with shaped body parts rigidly attached to each bone.
 *
 * Styling: checked shirt with rolled sleeves (untucked), dark trousers, brown loafers, a steel
 * kaapu on the right wrist, aviator sunglasses, white wired earphones, a red lanyard with an ID
 * card, and a leather crossbody satchel. Faces the +Z axis with its left on +X (rig convention).
 */

export type Outfit = "teal" | "maroon" | "red";
export const OUTFITS: Record<Outfit, { label: string; base: string; dark: string; light: string; swatch: string }> = {
  teal: { label: "Teal check", base: "#2e5b70", dark: "#15283a", light: "#8fb3c4", swatch: "#2e5b70" },
  maroon: { label: "Maroon check", base: "#6a2230", dark: "#1b2340", light: "#c9b9b0", swatch: "#6a2230" },
  red: { label: "Red check", base: "#b0141c", dark: "#160707", light: "#d98a82", swatch: "#b0141c" },
};

type V = [number, number, number];
const vec = (p: V) => new Vector3(p[0], p[1], p[2]);
const PREFIX = "mixamorig:";

/** Flannel check: wide dark bands, thin light lines, woven-in both directions. */
function checkTexture(o: (typeof OUTFITS)[Outfit]) {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = o.base;
  g.fillRect(0, 0, S, S);
  const band = (pos: number, w: number, color: string, alpha: number) => {
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.fillRect(pos, 0, w, S);
    g.fillRect(0, pos, S, w);
  };
  band(0, 92, o.dark, 0.55);
  band(120, 18, o.dark, 0.45);
  band(176, 6, o.light, 0.6);
  band(226, 4, o.light, 0.45);
  // Twill texture.
  g.globalAlpha = 0.07;
  g.fillStyle = "#000";
  for (let i = -S; i < S; i += 4) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + S, S);
    g.lineTo(i + S + 1.5, S);
    g.lineTo(i + 1.5, 0);
    g.fill();
  }
  g.globalAlpha = 1;
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** The ID card on the lanyard: the portfolio owner's own pass. */
function idCardTexture() {
  const W = 256;
  const H = 400;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f6f4ef";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#a3122a";
  g.fillRect(0, 0, W, 74);
  g.fillStyle = "#fff";
  g.font = "800 26px system-ui, sans-serif";
  g.textAlign = "center";
  g.fillText("PORTFOLIO PASS", W / 2, 46);
  // Photo: a simple silhouette.
  g.fillStyle = "#cfd6de";
  g.fillRect(68, 96, 120, 140);
  g.fillStyle = "#5b6878";
  g.beginPath();
  g.arc(128, 150, 30, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(128, 232, 52, 44, 0, Math.PI, 0);
  g.fill();
  g.fillStyle = "#111";
  g.font = "800 27px system-ui, sans-serif";
  g.fillText(profile.name.toUpperCase(), W / 2, 280, W - 24);
  g.font = "600 17px system-ui, sans-serif";
  g.fillStyle = "#444";
  g.fillText("SOFTWARE ENGINEER", W / 2, 306);
  // Barcode.
  g.fillStyle = "#111";
  let x = 40;
  let seed = 7;
  while (x < W - 40) {
    seed = (seed * 9301 + 49297) % 233280;
    const w = 1 + (seed % 4);
    g.fillRect(x, 330, w, 44);
    x += w + 2 + (seed % 3);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Scales a geometry's UVs so a repeating texture keeps a constant real-world size. */
function scaleUv(geo: BufferGeometry, u: number, v: number) {
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  uv.needsUpdate = true;
  return geo;
}

const CHECK = 0.085; // metres per check repeat

export type HumanBuild = { scene: Group; dispose: () => void; setOutfit: (o: Outfit) => void };

export function buildHuman(outfit: Outfit = "teal"): HumanBuild {
  const scene = new Group();
  scene.name = "human";
  const world = new Map<string, Vector3>();
  const bones = new Map<string, Bone>();
  const geometries: BufferGeometry[] = [];
  const textures: CanvasTexture[] = [];

  const bone = (name: string, parent: string | null, p: V) => {
    const b = new Bone();
    b.name = PREFIX + name;
    const at = vec(p);
    if (parent) {
      b.position.copy(at).sub(world.get(parent)!);
      bones.get(parent)!.add(b);
    } else {
      b.position.copy(at);
      scene.add(b);
    }
    world.set(name, at);
    bones.set(name, b);
  };

  /** Adds a mesh to a bone, positioned in rest-pose world coordinates (bones have no rest rotation). */
  const put = (boneName: string, geo: BufferGeometry, mat: Material, at: V, q?: Quaternion, scale?: V) => {
    geometries.push(geo);
    const m = new Mesh(geo, mat);
    m.position.copy(vec(at)).sub(world.get(boneName)!);
    if (q) m.quaternion.copy(q);
    if (scale) m.scale.set(...scale);
    m.frustumCulled = false;
    bones.get(boneName)!.add(m);
    return m;
  };

  /** A tapered segment from `a` (radius ra) to `b` (radius rb). */
  const limb = (boneName: string, a: V, b: V, ra: number, rb: number, mat: Material, uvScale = true, segs = 16) => {
    const A = vec(a);
    const B = vec(b);
    const len = A.distanceTo(B);
    const geo = new CylinderGeometry(rb, ra, len, segs, 1, false);
    if (uvScale) scaleUv(geo, (Math.PI * (ra + rb)) / CHECK, len / CHECK);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), B.clone().sub(A).normalize());
    const mid = A.add(B).multiplyScalar(0.5);
    return put(boneName, geo, mat, [mid.x, mid.y, mid.z], q);
  };
  const ball = (boneName: string, at: V, r: number, mat: Material, scale?: V, segs = 16) => put(boneName, new SphereGeometry(r, segs, Math.max(8, segs - 4)), mat, at, undefined, scale);
  const tube = (boneName: string, pts: V[], r: number, mat: Material, closed = false) => {
    const curve = new CatmullRomCurve3(
      pts.map((p) => vec(p).sub(world.get(boneName)!)),
      closed,
      "catmullrom",
      0.5,
    );
    const geo = new TubeGeometry(curve, pts.length * 10, r, 5, closed);
    geometries.push(geo);
    const m = new Mesh(geo, mat);
    m.frustumCulled = false;
    bones.get(boneName)!.add(m);
    return m;
  };

  // ------------------------------------------------------------ skeleton (T-pose, metres)
  bone("Hips", null, [0, 0.98, 0]);
  bone("Spine", "Hips", [0, 1.07, 0]);
  bone("Spine1", "Spine", [0, 1.19, 0]);
  bone("Spine2", "Spine1", [0, 1.32, 0]);
  bone("Neck", "Spine2", [0, 1.5, 0]);
  bone("Head", "Neck", [0, 1.58, 0.01]);
  bone("HeadTop_End", "Head", [0, 1.78, 0.01]);
  for (const [side, s] of [
    ["Left", 1],
    ["Right", -1],
  ] as const) {
    bone(`${side}Shoulder`, "Spine2", [0.05 * s, 1.45, 0]);
    bone(`${side}Arm`, `${side}Shoulder`, [0.19 * s, 1.44, 0]);
    bone(`${side}ForeArm`, `${side}Arm`, [0.46 * s, 1.44, 0]);
    bone(`${side}Hand`, `${side}ForeArm`, [0.71 * s, 1.44, 0]);
    const finger = (name: string, x0: number, z: number, lens: [number, number, number], y = 1.44) => {
      let x = x0;
      let parent = `${side}Hand`;
      lens.forEach((l, i) => {
        const n = `${side}Hand${name}${i + 1}`;
        bone(n, parent, [x * s, y, z]);
        parent = n;
        x += l;
      });
      bone(`${side}Hand${name}4`, parent, [x * s, y, z]);
    };
    finger("Index", 0.8, 0.028, [0.04, 0.026, 0.022]);
    finger("Middle", 0.805, 0.008, [0.044, 0.028, 0.024]);
    finger("Ring", 0.8, -0.012, [0.04, 0.026, 0.022]);
    finger("Pinky", 0.79, -0.031, [0.03, 0.02, 0.018]);
    // Thumb: forward and out from the base of the palm.
    bone(`${side}HandThumb1`, `${side}Hand`, [0.735 * s, 1.428, 0.035]);
    bone(`${side}HandThumb2`, `${side}HandThumb1`, [0.765 * s, 1.422, 0.058]);
    bone(`${side}HandThumb3`, `${side}HandThumb2`, [0.79 * s, 1.418, 0.074]);
    bone(`${side}HandThumb4`, `${side}HandThumb3`, [0.81 * s, 1.416, 0.086]);
    bone(`${side}UpLeg`, "Hips", [0.095 * s, 0.93, 0]);
    bone(`${side}Leg`, `${side}UpLeg`, [0.095 * s, 0.51, 0.005]);
    bone(`${side}Foot`, `${side}Leg`, [0.095 * s, 0.085, -0.01]);
    bone(`${side}ToeBase`, `${side}Foot`, [0.095 * s, 0.02, 0.12]);
    bone(`${side}Toe_End`, `${side}ToeBase`, [0.095 * s, 0.02, 0.19]);
  }

  // ------------------------------------------------------------ materials
  const shirtMap = checkTexture(OUTFITS[outfit]);
  textures.push(shirtMap);
  const mats = {
    skin: new MeshStandardMaterial({ color: "#9a6443", roughness: 0.62 }),
    shirt: new MeshStandardMaterial({ map: shirtMap, roughness: 0.88 }),
    trousers: new MeshStandardMaterial({ color: "#1a1b1f", roughness: 0.82 }),
    shoe: new MeshStandardMaterial({ color: "#5b3520", roughness: 0.38, metalness: 0.05 }),
    sole: new MeshStandardMaterial({ color: "#1f1510", roughness: 0.7 }),
    hair: new MeshStandardMaterial({ color: "#110c0a", roughness: 0.72 }),
    beard: new MeshStandardMaterial({ color: "#1b130f", roughness: 0.9 }),
    lens: new MeshStandardMaterial({ color: "#14100c", roughness: 0.06, metalness: 0.7 }),
    gold: new MeshStandardMaterial({ color: "#c9a24a", roughness: 0.28, metalness: 1 }),
    steel: new MeshStandardMaterial({ color: "#dfe3e8", roughness: 0.22, metalness: 1 }),
    white: new MeshStandardMaterial({ color: "#f4f4f2", roughness: 0.35 }),
    lanyard: new MeshStandardMaterial({ color: "#a3122a", roughness: 0.6 }),
    card: new MeshStandardMaterial({ map: idCardTexture(), roughness: 0.4 }),
    cardHolder: new MeshStandardMaterial({ color: "#d8dde3", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55 }),
    leather: new MeshStandardMaterial({ color: "#4a2d1b", roughness: 0.55 }),
    button: new MeshStandardMaterial({ color: "#e9e4da", roughness: 0.4 }),
    lip: new MeshStandardMaterial({ color: "#6e3f33", roughness: 0.55 }),
  };
  textures.push(mats.card.map as CanvasTexture);

  // ------------------------------------------------------------ torso (shirt, untucked)
  const lathe = (pts: [number, number][], y0: number) => {
    const geo = new LatheGeometry(
      pts.map(([r, y]) => new Vector2(r, y - y0)),
      28,
    );
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return scaleUv(geo, (2 * Math.PI * 0.16) / CHECK, len / CHECK);
  };
  const FLAT: V = [1, 1, 0.66];
  put("Hips", lathe([[0.168, 0.8], [0.166, 0.88], [0.158, 0.97], [0.152, 1.07]], 0), mats.shirt, [0, 0, 0], undefined, FLAT);
  put("Spine", lathe([[0.152, 1.05], [0.152, 1.12], [0.158, 1.2]], 0), mats.shirt, [0, 0, 0], undefined, FLAT);
  put("Spine2", lathe([[0.158, 1.18], [0.172, 1.26], [0.18, 1.35], [0.172, 1.41], [0.14, 1.46], [0.075, 1.49], [0.06, 1.495]], 0), mats.shirt, [0, 0, 0], undefined, FLAT);
  // Placket, buttons and the open collar.
  put("Spine2", new BoxGeometry(0.03, 0.27, 0.01), mats.shirt, [0, 1.3, 0.121]);
  for (const y of [1.2, 1.27, 1.34]) ball("Spine2", [0, y, 0.127], 0.0055, mats.button, undefined, 8);
  ball("Spine", [0, 1.12, 0.104], 0.0055, mats.button, undefined, 8);
  // Open V at the throat (skin), then the collar flaps lying over the shoulders.
  put("Spine2", new ConeGeometry(0.045, 0.1, 3), mats.skin, [0, 1.445, 0.096], new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI), [1, 1, 0.3]);
  for (const s of [1, -1]) {
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), s * -0.9).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.5));
    put("Spine2", scaleUv(new BoxGeometry(0.09, 0.05, 0.008), 1, 0.6), mats.shirt, [0.05 * s, 1.47, 0.07], q);
  }
  // Chest pocket (left), with the earphone wire going in.
  put("Spine2", scaleUv(new BoxGeometry(0.085, 0.09, 0.008), 1, 1), mats.shirt, [0.075, 1.31, 0.111]);

  // ------------------------------------------------------------ neck and head
  limb("Neck", [0, 1.46, 0.0], [0, 1.6, 0.012], 0.058, 0.052, mats.skin, false);
  ball("Head", [0, 1.668, 0.012], 0.1, mats.skin, [0.93, 1.12, 1.02], 24);
  ball("Head", [0, 1.603, 0.04], 0.07, mats.skin, [1.05, 0.95, 1], 20); // jaw
  // Ears.
  for (const s of [1, -1]) ball("Head", [0.096 * s, 1.66, 0.005], 0.022, mats.skin, [0.45, 1.25, 0.8], 10);
  // Nose and lips.
  put("Head", new ConeGeometry(0.016, 0.045, 10), mats.skin, [0, 1.648, 0.118], new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.25), [1, 1, 0.8]);
  put("Head", new BoxGeometry(0.035, 0.008, 0.01), mats.lip, [0, 1.598, 0.121]);
  // Beard and moustache: a dark shell over the jaw and chin.
  const beard = new SphereGeometry(0.074, 24, 16, Math.PI / 2 - 1.45, 2.9, 1.5, 1.35);
  put("Head", beard, mats.beard, [0, 1.608, 0.043], undefined, [1.06, 1.0, 1.04]);
  put("Head", new BoxGeometry(0.05, 0.012, 0.012), mats.beard, [0, 1.612, 0.12]);
  // Hair: a thick, wavy crop with volume up front.
  ball("Head", [0, 1.7, -0.004], 0.104, mats.hair, [0.98, 0.75, 1.06], 22);
  for (const [x, y, z, r] of [
    [0, 1.765, 0.06, 0.05],
    [0.04, 1.76, 0.045, 0.045],
    [-0.042, 1.758, 0.05, 0.044],
    [0.02, 1.775, 0.0, 0.05],
    [-0.03, 1.77, -0.02, 0.05],
    [0.055, 1.74, -0.03, 0.045],
    [-0.06, 1.74, -0.01, 0.045],
    [0.0, 1.735, -0.075, 0.055],
    [0.07, 1.72, 0.03, 0.035],
    [-0.072, 1.72, 0.035, 0.035],
  ] as [number, number, number, number][])
    ball("Head", [x, y, z], r, mats.hair, undefined, 12);
  // Eyebrows (above the frames).
  for (const s of [1, -1]) put("Head", new BoxGeometry(0.03, 0.007, 0.008), mats.hair, [0.034 * s, 1.703, 0.107], new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), s * 0.12));
  // Aviator sunglasses.
  for (const s of [1, -1]) {
    const lens = new CircleGeometry(0.031, 24);
    put("Head", lens, mats.lens, [0.037 * s, 1.673, 0.117], new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s * 0.2), [1.05, 0.82, 1]);
    const rim = new TorusGeometry(0.031, 0.0018, 6, 28);
    put("Head", rim, mats.gold, [0.037 * s, 1.673, 0.117], new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s * 0.2), [1.05, 0.82, 1]);
    // Temples back to the ears.
    put("Head", new BoxGeometry(0.0025, 0.003, 0.11), mats.gold, [0.097 * s, 1.684, 0.06]);
  }
  put("Head", new BoxGeometry(0.018, 0.0025, 0.003), mats.gold, [0, 1.692, 0.12]);
  put("Head", new BoxGeometry(0.014, 0.0025, 0.003), mats.gold, [0, 1.682, 0.119]);
  // Earphones: buds in the ears, wires down to the collar.
  for (const s of [1, -1]) {
    ball("Head", [0.1 * s, 1.655, 0.022], 0.009, mats.white, undefined, 10);
    tube("Head", [[0.1 * s, 1.648, 0.026], [0.085 * s, 1.6, 0.04], [0.05 * s, 1.53, 0.07], [0.012 * s, 1.49, 0.085]], 0.0016, mats.white);
  }
  // Joined wire down the chest into the pocket.
  tube("Spine2", [[0, 1.49, 0.088], [0.02, 1.43, 0.115], [0.055, 1.37, 0.124], [0.07, 1.34, 0.125]], 0.0018, mats.white);

  // ------------------------------------------------------------ lanyard and ID card
  tube(
    "Spine2",
    [
      [0, 1.505, -0.075],
      [0.062, 1.49, -0.02],
      [0.07, 1.43, 0.085],
      [0.03, 1.29, 0.121],
      [0, 1.245, 0.117],
      [-0.03, 1.29, 0.121],
      [-0.07, 1.43, 0.085],
      [-0.062, 1.49, -0.02],
    ],
    0.0055,
    mats.lanyard,
    true,
  );
  put("Spine2", new BoxGeometry(0.012, 0.02, 0.006), mats.steel, [0, 1.236, 0.117]); // clip
  put("Spine2", new BoxGeometry(0.062, 0.094, 0.004), mats.cardHolder, [0, 1.18, 0.112]);
  const card = new BoxGeometry(0.056, 0.088, 0.002);
  put("Spine2", card, [mats.white, mats.white, mats.white, mats.white, mats.card, mats.white] as unknown as Material, [0, 1.18, 0.1145]);

  // ------------------------------------------------------------ crossbody satchel
  tube(
    "Spine2",
    [
      [-0.2, 0.99, 0.02],
      [-0.04, 1.2, -0.115],
      [0.11, 1.42, -0.07],
      [0.135, 1.475, 0.0],
      [0.115, 1.41, 0.11],
      [0.0, 1.24, 0.122],
      [-0.12, 1.07, 0.116],
      [-0.18, 0.99, 0.07],
    ],
    0.007,
    mats.leather,
  );
  const bagQ = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.55);
  put("Hips", new BoxGeometry(0.2, 0.16, 0.045), mats.leather, [-0.2, 0.9, 0.06], bagQ);
  put("Hips", new BoxGeometry(0.205, 0.09, 0.01), mats.leather, [-0.192, 0.935, 0.084], bagQ.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.08)));
  put("Hips", new BoxGeometry(0.018, 0.024, 0.006), mats.gold, [-0.18, 0.905, 0.093], bagQ);

  // ------------------------------------------------------------ arms: rolled sleeves, kaapu, hands
  for (const [side, s] of [
    ["Left", 1],
    ["Right", -1],
  ] as const) {
    ball(`${side}Shoulder`, [0.17 * s, 1.43, 0], 0.07, mats.shirt, [1, 0.95, 0.9]);
    limb(`${side}Arm`, [0.18 * s, 1.44, 0], [0.475 * s, 1.44, 0], 0.062, 0.05, mats.shirt);
    // Rolled cuff just below the elbow.
    put(`${side}ForeArm`, new TorusGeometry(0.05, 0.014, 8, 20), mats.shirt, [0.478 * s, 1.44, 0], new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2));
    limb(`${side}ForeArm`, [0.47 * s, 1.44, 0], [0.71 * s, 1.44, 0], 0.044, 0.031, mats.skin, false);
    // Palm and fingers.
    put(`${side}Hand`, new BoxGeometry(0.09, 0.026, 0.074), mats.skin, [0.755 * s, 1.44, 0.0]);
    for (const name of ["Index", "Middle", "Ring", "Pinky"]) {
      for (let i = 1; i <= 3; i++) {
        const a = world.get(`${side}Hand${name}${i}`)!;
        const b = world.get(`${side}Hand${name}${i + 1}`)!;
        limb(`${side}Hand${name}${i}`, [a.x, a.y, a.z], [b.x, b.y, b.z], 0.0095 - i * 0.0007, 0.009 - i * 0.0007, mats.skin, false, 8);
      }
    }
    for (let i = 1; i <= 3; i++) {
      const a = world.get(`${side}HandThumb${i}`)!;
      const b = world.get(`${side}HandThumb${i + 1}`)!;
      limb(`${side}HandThumb${i}`, [a.x, a.y, a.z], [b.x, b.y, b.z], 0.011, 0.0095, mats.skin, false, 8);
    }
  }
  // Steel kaapu on the right wrist.
  put("RightForeArm", new TorusGeometry(0.039, 0.0065, 10, 28), mats.steel, [-0.675, 1.44, 0], new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2));

  // ------------------------------------------------------------ legs and loafers
  put("Hips", new SphereGeometry(0.16, 20, 14), mats.trousers, [0, 0.9, 0], undefined, [1.05, 0.62, 0.75]);
  for (const [side, s] of [
    ["Left", 1],
    ["Right", -1],
  ] as const) {
    limb(`${side}UpLeg`, [0.095 * s, 0.95, 0], [0.095 * s, 0.505, 0.005], 0.088, 0.06, mats.trousers, false);
    ball(`${side}Leg`, [0.095 * s, 0.51, 0.006], 0.06, mats.trousers);
    limb(`${side}Leg`, [0.095 * s, 0.51, 0.005], [0.095 * s, 0.075, -0.01], 0.057, 0.05, mats.trousers, false);
    // Loafer: rounded upper, darker sole, a strap across the vamp.
    put(`${side}Foot`, new SphereGeometry(0.052, 18, 12), mats.shoe, [0.095 * s, 0.055, 0.06], undefined, [0.95, 0.75, 2.35]);
    put(`${side}Foot`, new BoxGeometry(0.095, 0.018, 0.25), mats.sole, [0.095 * s, 0.012, 0.06]);
    put(`${side}Foot`, new BoxGeometry(0.085, 0.008, 0.02), mats.sole, [0.095 * s, 0.085, 0.1]);
  }

  scene.traverse((o) => {
    o.frustumCulled = false;
  });

  const setOutfit = (o: Outfit) => {
    const next = checkTexture(OUTFITS[o]);
    const prev = mats.shirt.map;
    mats.shirt.map = next;
    mats.shirt.needsUpdate = true;
    prev?.dispose();
    textures.push(next);
  };

  return {
    scene,
    setOutfit,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of Object.values(mats)) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

/** Finger chains for the pose solver (knuckle first). */
export const HUMAN_FINGERS = (["left", "right"] as const).reduce(
  (acc, side) => {
    const S = side === "left" ? "Left" : "Right";
    const chain = (f: string) => [1, 2, 3].map((i) => `${PREFIX}${S}Hand${f}${i}`);
    acc[side] = { thumb: chain("Thumb"), index: chain("Index"), middle: chain("Middle"), ring: chain("Ring"), pinky: chain("Pinky") };
    return acc;
  },
  {} as Record<"left" | "right", Record<"thumb" | "index" | "middle" | "ring" | "pinky", string[]>>,
);
