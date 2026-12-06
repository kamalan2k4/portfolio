"use client";

import { useEffect, useRef } from "react";
import { GROUP_NAMES } from "../suitup/separate";
import { seq, skipSeq } from "../suitup/seq";
import { UNITS } from "../suitup/dock";
import { useGame } from "../state";
import { SkipButton } from "./GameHud";

/**
 * The suit-up overlay: letterbox, the Stark system messages (or the nanotech's quieter
 * lines), the assembly diagnostics as the pieces lock on, and the completion banner.
 */

type Msg = { kicker?: string; title: string; sub?: string; big?: boolean };

const MESSAGES: Record<string, Msg[]> = {
  "iron-on": [
    { kicker: "Remote deployment requested", title: "STARK INDUSTRIES · ARMOUR BAY" },
    { kicker: "Biometrics verified", title: "IDENTITY CONFIRMED", sub: "KAMALAN C S" },
    { kicker: "Chamber 03 · seals released", title: "MARK 85", sub: "DEPLOYMENT AUTHORISED" },
    { kicker: "Modular armour · 6 groups", title: "SEPARATING COMPONENTS" },
    { kicker: "Tracking Kamalan's position", title: "COMPONENTS EN ROUTE" },
    { kicker: "Lock sequence", title: "ASSEMBLING" },
    { title: "ARMOUR ASSEMBLY COMPLETE", sub: "ALL SYSTEMS ONLINE", big: true },
  ],
  "iron-off": [
    { kicker: "Armour release", title: "DISENGAGING", sub: "Components returning to Stark Tower" },
    { kicker: "Mark 85", title: "RETURNED TO BAY" },
  ],
  "iron-dock": [
    { kicker: "Stark Tower · helipad", title: "MARK 85 RECOGNISED", sub: "Docking sequence" },
    { kicker: "Armour bay", title: "EXTRACTION GANTRY ONLINE" },
    { kicker: "Locks releasing", title: "REMOVING ARMOUR" },
    { kicker: "Components in transit", title: "RETURNING TO CHAMBER 03" },
    { title: "MARK 85 STORED", sub: "READY FOR DEPLOYMENT", big: true },
  ],
  "nano-on": [
    { kicker: "Emblem", title: "NANOTECH ACTIVATED" },
    { kicker: "Nanites deploying", title: "SUIT FORMING" },
    { title: "SUIT ONLINE", sub: "Spider-sense calibrated", big: true },
  ],
  "iron-catch": [
    { kicker: "Freefall detected · Kamalan", title: "MARK 85 · EMERGENCY DEPLOY" },
    { kicker: "Mid-air lock sequence", title: "ASSEMBLING" },
    { title: "GOT YOU", sub: "Thrusters online", big: true },
  ],
  "nano-catch": [
    { kicker: "Freefall", title: "NANOTECH · NOW" },
    { kicker: "Nanites deploying", title: "SUIT FORMING" },
    { title: "SUIT ONLINE", sub: "Web out", big: true },
  ],
  "nano-off": [
    { kicker: "Nanites retracting", title: "SUIT STOWED" },
    { title: "JUST KAMALAN" },
  ],
};

const IRON_GOLD = "#ffd27a";
const NANO_BLUE = "#8fd0ff";

export function SuitupHud() {
  const kind = useGame((s) => s.seq);
  const beat = useGame((s) => s.seqBeat);
  const locked = useGame((s) => s.seqLocked);
  const flash = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (flash.current) flash.current.style.opacity = String(seq.flash);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (!kind) return null;
  const msg = MESSAGES[kind][Math.max(0, beat)];
  const iron = kind.startsWith("iron");
  const accent = iron ? IRON_GOLD : NANO_BLUE;
  const assembling = (kind === "iron-on" && beat >= 5) || (kind === "iron-catch" && beat >= 1);
  const removing = kind === "iron-dock" && beat >= 2 && beat < 4;
  const done = msg.big;
  return (
    <div className="pointer-events-none absolute inset-0">
      <div aria-hidden className="absolute inset-x-0 top-0 h-[9vh] bg-black" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
      {iron && <HudFrame accent={accent} />}

      <div key={`${kind}-${beat}`} role="status" aria-live="polite" className={`absolute inset-x-0 px-6 text-center ${done ? "top-[16vh]" : "top-[12vh]"}`}>
        {msg.kicker && (
          <p className="uv-reveal font-mono text-[11px] tracking-[0.45em] uppercase" style={{ color: `${accent}cc` }}>
            {msg.kicker}
          </p>
        )}
        <p className={`uv-reveal mt-1 font-display font-bold tracking-[0.18em] text-white ${done ? "text-3xl sm:text-5xl" : "text-xl sm:text-3xl"}`} style={{ textShadow: `0 0 24px ${accent}aa, 0 2px 6px rgba(0,0,0,0.9)` }}>
          {msg.title}
        </p>
        {msg.sub && (
          <p className="uv-reveal mt-2 font-mono text-sm font-bold tracking-[0.4em] uppercase sm:text-base" style={{ color: accent, animationDelay: "0.25s", textShadow: "0 0 10px rgba(0,0,0,0.9)" }}>
            {msg.sub}
          </p>
        )}
        {done && kind === "iron-on" && (
          <p className="uv-reveal mt-5 font-display text-lg font-bold tracking-[0.32em] text-white sm:text-2xl" style={{ animationDelay: "0.9s", textShadow: `0 0 18px ${accent}` }}>
            WELCOME BACK, KAMALAN
          </p>
        )}
      </div>

      {assembling && (
        <ul aria-label="Armour diagnostics" className="absolute top-1/2 left-4 w-56 -translate-y-1/2 space-y-1.5 rounded-xl border bg-black/45 p-3 font-mono text-xs backdrop-blur-sm sm:left-8" style={{ borderColor: `${accent}55` }}>
          <li className="mb-2 text-[10px] tracking-[0.35em] uppercase" style={{ color: `${accent}cc` }}>
            Diagnostics
          </li>
          {GROUP_NAMES.map((g, i) => {
            const ok = i < locked;
            const next = i === locked;
            return (
              <li key={g} className="flex items-center justify-between gap-2 tracking-widest uppercase" style={{ color: ok ? accent : next ? "#fff" : "rgba(255,255,255,0.4)" }}>
                <span>{g}</span>
                <span>{ok ? "LOCKED ✓" : next ? "ALIGNING…" : "—"}</span>
              </li>
            );
          })}
          <li className="mt-2 h-1 overflow-hidden rounded bg-white/10">
            <span className="block h-full transition-all duration-300" style={{ width: `${(locked / 6) * 100}%`, background: accent }} />
          </li>
        </ul>
      )}

      {removing && (
        <ul aria-label="Armour release" className="absolute top-1/2 left-4 w-56 -translate-y-1/2 space-y-1.5 rounded-xl border bg-black/45 p-3 font-mono text-xs backdrop-blur-sm sm:left-8" style={{ borderColor: `${accent}55` }}>
          <li className="mb-2 text-[10px] tracking-[0.35em] uppercase" style={{ color: `${accent}cc` }}>
            Release
          </li>
          {[5, 4, 3, 2, 1, 0].map((g) => {
            const units = UNITS.map((u, i) => ({ u, i })).filter(({ u }) => u.group === g);
            const off = units.every(({ i }) => i < locked);
            const next = !off && units.some(({ i }) => i === locked);
            return (
              <li key={g} className="flex items-center justify-between gap-2 tracking-widest uppercase" style={{ color: off ? accent : next ? "#fff" : "rgba(255,255,255,0.4)" }}>
                <span>{GROUP_NAMES[g]}</span>
                <span>{off ? "RELEASED ✓" : next ? "UNLOCKING…" : "—"}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div ref={flash} aria-hidden className="absolute inset-0 bg-white opacity-0" />
      <SkipButton label={kind.endsWith("on") || kind.endsWith("catch") ? "Skip suit-up" : "Skip"} onSkip={skipSeq} />
    </div>
  );
}

/** Iron Man's helmet frame: gold corner brackets and a slow arc ring. */
function HudFrame({ accent }: { accent: string }) {
  return (
    <div aria-hidden className="absolute inset-[11vh_3vw]">
      {["top-0 left-0 border-t-2 border-l-2", "top-0 right-0 border-t-2 border-r-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => (
        <span key={c} className={`absolute h-10 w-10 ${c}`} style={{ borderColor: `${accent}aa` }} />
      ))}
    </div>
  );
}
