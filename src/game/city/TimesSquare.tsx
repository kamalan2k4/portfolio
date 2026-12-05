import { useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, InstancedBufferAttribute, type InstancedMesh, LinearMipmapLinearFilter, MeshBasicMaterial, Object3D, PlaneGeometry, RepeatWrapping, ShaderMaterial, SRGBColorSpace, TextureLoader, UniformsLib, UniformsUtils } from "three";
import { profile } from "@/content/profile";
import { useDispose } from "@/world/scene/useDispose";
import { type Face, type FaceId, faceWidth, mulberry32, onFace, squareFronts, TS_TOWER } from "./layout";
import { signClock } from "./Signage";

/** The big portrait screen on the tower at the north end of the square. */
export const HERO_SCREEN = { src: "/media/life-is-this.webp", w: 19, h: 19 * (1280 / 720), bottom: 23.5 };
const ZIPPER = { y: 20.6, h: 2.2 };

type Ad = { lines: [string, string]; fg: string; bg: [string, string] };

/** Portfolio ads first (they show most often), then generic city ads. No real brands. */
const ADS: Ad[] = [
  { lines: [profile.name.toUpperCase(), "SOFTWARE ENGINEER"], fg: "#25e6ff", bg: ["#04121c", "#0a2a3c"] },
  { lines: ["FULL-STACK", "AI · RAG · CLOUD"], fg: "#ff3df2", bg: ["#1a0420", "#3a0a46"] },
  { lines: ["VINATHI", "AI INTERVIEW COACH"], fg: "#7dd3c0", bg: ["#04140f", "#0b3328"] },
  { lines: ["475+", "LEETCODE SOLVED"], fg: "#ffb020", bg: ["#1c1204", "#3d2606"] },
  { lines: ["HIRING?", "EMPIRE STATE → CONTACT"], fg: "#ff4d6d", bg: ["#1c040a", "#420a18"] },
  { lines: ["CSBROS", "3D DESKTOP COMPANION"], fg: "#ffb86b", bg: ["#1c0f04", "#3e2208"] },
  { lines: ["NEO YORK", "NEVER SLEEPS"], fg: "#ffffff", bg: ["#2b0a5c", "#c2185b"] },
  { lines: ["NOW PLAYING", "THE LAST DEPLOY"], fg: "#ffd54a", bg: ["#140404", "#5c0c0c"] },
  { lines: ["COLD BREW", "$3 · ALL NIGHT"], fg: "#ffffff", bg: ["#3e2312", "#1a0f08"] },
  { lines: ["SALE", "70% OFF TONIGHT"], fg: "#ffffff", bg: ["#d50032", "#7a001c"] },
  { lines: ["NEWS 24/7", "LIVE FROM MIDTOWN"], fg: "#ffffff", bg: ["#0b3d91", "#04173a"] },
  { lines: ["SHIP IT.", "MAIN IS GREEN"], fg: "#0b1a10", bg: ["#5dff8a", "#1ea85a"] },
  { lines: ["BROADWAY", "TONIGHT · 8 PM"], fg: "#ffe082", bg: ["#120a24", "#3b1c6e"] },
  { lines: ["ZERO", "DOWNTIME FRIDAYS"], fg: "#25e6ff", bg: ["#020509", "#0e2236"] },
  { lines: ["SUMMER DROP", "NEW COLLECTION"], fg: "#1a1a1a", bg: ["#ffeb3b", "#ff9800"] },
  { lines: ["SAVE THE CITY", "HEROES WANTED"], fg: "#ffffff", bg: ["#b71c1c", "#1a237e"] },
];
const CELLS = 4; // 4×4 atlas
const PORTFOLIO_ADS = 6;

function adAtlas() {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S * CELLS;
  const g = c.getContext("2d")!;
  ADS.forEach((ad, k) => {
    const x = (k % CELLS) * S;
    const y = Math.floor(k / CELLS) * S;
    const grad = g.createLinearGradient(x, y, x + S, y + S);
    grad.addColorStop(0, ad.bg[0]);
    grad.addColorStop(1, ad.bg[1]);
    g.fillStyle = grad;
    g.fillRect(x, y, S, S);
    // Frame in the accent colour (the shader samples it to fill letterboxes).
    g.strokeStyle = ad.fg;
    g.lineWidth = 22;
    g.strokeRect(x + 11, y + 11, S - 22, S - 22);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = ad.fg;
    g.shadowColor = ad.fg;
    g.shadowBlur = 24;
    const big = ad.lines[0].length > 9 ? 70 : 104;
    g.font = `900 ${big}px system-ui, sans-serif`;
    g.fillText(ad.lines[0], x + S / 2, y + S * 0.42, S - 70);
    g.shadowBlur = 0;
    g.font = "700 40px system-ui, sans-serif";
    g.globalAlpha = 0.92;
    g.fillText(ad.lines[1], x + S / 2, y + S * 0.66, S - 70);
    g.globalAlpha = 1;
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

type Panel = Face & { cell: number; seed: number; kind: number };

/** Stack LED panels up a facade between the given heights; wide faces split into two columns. */
function stackPanels(out: Panel[], rnd: () => number, b: typeof TS_TOWER, face: FaceId, lo: number, hi: number) {
  const W = faceWidth(b, face) - 1;
  let y = lo;
  while (hi - y > 3.5) {
    const h = Math.min(hi - y, 4.5 + rnd() * 8);
    const split = W > 16 && rnd() < 0.45;
    const cols = split ? 2 : 1;
    const w = split ? (W - 0.8) / 2 : W * (0.82 + rnd() * 0.18);
    for (let k = 0; k < cols; k++) {
      const along = split ? (k === 0 ? -1 : 1) * (w / 2 + 0.4) : 0;
      // Every facade leads with a portfolio ad; the rest are random (all rotate over time).
      const cell = out.length % 3 === 0 ? Math.floor(rnd() * PORTFOLIO_ADS) : Math.floor(rnd() * ADS.length);
      out.push({ ...onFace(b, face, y + h / 2, w, h, 0.15, along), cell, seed: rnd() * 100, kind: rnd() < 0.22 ? 1 : 0 });
    }
    y += h + 0.7;
  }
}

/** The LED canyon: every facade facing the square, plus the screen tower, in one instanced draw (clock: NeonSigns). */
function LedWalls() {
  const ref = useRef<InstancedMesh>(null);
  const panels = useMemo(() => {
    const rnd = mulberry32(1904);
    const out: Panel[] = [];
    for (const { b, face } of squareFronts) stackPanels(out, rnd, b, face, 4.5, Math.min(b.top - 1.5, 54));
    // The tower: below the zipper on the south (the big screen sits above), everything on the north.
    stackPanels(out, rnd, TS_TOWER, 2, 4.5, ZIPPER.y - ZIPPER.h / 2 - 0.4);
    stackPanels(out, rnd, TS_TOWER, 3, 4.5, ZIPPER.y - ZIPPER.h / 2 - 0.4);
    stackPanels(out, rnd, TS_TOWER, 3, ZIPPER.y + ZIPPER.h / 2 + 0.6, TS_TOWER.top - 2);
    stackPanels(out, rnd, TS_TOWER, 0, 4.5, TS_TOWER.top - 2);
    stackPanels(out, rnd, TS_TOWER, 1, 4.5, TS_TOWER.top - 2);
    return out;
  }, []);
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(1, 1);
    const data = new Float32Array(panels.length * 4);
    panels.forEach((p, i) => data.set([p.cell, p.seed, p.w / p.h, p.kind], i * 4));
    g.setAttribute("aAd", new InstancedBufferAttribute(data, 4));
    return g;
  }, [panels]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        fog: true,
        toneMapped: false,
        uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), time: signClock, atlas: { value: adAtlas() } },
        vertexShader: /* glsl */ `
          attribute vec4 aAd;
          varying vec2 vUv;
          varying vec4 vAd;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vAd = aAd;
            vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          uniform sampler2D atlas;
          varying vec2 vUv;
          varying vec4 vAd;
          #include <fog_pars_fragment>
          vec2 cellUv(float cell, vec2 c) {
            float col = mod(cell, ${CELLS}.0);
            float row = floor(cell / ${CELLS}.0);
            return vec2((col + c.x) / ${CELLS}.0, (${CELLS - 1}.0 - row + c.y) / ${CELLS}.0);
          }
          void main() {
            float aspect = vAd.z;
            float t = time + vAd.y * 7.0;
            // Each screen rotates through the ads; a bright wipe marks the change.
            float phase = t / 9.0;
            float cell = mod(vAd.x + floor(phase), ${ADS.length}.0);
            float since = fract(phase) * 9.0;
            vec3 col;
            if (vAd.w < 0.5) {
              // Fit the square ad inside the panel; letterbox with animated stripes in its accent colour.
              vec2 c = vUv - 0.5;
              if (aspect > 1.0) c.x *= aspect; else c.y /= aspect;
              c += 0.5;
              float inside = step(0.0, c.x) * step(c.x, 1.0) * step(0.0, c.y) * step(c.y, 1.0);
              vec3 ad = texture2D(atlas, cellUv(cell, clamp(c, 0.012, 0.988))).rgb;
              vec3 accent = texture2D(atlas, cellUv(cell, vec2(0.012, 0.5))).rgb;
              float stripes = step(0.5, fract((vUv.x * aspect + vUv.y) * 2.5 - t * 0.6));
              col = mix(accent * (0.18 + 0.22 * stripes), ad, inside);
            } else {
              // Motion graphics: drifting colour fields and a scrolling bar "ticker".
              vec3 p = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vUv.x * 0.6 + vUv.y * 0.3 + t * 0.12 + vAd.y));
              float blob = smoothstep(0.42, 0.38, length((vUv - 0.5) * vec2(aspect, 1.0) - 0.35 * vec2(sin(t * 0.7), cos(t * 0.5))));
              float bars = step(0.55, fract(vUv.x * aspect * 3.0 - t * 0.8)) * step(abs(vUv.y - 0.18), 0.07);
              col = p * 0.55 + blob * 0.6 + bars;
            }
            col += vec3(0.9) * (1.0 - smoothstep(0.0, 0.25, since)) * step(vUv.x, since * 4.0);
            // LED pixels up close, a smooth glow far away.
            vec2 px = fract(vUv * vec2(aspect, 1.0) * 70.0);
            float lod = clamp(fwidth(vUv.y * 70.0) * 1.5, 0.0, 1.0);
            col *= mix(0.7 + 0.45 * smoothstep(0.55, 0.15, length(px - 0.5)), 1.0, lod);
            // Dark bezel.
            float edge = min(min(vUv.x, 1.0 - vUv.x) * aspect, min(vUv.y, 1.0 - vUv.y));
            col *= smoothstep(0.01, 0.03, edge);
            gl_FragColor = vec4(col * 1.25, 1.0);
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  );
  useDispose(geometry, material, material.uniforms.atlas.value);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    panels.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.w, p.h, 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [panels]);
  return <instancedMesh ref={ref} args={[geometry, material, panels.length]} />;
}

/** The headline screen: the image, shown as an LED wall (pixel grid up close). */
function HeroScreen() {
  const { w, h, bottom } = HERO_SCREEN;
  const assets = useMemo(() => {
    const map = new TextureLoader().load(HERO_SCREEN.src);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const screen = new ShaderMaterial({
      toneMapped: false,
      uniforms: { map: { value: map }, time: signClock },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform float time;
        varying vec2 vUv;
        void main() {
          vec3 col = texture2D(map, vUv).rgb;
          vec2 px = fract(vUv * vec2(96.0, 170.0));
          float lod = clamp(fwidth(vUv.y * 170.0) * 1.5, 0.0, 1.0);
          col *= mix(0.72 + 0.42 * smoothstep(0.6, 0.15, length(px - 0.5)), 1.0, lod);
          col *= 1.08 + 0.04 * sin(time * 1.7);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const frame = new MeshBasicMaterial({ color: "#0a0a0d" });
    const trim = new MeshBasicMaterial({ color: new Color(2.2, 1.7, 0.6), toneMapped: false });
    return { map, screen, frame, trim };
  }, []);
  useDispose(assets.map, assets.screen, assets.frame, assets.trim);
  const z = TS_TOWER.maxZ;
  const cy = bottom + h / 2;
  return (
    <group position={[0, cy, z]}>
      <mesh position-z={0.35} material={assets.frame}>
        <boxGeometry args={[w + 1.6, h + 1.6, 0.7]} />
      </mesh>
      {/* Gold trim around the screen. */}
      <mesh position-z={0.72} material={assets.trim}>
        <planeGeometry args={[w + 0.9, h + 0.9]} />
      </mesh>
      <mesh position-z={0.74} material={assets.screen}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  );
}

function tickerTexture() {
  const c = document.createElement("canvas");
  c.width = 4096;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#020304";
  g.fillRect(0, 0, c.width, c.height);
  g.font = "800 150px system-ui, sans-serif";
  g.textBaseline = "middle";
  g.fillStyle = "#ffd36b";
  g.shadowColor = "#ffb020";
  g.shadowBlur = 18;
  const text = `${profile.name.toUpperCase()} · FULL-STACK · AI & RAG · CLOUD & DEVOPS · OPEN TO WORK · ${profile.email.toUpperCase()} · `;
  let x = 0;
  while (x < c.width) {
    g.fillText(text, x, 132);
    x += g.measureText(text).width;
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** The news zipper wrapping the tower's south and north faces. */
function Zipper() {
  const assets = useMemo(() => {
    const map = tickerTexture();
    const material = new ShaderMaterial({
      toneMapped: false,
      uniforms: { map: { value: map }, time: signClock },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; uniform float time; varying vec2 vUv;
        void main() { gl_FragColor = vec4(texture2D(map, vec2(vUv.x + time * 0.035, vUv.y)).rgb * 1.4, 1.0);
        #include <colorspace_fragment>
        }`,
    });
    return { map, material };
  }, []);
  useDispose(assets.map, assets.material);
  const w = TS_TOWER.maxX - TS_TOWER.minX + 0.4;
  return (
    <group position-y={ZIPPER.y}>
      <mesh position-z={TS_TOWER.maxZ + 0.2} material={assets.material}>
        <planeGeometry args={[w, ZIPPER.h]} />
      </mesh>
      <mesh position-z={TS_TOWER.minZ - 0.2} rotation-y={Math.PI} material={assets.material}>
        <planeGeometry args={[w, ZIPPER.h]} />
      </mesh>
    </group>
  );
}

/** Times Square: the LED canyon, the screen tower with the headline image, and the news zipper. */
export function TimesSquare() {
  return (
    <group>
      <LedWalls />
      <HeroScreen />
      <Zipper />
    </group>
  );
}
