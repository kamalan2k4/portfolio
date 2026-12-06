"use client";

import { useEffect } from "react";
import { useGame } from "../state";
import { chooseSuit } from "../suits";
import { DOWN_FOR } from "../suitup/rescue";

/**
 * Kamalan falling off a height: time slows and this asks him to suit up, now. Iron Man's armour
 * catches him in the air; the nanotech suit forms and he webs away. Keys 1 / 2 (or T for the
 * full selector, which pauses).
 */
export function FallPrompt() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useGame.getState().fall !== "danger") return;
      if (e.code === "Digit1" || e.code === "Numpad1") chooseSuit("ironman");
      if (e.code === "Digit2" || e.code === "Numpad2") chooseSuit("spiderman");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      <div aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(ellipse at center, transparent 45%, rgba(120,0,0,0.55) 100%)" }} />
      <div role="alertdialog" aria-label="Falling: suit up" className="absolute inset-x-0 top-[22%] flex flex-col items-center px-4 text-center">
        <p className="uv-reveal font-mono text-[11px] tracking-[0.5em] text-red-300 uppercase">Freefall · impact imminent</p>
        <p className="uv-reveal mt-1 font-display text-4xl font-bold tracking-[0.18em] text-white sm:text-6xl" style={{ textShadow: "0 0 28px rgba(255,60,60,0.7), 0 2px 8px rgba(0,0,0,0.9)" }}>
          SUIT UP!
        </p>
        <div className="pointer-events-auto mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => chooseSuit("ironman")} className="min-h-12 rounded-xl border-2 border-[#ffd27a] bg-black/70 px-4 py-2 text-left backdrop-blur-md hover:bg-[#ffd27a]/20">
            <span className="mr-2 rounded bg-white/15 px-1.5 font-mono text-xs">1</span>
            <span className="font-bold text-[#ffd27a]">Iron Man</span>
            <span className="block text-xs text-white/75">The Mark 85 catches you mid-air</span>
          </button>
          <button type="button" onClick={() => chooseSuit("spiderman")} className="min-h-12 rounded-xl border-2 border-[#8fd0ff] bg-black/70 px-4 py-2 text-left backdrop-blur-md hover:bg-[#8fd0ff]/20">
            <span className="mr-2 rounded bg-white/15 px-1.5 font-mono text-xs">2</span>
            <span className="font-bold text-[#8fd0ff]">Spider-Man</span>
            <span className="block text-xs text-white/75">Nanotech forms, web out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** He hit the ground unsuited: the game-over moment, then the game exits. */
export function FallDown({ onExit }: { onExit: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onExit, DOWN_FOR * 1000);
    return () => window.clearTimeout(id);
  }, [onExit]);
  return (
    <div className="pointer-events-none absolute inset-0 z-50">
      <div aria-hidden className="uv-fall-down absolute inset-0" />
      <div role="alert" className="absolute inset-x-0 top-[38%] px-6 text-center">
        <p className="uv-reveal font-display text-3xl font-bold tracking-[0.2em] text-white sm:text-5xl" style={{ animationDelay: "0.6s", textShadow: "0 0 24px rgba(255,40,40,0.6)" }}>
          NO SUIT. NO SECOND CHANCE.
        </p>
        <p className="uv-reveal mt-3 font-mono text-sm tracking-[0.35em] text-red-200 uppercase" style={{ animationDelay: "1.3s" }}>
          Kamalan didn&apos;t suit up in time
        </p>
        <p className="uv-reveal mt-6 font-mono text-xs tracking-[0.3em] text-white/60 uppercase" style={{ animationDelay: "2.2s" }}>
          Leaving the city…
        </p>
      </div>
    </div>
  );
}
