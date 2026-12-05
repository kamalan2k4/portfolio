"use client";

import { useEffect, useRef } from "react";
import { destinationById, destinations } from "@/content/destinations";
import type { DistrictId } from "@/content/types";
import { sfx } from "@/lib/sound";
import { useWorld } from "@/world/store";
import { useGame } from "../state";
import { way } from "../Wayfinding";

/**
 * "Go to": the portfolio places as one row of buttons (keys 1–7). Picking one lights its
 * beacon and puts a marker on screen (or an arrow at the edge) with the distance; walk
 * there, or Travel (G) to arrive at once. E opens the place when you're there.
 */

const PLACES = destinations.filter((d) => d.id !== "arrival" && d.id !== "nexus");

export function Wayfinder({ teleport, touch }: { teleport: (id: DistrictId) => void; touch: boolean }) {
  const target = useWorld((s) => s.highlight);
  const setHighlight = useWorld((s) => s.setHighlight);
  const nearby = useGame((s) => s.nearby);

  const pick = (id: DistrictId) => {
    setHighlight(target === id ? null : id);
    sfx.click();
  };
  const travel = (id: DistrictId) => {
    teleport(id);
    sfx.whoosh(0.8);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const g = useGame.getState();
      if (g.phase !== "play" || g.suitUi !== "none" || g.seq || useWorld.getState().overlay !== "none") return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      const n = Number(e.code.replace("Digit", ""));
      if (e.code.startsWith("Digit") && n >= 1 && n <= PLACES.length) {
        const id = PLACES[n - 1].id;
        useWorld.getState().setHighlight(useWorld.getState().highlight === id ? null : id);
        sfx.click();
      } else if (e.code === "KeyG") {
        const id = useWorld.getState().highlight;
        if (id) {
          teleport(id);
          sfx.whoosh(0.8);
        }
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [teleport]);

  const here = target && nearby === target;
  return (
    <>
      <nav aria-label="Go to a portfolio place" className="pointer-events-auto absolute inset-x-0 top-[3.6rem] flex justify-center px-2 sm:top-[4.4rem]">
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-white/10 bg-black/55 p-1.5 backdrop-blur-md [scrollbar-width:none]">
          <span className="hidden shrink-0 pl-2 pr-1 font-mono text-[10px] tracking-[0.3em] text-white/60 uppercase sm:inline">Go to</span>
          {PLACES.map((d, i) => {
            const on = d.id === target;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => pick(d.id)}
                aria-pressed={on}
                title={`${d.name}: ${d.description}`}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition ${on ? "text-black" : "text-white/85 hover:bg-white/10"}`}
                style={on ? { background: d.accent } : undefined}
              >
                {!touch && <kbd className={`font-mono text-[10px] ${on ? "text-black/60" : "text-white/40"}`}>{i + 1}</kbd>}
                {!on && <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: d.accent }} />}
                {d.short}
              </button>
            );
          })}
        </div>
      </nav>
      {target && (
        <div className="pointer-events-auto absolute top-[6.6rem] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/55 py-1 pr-1 pl-4 text-sm backdrop-blur-md sm:top-[7.6rem]">
          <span className="font-semibold">{destinationById(target).name}</span>
          <Distance />
          {here ? (
            <button type="button" className="btn btn-primary min-h-9 px-3 py-1 text-sm" onClick={() => useWorld.getState().openPanel(target)}>
              {!touch && <kbd className="mr-1 font-mono text-xs">E</kbd>}Open
            </button>
          ) : (
            <button type="button" className="btn btn-primary min-h-9 px-3 py-1 text-sm" onClick={() => travel(target)}>
              Travel{!touch && <kbd className="ml-1 font-mono text-xs opacity-70">G</kbd>}
            </button>
          )}
          <button type="button" aria-label="Clear the destination" className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" onClick={() => setHighlight(null)}>
            ×
          </button>
        </div>
      )}
      {target && <Marker accent={destinationById(target).accent} label={destinationById(target).short} />}
    </>
  );
}

/** The distance, updated outside React. */
function Distance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (ref.current) ref.current.textContent = useGame.getState().nearby === way.id ? "You're here" : `${Math.round(way.dist)} m`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <span ref={ref} className="font-mono text-xs text-white/70 tabular-nums" />;
}

/** A marker over the destination when it's on screen; an arrow at the screen edge when not. */
function Marker({ accent, label }: { accent: string; label: string }) {
  const marker = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const dist = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const m = marker.current;
      const a = arrow.current;
      if (m && a) {
        const show = way.id !== null && useGame.getState().nearby !== way.id;
        m.style.display = show && way.onScreen ? "flex" : "none";
        a.style.display = show && !way.onScreen ? "block" : "none";
        if (way.onScreen) m.style.transform = `translate(${way.x}px, ${way.y}px) translate(-50%, -100%)`;
        else {
          const w = window.innerWidth;
          const h = window.innerHeight;
          const r = Math.min(w, h) * 0.42;
          const x = w / 2 + Math.cos(way.angle) * Math.min(r * 1.4, w / 2 - 40);
          const y = h / 2 + Math.sin(way.angle) * Math.min(r, h / 2 - 60);
          a.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${way.angle}rad)`;
        }
        if (dist.current) dist.current.textContent = `${Math.round(way.dist)} m`;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div ref={marker} className="absolute top-0 left-0 hidden flex-col items-center">
        <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-black" style={{ background: accent }}>
          {label} · <span ref={dist} />
        </span>
        <span className="mt-0.5 h-0 w-0 border-x-[7px] border-t-[9px] border-x-transparent" style={{ borderTopColor: accent }} />
      </div>
      <div ref={arrow} className="absolute top-0 left-0 hidden">
        <span className="block h-0 w-0 border-y-[14px] border-l-[26px] border-y-transparent drop-shadow-[0_0_6px_rgba(0,0,0,0.8)]" style={{ borderLeftColor: accent }} />
      </div>
    </div>
  );
}
