"use client";

import { useEffect, useRef } from "react";
import { sfx } from "@/lib/sound";
import { HEROES } from "../heroes";
import { useGame } from "../state";
import { chooseSuit, closeSuitUi, SUITS, suitInfo } from "../suits";

/** The identity UI: the first "who will you be" choice, and the holographic suit selector. */
export function SuitUi() {
  const ui = useGame((s) => s.suitUi);
  if (ui === "choice") return <IdentityChoice />;
  if (ui === "selector") return <SuitSelector />;
  return null;
}

function IdentityChoice() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    sfx.open();
    const down = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "Digit1") closeSuitUi();
      if (e.code === "Digit2") useGame.getState().set({ suitUi: "selector", suitFocus: "ironman" });
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  return (
    <div className="absolute inset-0 grid place-items-center bg-black/35 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="identity-title" className="holo-panel holo-in w-full max-w-xl p-6 text-center sm:p-8">
        <p className="font-mono text-[11px] tracking-[0.45em] text-cyan-200/80 uppercase">Identity</p>
        <h2 id="identity-title" className="mt-2 font-display text-3xl font-bold tracking-wide sm:text-4xl">
          Who will you be?
        </h2>
        <p className="mt-2 text-sm text-white/70">You can change this any time with T.</p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button ref={first} type="button" onMouseEnter={() => sfx.hover()} onClick={() => closeSuitUi()} className="holo-option group text-left">
            <span className="font-mono text-[10px] tracking-[0.3em] text-cyan-200/70">1</span>
            <span className="block font-display text-xl font-bold">Explore as Human</span>
            <span className="mt-1 block text-sm text-white/70">Walk, run, parkour and ride. The portfolio is all around you.</span>
          </button>
          <button type="button" onMouseEnter={() => sfx.hover()} onClick={() => useGame.getState().set({ suitUi: "selector", suitFocus: "ironman" })} className="holo-option group text-left">
            <span className="font-mono text-[10px] tracking-[0.3em] text-cyan-200/70">2</span>
            <span className="block font-display text-xl font-bold">Suit Up</span>
            <span className="mt-1 block text-sm text-white/70">Choose an armour or a nanotech suit and watch it come to you.</span>
          </button>
        </div>
      </section>
    </div>
  );
}

function SuitSelector() {
  const focus = useGame((s) => s.suitFocus);
  const current = useGame((s) => s.hero);
  const list = useRef<HTMLDivElement>(null);
  const info = suitInfo(focus);
  const hero = HEROES[focus];

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const i = SUITS.findIndex((s) => s.id === useGame.getState().suitFocus);
      const go = (d: number) => {
        e.preventDefault();
        useGame.getState().set({ suitFocus: SUITS[(i + d + SUITS.length) % SUITS.length].id });
        sfx.hover();
      };
      if (e.code === "ArrowDown" || e.code === "KeyS" || e.code === "ArrowRight" || e.code === "KeyD") go(1);
      else if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "ArrowLeft" || e.code === "KeyA") go(-1);
      else if (e.code === "Enter" && !(e.target instanceof HTMLElement && e.target.dataset.confirm)) {
        e.preventDefault();
        chooseSuit(useGame.getState().suitFocus);
      }
      else if (e.code === "Escape" || e.code === "KeyT") closeSuitUi();
    };
    window.addEventListener("keydown", down);
    list.current?.querySelector<HTMLButtonElement>("[aria-checked=true]")?.focus();
    return () => window.removeEventListener("keydown", down);
  }, []);

  const action = focus === current ? "Close" : focus === "human" ? "Take the suit off" : `Suit up as ${info.label}`;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-end p-3 sm:p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="suit-title" className="holo-panel holo-in pointer-events-auto flex max-h-full w-full max-w-sm flex-col overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] tracking-[0.45em] text-cyan-200/80 uppercase">Suit selector</p>
            <h2 id="suit-title" className="mt-1 font-display text-2xl font-bold">
              Choose your suit
            </h2>
          </div>
          <button type="button" onClick={closeSuitUi} className="rounded-full border border-cyan-200/30 px-3 py-1 font-mono text-xs text-cyan-100/80 hover:text-white" aria-label="Close the suit selector">
            T / Esc
          </button>
        </div>

        <div ref={list} role="radiogroup" aria-label="Suits" className="mt-4 grid gap-2">
          {SUITS.map((s) => {
            const on = s.id === focus;
            const h = HEROES[s.id];
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                onMouseEnter={() => {
                  if (!on) {
                    useGame.getState().set({ suitFocus: s.id });
                    sfx.hover();
                  }
                }}
                onFocus={() => useGame.getState().set({ suitFocus: s.id })}
                onClick={() => useGame.getState().set({ suitFocus: s.id })}
                onDoubleClick={() => chooseSuit(s.id)}
                className={`holo-option flex items-center gap-3 text-left ${on ? "holo-option-on" : ""}`}
                style={on ? { borderColor: h.accent, boxShadow: `0 0 0 1px ${h.accent}, 0 0 24px ${h.accent}55` } : undefined}
              >
                <span aria-hidden className="h-9 w-1 rounded-full" style={{ background: h.accent }} />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg font-bold" style={on ? { color: h.accent } : undefined}>
                    {s.label}
                  </span>
                  <span className="block truncate font-mono text-[11px] tracking-widest text-white/60 uppercase">{s.codename}</span>
                </span>
                {s.id === current && <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] tracking-widest text-white/80 uppercase">Wearing</span>}
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-cyan-200/15 bg-cyan-950/20 p-3">
          <p className="font-mono text-[10px] tracking-[0.3em] text-cyan-200/70 uppercase">{info.sequence}</p>
          <p className="mt-1 text-sm text-white/80">{info.blurb}</p>
          <ul className="mt-2 space-y-0.5 text-xs text-white/60">
            {hero.powers.slice(0, 3).map((p) => (
              <li key={p}>• {p}</li>
            ))}
          </ul>
        </div>

        <button type="button" data-confirm="1" onClick={() => chooseSuit(focus)} className="mt-4 rounded-full px-5 py-3 font-display text-sm font-bold tracking-[0.2em] text-black uppercase transition hover:brightness-110" style={{ background: hero.accent }}>
          {action}
        </button>
        <p className="mt-2 text-center font-mono text-[10px] tracking-widest text-white/45">↑ ↓ choose · Enter or double-click to confirm</p>
      </section>
    </div>
  );
}
