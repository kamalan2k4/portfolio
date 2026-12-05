"use client";

import { HERO_ORDER, HEROES } from "../heroes";
import { useGame } from "../state";

/** Hero select: the chosen hero is shown live in 3D behind this panel. Fits phone, tablet and laptop screens. */
export function CharacterSelect({ ready, touch, onPlay, onExit }: { ready: boolean; touch: boolean; onPlay: () => void; onExit: () => void }) {
  const heroId = useGame((s) => s.hero);
  const setHero = useGame((s) => s.setHero);
  const hero = HEROES[heroId];
  return (
    <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-gradient-to-t from-black/85 via-black/10 to-black/60 p-3 sm:p-5 lg:flex-row lg:items-stretch lg:bg-gradient-to-r lg:from-black/85 lg:via-black/30 lg:to-transparent">
      <section aria-labelledby="select-title" className="flex min-h-0 flex-col gap-3 lg:max-h-full lg:w-[380px] lg:overflow-y-auto lg:pr-1 xl:w-[420px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Kamalan C S · the city</p>
            <h2 id="select-title" className="mt-1 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Choose your hero
            </h2>
          </div>
          <button type="button" className="btn btn-ghost min-h-10 shrink-0 px-4" onClick={onExit}>
            Exit
          </button>
        </div>

        <ul role="radiogroup" aria-label="Heroes" className="-mx-1 grid grid-cols-2 gap-2 px-1 lg:grid-cols-1">
          {HERO_ORDER.map((id) => {
            const h = HEROES[id];
            const active = id === heroId;
            return (
              <li key={id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setHero(id)}
                  className={`flex h-full w-full flex-col gap-1 rounded-2xl border p-3 text-left backdrop-blur-md transition-colors sm:p-4 ${active ? "bg-black/65" : "border-white/15 bg-black/35 hover:bg-black/50"}`}
                  style={active ? { borderColor: h.accent, boxShadow: `0 0 0 1px ${h.accent}, 0 0 28px ${h.accent}40` } : undefined}
                >
                  <span className="font-display text-lg font-bold sm:text-xl" style={{ color: active ? h.accent : undefined }}>
                    {h.name}
                  </span>
                  <span className="text-xs text-stone/85 sm:text-sm">{h.tagline}</span>
                  {active && (
                    <ul className="mt-1 hidden space-y-0.5 text-xs text-stone/75 [@media(min-height:600px)]:block">
                      {h.powers.map((p) => (
                        <li key={p}>• {p}</li>
                      ))}
                    </ul>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {!touch && (
          <section aria-label={`${hero.name} controls`} className="hidden rounded-2xl border border-white/10 bg-black/50 p-3 backdrop-blur-md lg:block">
            <h3 className="mb-2 text-xs font-semibold tracking-widest text-stone/70 uppercase">Controls</h3>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-xs">
              {hero.controls.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="whitespace-nowrap">
                    <kbd className="rounded border border-white/25 bg-white/5 px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd>
                  </dt>
                  <dd className="leading-snug text-stone/80">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </section>

      <div className="flex flex-col items-stretch gap-2 lg:justify-end">
        {touch && <p className="text-center text-xs text-stone/70">Left stick moves · drag to look · buttons on the right do the rest</p>}
        <button type="button" disabled={!ready} onClick={onPlay} className="btn btn-primary h-14 w-full text-lg disabled:opacity-60 lg:w-72" style={{ background: hero.accent, color: "#07110d" }}>
          {ready ? `Play as ${hero.name}` : "Suiting up…"}
        </button>
      </div>
    </div>
  );
}
