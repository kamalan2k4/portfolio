"use client";

import { useEffect, useRef } from "react";
import { rt, useGame } from "../state";

/**
 * Character-specific HUD over the play view:
 *  - Iron Man: the helmet display, gold brackets, altitude, thrust and an arc reactor ring;
 *  - Spider-Man: web corners and a spider-sense pulse when traffic gets close;
 *  - Kamalan (no suit): nothing extra, just the city.
 */
export function HeroHud() {
  const hero = useGame((s) => s.hero);
  if (hero === "ironman") return <IronHud />;
  if (hero === "spiderman") return <SpiderHud />;
  return null;
}

const GOLD = "#ffd27a";

function IronHud() {
  const alt = useRef<HTMLSpanElement>(null);
  const thrust = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (alt.current) alt.current.textContent = String(Math.max(0, Math.round(rt.pos.y)));
      const p = rt.mode === "fly" ? Math.min(100, 35 + Math.round(rt.speed * 1.4)) : 8;
      if (thrust.current) thrust.current.textContent = String(p);
      if (bar.current) bar.current.style.height = `${p}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Helmet edge: a soft vignette and curved brackets. */}
      <div className="absolute inset-0" style={{ boxShadow: "inset 0 0 160px 30px rgba(40,18,0,0.45)" }} />
      <svg className="absolute inset-[6vh_4vw] h-[88vh] w-[92vw]" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke={GOLD} strokeOpacity={0.55} strokeWidth={0.25} vectorEffect="non-scaling-stroke">
        <path d="M0 14 Q0 0 8 0" vectorEffect="non-scaling-stroke" />
        <path d="M92 0 Q100 0 100 14" vectorEffect="non-scaling-stroke" />
        <path d="M0 86 Q0 100 8 100" vectorEffect="non-scaling-stroke" />
        <path d="M92 100 Q100 100 100 86" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Altitude and thrust, right edge. */}
      <div className="absolute top-1/2 right-[5vw] flex -translate-y-1/2 items-end gap-3 font-mono text-[11px] tracking-widest" style={{ color: GOLD }}>
        <div className="text-right">
          <p className="opacity-70">ALT</p>
          <p className="text-lg font-bold tabular-nums">
            <span ref={alt}>0</span>
            <span className="text-xs opacity-70"> m</span>
          </p>
          <p className="mt-2 opacity-70">THRUST</p>
          <p className="text-lg font-bold tabular-nums">
            <span ref={thrust}>0</span>
            <span className="text-xs opacity-70">%</span>
          </p>
        </div>
        <span className="relative h-28 w-1.5 overflow-hidden rounded-full bg-white/10">
          <span ref={bar} className="absolute inset-x-0 bottom-0 rounded-full" style={{ background: GOLD }} />
        </span>
      </div>
      {/* Arc reactor and systems, bottom left. */}
      <div className="absolute bottom-[12vh] left-[5vw] flex items-center gap-3 font-mono text-[10px] tracking-[0.3em]" style={{ color: GOLD }}>
        <svg width="44" height="44" viewBox="0 0 44 44" className="motion-safe:animate-[spin_6s_linear_infinite]">
          <circle cx="22" cy="22" r="19" stroke="#9fe8ff" strokeOpacity="0.7" strokeWidth="2" strokeDasharray="6 4" fill="none" />
          <circle cx="22" cy="22" r="9" fill="#9fe8ff" fillOpacity="0.5" />
        </svg>
        <div>
          <p>MARK 85</p>
          <p className="opacity-70">ARMOUR 100%</p>
        </div>
      </div>
    </div>
  );
}

function SpiderHud() {
  const near = useGame((s) => s.nearCar);
  const web = (
    <svg width="120" height="120" viewBox="0 0 120 120" fill="none" stroke="white" strokeOpacity="0.28" strokeWidth="1">
      {[0, 22, 45, 68, 90].map((a) => (
        <line key={a} x1="0" y1="0" x2={120 * Math.cos((a * Math.PI) / 180)} y2={120 * Math.sin((a * Math.PI) / 180)} />
      ))}
      {[30, 58, 88].map((r) => (
        <path key={r} d={`M${r} 0 Q${r * 0.78} ${r * 0.32} ${r * 0.92} ${r * 0.38} Q${r * 0.55} ${r * 0.55} ${r * 0.71} ${r * 0.71} Q${r * 0.38} ${r * 0.92} ${r * 0.38} ${r * 0.92} Q${r * 0.25} ${r * 0.85} 0 ${r}`} />
      ))}
    </svg>
  );
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute top-14 left-0">{web}</div>
      <div className="absolute right-0 bottom-0 rotate-180">{web}</div>
      {/* Spider-sense: a red tingle at the edges when a car is close. */}
      <div className={`absolute inset-0 transition-opacity duration-300 ${near ? "opacity-100 motion-safe:animate-pulse" : "opacity-0"}`} style={{ boxShadow: "inset 0 0 120px 10px rgba(220,38,38,0.45)" }} />
      {near && <p className="absolute top-20 left-1/2 -translate-x-1/2 font-mono text-[10px] tracking-[0.5em] text-red-300/90">SPIDER-SENSE</p>}
    </div>
  );
}
