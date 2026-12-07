"use client";

import { useEffect, useRef, useState } from "react";
import { buildings, supportBelow } from "../city/layout";
import { HEROES } from "../heroes";
import { motion } from "../motion/sensors";
import { rt, useGame } from "../state";
import { director } from "../stunts/director";
import { suitSwap, transform } from "../suits";
import { DOCK, onHelipad } from "../suitup/dock";
import { seq } from "../suitup/seq";
import { diag, type Overlay, OVERLAYS, setOverlay } from "./diag";
import { playStarkTrailer } from "../trailer/starkTrailer";
import { playSpiderTrailer } from "../trailer/spiderTrailer";

const f = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const v3 = (x: number, y: number, z: number, d = 2) => `${f(x, d)}, ${f(y, d)}, ${f(z, d)}`;

/** What he's standing on (or over). */
function surface() {
  if (rt.mode === "drive") return "vehicle";
  const { x, y, z } = rt.pos;
  if (onHelipad(x, y, z)) return "Stark helipad";
  const top = supportBelow(x, z, y + 0.3);
  const i = buildings.findIndex((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && Math.abs(b.top - top) < 0.35);
  const under = top < 0.5 ? "street / plaza (y 0)" : i >= 0 ? `building #${i}${buildings[i].landmark ? ` (${buildings[i].landmark})` : ""} roof y ${f(buildings[i].top, 1)}` : `structure y ${f(top, 1)}`;
  return rt.grounded || rt.mode === "ground" || rt.mode === "perch" ? under : `airborne · ${f(y - top, 1)} m above ${under}`;
}

function dockStage(t: number) {
  if (t < DOCK.riseFrom) return "arrival · suit recognised";
  if (t < DOCK.unfoldTo) return "gantry rising / unfolding";
  if (t < DOCK.walkTo) return "walk-through · units releasing";
  if (t < DOCK.stored) return "transport to chamber 03";
  return "stored · gantry stowing";
}

function cameraOwner() {
  const g = useGame.getState();
  if (seq.active) return `suit cinematic (${seq.kind})`;
  if (g.phase === "landing") return "heroic landing";
  if (g.phase !== "play") return g.phase;
  if (director.active) return `stunt director: ${director.active}`;
  if (rt.mode === "perch" && rt.lookIdle > 4) return "perch shot";
  return "chase camera";
}

/**
 * Developer diagnostics panel (`?debug=1` on a development build). Text updates from the
 * runtime each animation frame without React renders; overlays are toggled here and drawn in
 * the scene by DebugOverlay.
 */
export function DebugPanel() {
  const pre = useRef<HTMLPreElement>(null);
  const [open, setOpen] = useState(true);
  const [show, setShow] = useState(() => ({ ...diag.show }));
  const [assetVer, setAssetVer] = useState<string[]>([]);

  useEffect(() => {
    // Asset versions: what the server reports for each hero model right now.
    let alive = true;
    void Promise.all(
      Object.values(HEROES)
        .map((h) => h.model)
        .filter((m) => m.startsWith("/"))
        .map(async (url) => {
          try {
            const r = await fetch(url, { method: "HEAD", cache: "no-store" });
            const tag = r.headers.get("etag") ?? r.headers.get("last-modified") ?? "no validator";
            const size = Number(r.headers.get("content-length") ?? 0);
            return `${url.split("/").pop()} ${r.ok ? `${tag.replace(/"/g, "").slice(0, 18)} · ${(size / 1048576).toFixed(1)} MB` : `HTTP ${r.status}`}`;
          } catch {
            return `${url.split("/").pop()} unreachable`;
          }
        }),
    ).then((rows) => alive && setAssetVer(rows));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let fps = 0;
    let t0 = performance.now();
    const tick = () => {
      frames++;
      const now = performance.now();
      if (now - t0 >= 500) {
        fps = (frames * 1000) / (now - t0);
        frames = 0;
        t0 = now;
      }
      if (pre.current && open) {
        const g = useGame.getState();
        const hs = Math.hypot(rt.vel.x, rt.vel.z);
        const swinging = rt.mode === "swing";
        const dist = rt.pos.distanceTo(rt.anchor);
        const radial = swinging ? rt.vel.dot(rt.anchor.clone().sub(rt.pos).normalize()) : 0;
        const tension = !swinging ? "—" : dist >= rt.ropeLength - 0.05 ? `taut (radial ${f(-radial, 1)} m/s)` : `slack by ${f(rt.ropeLength - dist, 2)} m`;
        const assets = [...diag.assets.entries()].map(([u, s]) => `${u.split("/").pop()} ${s}`).join(" · ") || "procedural / none yet";
        pre.current.textContent = [
          `character      ${g.hero}`,
          `state          ${rt.mode}${rt.landing > 0 ? ` (landing ${f(rt.landing, 2)})` : ""}${rt.stunt.t < 1 ? ` (stunt ${rt.stunt.kind})` : ""}`,
          `grounded       ${rt.grounded}`,
          `surface        ${surface()}`,
          `position       ${v3(rt.pos.x, rt.pos.y, rt.pos.z)}`,
          `velocity       ${v3(rt.vel.x, rt.vel.y, rt.vel.z)}  |h| ${f(hs, 1)}  |v| ${f(rt.vel.length(), 1)}`,
          `physics step   ${f(diag.fixed * 1000, 2)} ms fixed · ${diag.steps} sub-steps last frame`,
          `web anchor     ${swinging ? v3(rt.anchor.x, rt.anchor.y, rt.anchor.z, 1) : "—"}`,
          `web length     ${swinging ? `${f(rt.ropeLength, 2)} m (now ${f(dist, 2)})` : "—"}`,
          `web tension    ${tension}`,
          `cinematic      ${seq.active ? `${seq.kind} t ${f(seq.t, 2)}` : g.phase !== "play" ? g.phase : "none"}`,
          `cine phase     ${seq.active ? `beat ${g.seqBeat}${seq.kind === "iron-dock" ? ` · ${dockStage(seq.t)}` : ""}` : "—"}`,
          `stunt shot     ${director.active ? `${director.active} (${f(director.t, 2)})` : `none${director.refused ? ` · last refused: ${director.refused}` : ""}`}`,
          `camera owner   ${cameraOwner()}`,
          `time scale     ${f(rt.timeScale, 3)}`,
          `assets         ${assets}`,
          `transform      ${transform.pending ? `pending → ${transform.pending}${transform.chain ? ` then ${transform.chain}` : ""}` : "none"}${suitSwap.active ? " · quick swap" : ""}`,
          `armour         ${g.armour}`,
          `motion         ${motion.status}${motion.active ? ` · out ${f(motion.out.x)}, ${f(motion.out.y)}` : ""}${motion.calib.on ? " · calibrating" : ""}`,
          `app version    ${process.env.APP_VERSION ?? "dev"}`,
          `asset version  ${assetVer.join(" | ") || "checking…"}`,
          `frame rate     ${f(fps, 0)} fps`,
        ].join("\n");
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open, assetVer]);

  const toggle = (k: Overlay) => {
    setOverlay(k, !show[k]);
    setShow((cur) => ({ ...cur, [k]: !cur[k] }));
  };

  return (
    <aside aria-label="Developer diagnostics" className="pointer-events-auto absolute top-24 left-2 z-[60] max-h-[calc(100vh-7rem)] w-[min(92vw,430px)] overflow-y-auto rounded-lg border border-lime-300/40 bg-black/80 p-2 font-mono text-[10.5px] leading-[1.45] text-lime-100 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold tracking-widest text-lime-300">DIAGNOSTICS · dev</span>
        <button type="button" className="rounded border border-lime-300/40 px-2" onClick={() => setOpen((o) => !o)}>
          {open ? "hide" : "show"}
        </button>
      </div>
      {open && (
        <>
          <pre ref={pre} className="mt-1 whitespace-pre-wrap" />
          <fieldset className="mt-2 grid grid-cols-1 gap-0.5 border-t border-lime-300/20 pt-1.5">
            <legend className="sr-only">Visual debugging</legend>
            {OVERLAYS.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={show[k]} onChange={() => toggle(k)} className="accent-lime-300" />
                {label}
              </label>
            ))}
          </fieldset>
          <button type="button" className="mt-2 w-full rounded border border-lime-300/40 px-2 py-0.5" onClick={() => void playStarkTrailer().catch(() => {})}>
            Play Iron Man trailer (Esc ends)
          </button>
          <button type="button" className="mt-1 w-full rounded border border-lime-300/40 px-2 py-0.5" onClick={() => void playSpiderTrailer().catch(() => {})}>
            Play Spider-Man trailer (Esc ends)
          </button>
        </>
      )}
    </aside>
  );
}
