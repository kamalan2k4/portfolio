import { useFrame } from "@react-three/fiber";
import { film } from "./film";
import { useMemo, useRef } from "react";
import { CanvasTexture, type Group, MeshBasicMaterial, SRGBColorSpace, Vector3 } from "three";
import { destinations } from "@/content/destinations";
import type { DistrictId } from "@/content/types";
import { useDispose } from "@/world/scene/useDispose";
import { useWorld } from "@/world/store";
import { cityPlacement } from "./city/CityDistricts";
import { rt } from "./state";

/**
 * Wayfinding in the city:
 *  - a readable holo-panel over every portfolio place (what it is, and "press E" when close);
 *  - the "Go to" target's screen position and distance, published for the HUD arrow.
 */

/** Written every frame for the HUD (Wayfinder): where the target is on screen. */
export const way = { id: null as DistrictId | null, x: 0, y: 0, onScreen: false, dist: 0, angle: 0, tx: 0, tz: 0 };

const PLACES = destinations.filter((d) => d.id !== "arrival");

function panelTexture(name: string, line: string, accent: string) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 384;
  const g = c.getContext("2d")!;
  const r = 36;
  g.fillStyle = "rgba(6,12,24,0.78)";
  g.beginPath();
  g.roundRect(8, 8, 1008, 368, r);
  g.fill();
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = accent;
  g.fillRect(48, 64, 10, 120);
  g.fillStyle = "#ffffff";
  g.font = "bold 92px system-ui, sans-serif";
  g.textBaseline = "top";
  g.fillText(name, 84, 64, 880);
  g.fillStyle = "rgba(255,255,255,0.82)";
  g.font = "40px system-ui, sans-serif";
  // Wrap the description onto two lines.
  const words = line.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (g.measureText(next).width > 860 && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  lines.slice(0, 2).forEach((l, i) => g.fillText(l, 84, 190 + i * 52, 880));
  g.fillStyle = accent;
  g.font = "bold 34px ui-monospace, monospace";
  g.fillText("WALK UP · PRESS E TO OPEN", 84, 312);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function PlacePanel({ id, name, description, accent }: { id: DistrictId; name: string; description: string; accent: string }) {
  const g = useRef<Group>(null);
  const kit = useMemo(() => {
    const map = panelTexture(name, description, accent);
    return { map, mat: new MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, opacity: 0 }) };
  }, [name, description, accent]);
  useDispose(kit.map, kit.mat);
  const [x, z] = cityPlacement(id).position;
  useFrame(({ camera }) => {
    if (!g.current) return;
    const d = Math.hypot(rt.pos.x - x, rt.pos.z - z);
    // Readable from mid-range; out of the way up close and far off.
    const a = Math.min(1, Math.max(0, (150 - d) / 40)) * Math.min(1, Math.max(0.75, (d - 6) / 18));
    // Trailer shots (film mode) frame the city clean, without the AR labels.
    g.current.visible = a > 0.01 && !film.camera;
    if (!g.current.visible) return;
    const m = g.current.children[0] as unknown as { material: MeshBasicMaterial };
    m.material.opacity = a;
    g.current.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
    // Grows with distance so it stays readable; drawn over buildings like an AR label.
    g.current.scale.setScalar(Math.min(2.6, Math.max(1, d / 28)));
    // Low enough to read from the place's viewpoint, higher from afar.
    g.current.position.y = 6.5 + Math.min(d, 80) * 0.09;
  });
  return (
    <group ref={g} position={[x, 13, z]}>
      <mesh material={kit.mat} renderOrder={10}>
        <planeGeometry args={[8, 3]} />
      </mesh>
    </group>
  );
}

const v = new Vector3();

export function Wayfinding() {
  useFrame(({ camera, size }) => {
    const id = useWorld.getState().highlight;
    way.id = id;
    if (!id) return;
    const [x, z] = cityPlacement(id).position;
    way.dist = Math.hypot(rt.pos.x - x, rt.pos.z - z);
    way.tx = x;
    way.tz = z;
    v.set(x, 6, z).project(camera);
    const behind = v.z > 1;
    way.onScreen = !behind && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.86;
    way.x = ((v.x + 1) / 2) * size.width;
    way.y = ((1 - v.y) / 2) * size.height;
    // Direction for the edge arrow (flipped when behind the camera).
    const sx = behind ? -v.x : v.x;
    const sy = behind ? -v.y : v.y;
    way.angle = Math.atan2(-sy, sx);
  });
  return (
    <>
      {PLACES.map((d) => (
        <PlacePanel key={d.id} id={d.id} name={d.name} description={d.description} accent={d.accent} />
      ))}
    </>
  );
}
