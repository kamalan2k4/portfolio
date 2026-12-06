"use client";

import { useEffect, useRef, useState } from "react";
import { detectCapability, type Prefs, readPrefs, writePrefs } from "@/world/quality";
import { destinationById, destinations } from "@/content/destinations";
import type { DistrictId } from "@/content/types";
import { DistrictPanel } from "@/world/hud/DistrictPanel";
import { NovaPanel } from "@/world/hud/NovaPanel";
import { Sheet, SheetHeader } from "@/world/hud/Sheet";
import { useWorld } from "@/world/store";
import { cityPlacement } from "../city/CityDistricts";
import { BLOCK_X, BLOCK_Z, blockKind, ISLAND_X, ISLAND_Z, NX, NZ, PITCH_X, PITCH_Z } from "../city/layout";
import { HEROES } from "../heroes";
import { rt, useGame } from "../state";
import { TouchControls } from "./TouchControls";
import { SoundToggle } from "@/components/sound/SoundToggle";
import { sfx } from "@/lib/sound";
import { finishLanding } from "../landing";
import { openSuitSelector, suitInfo } from "../suits";
import { SuitUi } from "./SuitUi";
import { FallDown, FallPrompt } from "./FallHud";
import { SuitupHud } from "./SuitupHud";
import { HeroHud } from "./HeroHud";
import { MusicPlayer } from "./MusicPlayer";
import { MotionLayer, MotionSettings } from "./MotionUi";

const btn = "btn btn-ghost min-h-11 gap-2 bg-black/50 px-3 backdrop-blur-md sm:px-4";

/** The HUD, plus the music player, which stays mounted (and playing) through cinematics. */
export function GameHud(props: { touch: boolean; onExit: () => void; teleport: (id: DistrictId) => void }) {
  const phase = useGame((s) => s.phase);
  const seq = useGame((s) => s.seq);
  const overlay = useWorld((s) => s.overlay);
  return (
    <>
      <HudBody {...props} />
      {(phase === "play" || phase === "landing") && <MusicPlayer visible={phase === "play" && !seq && overlay === "none"} />}
    </>
  );
}

function HudBody({ touch, onExit, teleport }: { touch: boolean; onExit: () => void; teleport: (id: DistrictId) => void }) {
  const heroId = useGame((s) => s.hero);
  const phase = useGame((s) => s.phase);
  const suitUi = useGame((s) => s.suitUi);
  const seq = useGame((s) => s.seq);
  const fall = useGame((s) => s.fall);
  const overlay = useWorld((s) => s.overlay);
  const hero = HEROES[heroId];
  const open = useWorld((s) => s.openOverlay);
  const lastOverlay = useRef(overlay);
  useEffect(() => {
    if (overlay === lastOverlay.current) return;
    if (overlay === "none") sfx.close();
    else sfx.open();
    lastOverlay.current = overlay;
  }, [overlay]);
  if (phase === "landing")
    return (
      <>
        <Welcome />
        <Letterbox on />
        <SkipButton label="Skip landing" onSkip={finishLanding} />
      </>
    );
  if (phase !== "play") return phase === "intro" ? <Intro name={hero.name} accent={hero.accent} tagline={hero.tagline} /> : null;
  if (seq) return <SuitupHud />;
  if (fall === "down") return <FallDown onExit={onExit} />;
  return (
    <>
      {fall === "danger" && suitUi === "none" && <FallPrompt />}
      <Welcome />
      <HeroHud />
      <SpeedLines />
      <SlowMo />
      <Cinematic />
      {touch && overlay === "none" && <TouchControls hero={heroId} />}
      {touch && overlay === "none" && suitUi === "none" && <MotionLayer />}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:p-4">
        <div className="pointer-events-auto flex items-center gap-2">
          <button type="button" className={btn} onClick={openSuitSelector} style={{ borderColor: hero.accent }} title="Change suit (T)">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: hero.accent }} />
            <span className="max-w-[9rem] truncate font-semibold">{hero.name}</span>
            <span className="hidden rounded bg-white/10 px-1.5 font-mono text-[10px] text-white/70 sm:inline">T</span>
            <span className="sr-only">: change suit</span>
          </button>
          <Location />
        </div>
        <nav aria-label="Game controls" className="pointer-events-auto flex flex-wrap justify-end gap-2">
          <button type="button" className={btn} onClick={() => open("map")}>
            Map
          </button>
          <button type="button" className={btn} onClick={() => open("nova")}>
            NOVA
          </button>
          <SoundToggle className={`${btn} w-11 justify-center px-0`} />
          <button type="button" className={touch ? `${btn} w-11 justify-center px-0` : `${btn} hidden sm:inline-flex`} onClick={() => open("help")}>
            {touch ? "⚙" : "?"}
            <span className="sr-only">Controls and settings</span>
          </button>
          <button type="button" className="btn btn-primary min-h-11 px-4" onClick={onExit}>
            Exit
          </button>
        </nav>
      </div>
      {suitUi === "none" && <Reticle />}
      {!touch && suitUi === "none" && <Prompts />}
      <SuitUi />
      <DistrictPanel />
      <NovaPanel />
      <CityMap teleport={teleport} />
      <GameHelp touch={touch} />
    </>
  );
}

function Location() {
  const nearby = useGame((s) => s.nearby);
  return (
    <p className="hidden rounded-xl bg-black/50 px-3 py-2 text-sm backdrop-blur-md md:block" aria-live="polite">
      {nearby ? destinationById(nearby).name : "Neo York"}
    </p>
  );
}

function Reticle() {
  const mode = useGame((s) => s.mode);
  const hero = useGame((s) => s.hero);
  const ring = useRef<HTMLDivElement>(null);
  const fail = useRef<HTMLParagraphElement>(null);
  // Spider-Man: the ring lights up on a surface he can zip to; "no anchor" flashes when a web
  // finds nothing to attach to. Driven per frame from the runtime, outside React.
  useEffect(() => {
    if (hero !== "spiderman") return;
    let raf = 0;
    const tick = () => {
      if (ring.current) ring.current.style.borderColor = rt.aimHit && rt.aimPoint.distanceTo(rt.pos) < 120 ? "rgba(94,234,212,0.95)" : "rgba(255,255,255,0.7)";
      if (fail.current) fail.current.style.opacity = String(Math.min(1, rt.webFail * 2));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [hero]);
  if (mode === "drive") return null;
  return (
    <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
      <div ref={ring} className="h-6 w-6 rounded-full border-2 border-white/70 shadow-[0_0_8px_rgba(0,0,0,0.6)] transition-colors" />
      <div className="absolute top-1/2 left-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      {hero === "spiderman" && (
        <p ref={fail} className="absolute top-8 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-0.5 font-mono text-[10px] tracking-widest whitespace-nowrap text-red-300 uppercase opacity-0">
          No anchor in range
        </p>
      )}
    </div>
  );
}

function Prompts() {
  const nearby = useGame((s) => s.nearby);
  const nearCar = useGame((s) => s.nearCar);
  const vehicle = useGame((s) => s.vehicle) ?? "car";
  const mode = useGame((s) => s.mode);
  const canPerch = useGame((s) => s.canPerch);
  const pending = useGame((s) => s.suitPending);
  const dockIn = useGame((s) => s.dockIn);
  const seqKind = useGame((s) => s.seq);
  const hero = useGame((s) => s.hero);
  const locked = useGame((s) => s.locked);
  const overlay = useWorld((s) => s.overlay);
  if (overlay !== "none") return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center gap-2 px-4 text-sm">
      {!locked && <p className="rounded-full bg-black/60 px-4 py-2 backdrop-blur-md">Click the city to lock the cursor · Esc to release</p>}
      {nearby && mode !== "drive" && (
        <button type="button" className="pointer-events-auto btn btn-primary" onClick={() => useWorld.getState().openPanel(nearby)}>
          <kbd className="rounded border border-night/30 px-1.5 font-mono text-xs">E</kbd> Open {destinationById(nearby).name}
        </button>
      )}
      {dockIn > 0 && !seqKind && (
        <p role="status" className="rounded-full border border-[#ffd27a]/50 bg-black/70 px-4 py-2 text-[#ffd27a] backdrop-blur-md">
          Stark helipad · armour removal in {dockIn} · <kbd className="font-mono">Space</kbd> to keep flying
        </p>
      )}
      {pending && !seqKind && (
        <p role="status" className="rounded-full border border-aqua/40 bg-black/70 px-4 py-2 text-aqua backdrop-blur-md">
          {mode === "drive"
            ? `Leave the vehicle to change into ${suitInfo(pending).label}`
            : hero === "ironman" && mode === "fly"
              ? `Landing to change into ${suitInfo(pending).label}…`
              : mode === "ground"
                ? `Changing into ${suitInfo(pending).label}…`
                : `Land to change into ${suitInfo(pending).label}`}
        </p>
      )}
      {canPerch && !nearby && mode === "ground" && (
        <p className="rounded-full bg-black/60 px-4 py-2 backdrop-blur-md">
          <kbd className="font-mono">E</kbd> Sit on the edge
        </p>
      )}
      {mode === "perch" && (
        <p className="rounded-full bg-black/60 px-4 py-2 backdrop-blur-md">
          <kbd className="font-mono">Space</kbd> {hero === "spiderman" ? "Dive · hold to swing" : hero === "ironman" ? "Take off" : "Jump off"} · <kbd className="font-mono">E</kbd> Stand up
        </p>
      )}
      {(nearCar || mode === "drive") && (
        <p className="rounded-full bg-black/60 px-4 py-2 backdrop-blur-md">
          <kbd className="font-mono">F</kbd> {mode === "drive" ? (vehicle === "bike" ? "Get off the bike" : "Leave the car") : vehicle === "bike" ? "Ride this bike" : "Drive this car"}
        </p>
      )}
    </div>
  );
}

function SpeedLines() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (ref.current) ref.current.style.opacity = String(Math.max(0, Math.min(0.75, (rt.speed - 28) / 60)));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 opacity-0 motion-reduce:hidden"
      style={{ background: "repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.18) 0deg 0.6deg, transparent 0.6deg 7deg)", maskImage: "radial-gradient(circle at center, transparent 32%, black 78%)", WebkitMaskImage: "radial-gradient(circle at center, transparent 32%, black 78%)" }}
    />
  );
}

/** Letterbox bars during a slow-motion orbit (gameplay cinematics). */
/** The arrival title, word by word. */
function Welcome() {
  const welcome = useGame((s) => s.welcome);
  if (welcome === 0) return null;
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-[13vh] bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.55),transparent_70%)] py-8 text-center">
      <p className="uv-title font-display text-4xl font-bold tracking-[0.16em] text-white sm:text-6xl">
        {"WELCOME TO MY WORLD".split(" ").map((w, i) => (
          <span key={w} className="uv-word mx-[0.22em]" style={{ animationDelay: `${i * 0.14}s` }}>
            {w}
          </span>
        ))}
      </p>
      {welcome === 2 && <p className="uv-reveal mt-4 font-mono text-sm font-bold tracking-[0.42em] text-white/90 uppercase [text-shadow:0_0_14px_rgba(34,211,238,0.9),0_0_4px_rgba(0,0,0,0.9)] sm:text-base">Explore it your way</p>}
    </div>
  );
}

/** Skips a cinematic: the button, Escape, Enter or Space. */
export function SkipButton({ label, onSkip }: { label: string; onSkip: () => void }) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        onSkip();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [onSkip]);
  return (
    <button type="button" onClick={onSkip} className="pointer-events-auto absolute right-5 bottom-[calc(11vh+1rem)] z-10 rounded-full border border-white/25 bg-black/50 px-4 py-2 font-mono text-xs tracking-[0.3em] text-white/80 uppercase backdrop-blur-md transition hover:border-white/60 hover:text-white">
      {label} <span aria-hidden>▸▸</span>
      <span className="ml-2 hidden text-white/40 sm:inline">Esc</span>
    </button>
  );
}

function Cinematic() {
  const on = useGame((s) => s.cinematic);
  return <Letterbox on={on} />;
}

function Letterbox({ on }: { on: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`absolute inset-x-0 top-0 h-[11vh] bg-black transition-transform duration-500 ease-out ${on ? "translate-y-0" : "-translate-y-full"}`} />
      <div className={`absolute inset-x-0 bottom-0 h-[11vh] bg-black transition-transform duration-500 ease-out ${on ? "translate-y-0" : "translate-y-full"}`} />
    </div>
  );
}

function SlowMo() {
  const slowmo = useGame((s) => s.slowmo);
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${slowmo ? "opacity-100" : "opacity-0"}`} style={{ boxShadow: "inset 0 0 220px 40px rgba(0, 20, 60, 0.75)" }}>
      <p className="absolute top-20 left-1/2 -translate-x-1/2 font-mono text-xs tracking-[0.4em] text-aqua">SLOW MOTION</p>
    </div>
  );
}

/** Letterbox bars and a title card while the camera circles the hero. */
function Intro({ name, accent, tagline }: { name: string; accent: string; tagline: string }) {
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-x-0 top-0 h-[12vh] bg-black" />
      <div className="absolute inset-x-0 bottom-0 h-[12vh] bg-black" />
      <div className="absolute inset-x-0 bottom-[16vh] px-6 text-center">
        <p className="font-mono text-xs tracking-[0.5em]" style={{ color: accent }}>
          NOW PLAYING
        </p>
        <h2 className="mt-2 font-display text-5xl font-bold tracking-tight sm:text-7xl" style={{ textShadow: `0 0 40px ${accent}aa` }}>
          {name}
        </h2>
        <p className="mt-2 text-stone/80">{tagline}</p>
      </div>
    </div>
  );
}

const span = 2 * (Math.max(ISLAND_X, ISLAND_Z) + 10);
const pct = (v: number) => `${((v + span / 2) / span) * 100}%`;

/** City map: blocks, districts, your position; tap a district to fast-travel there. */
function CityMap({ teleport }: { teleport: (id: DistrictId) => void }) {
  const open = useWorld((s) => s.overlay === "map");
  const close = useWorld((s) => s.closeOverlay);
  const me = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const tick = () => {
      if (me.current) {
        me.current.style.left = pct(rt.pos.x);
        me.current.style.top = pct(rt.pos.z);
        me.current.style.transform = `translate(-50%, -50%) rotate(${-rt.yaw}rad)`;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open]);
  const blocks = [];
  for (let i = -NX; i <= NX; i++) for (let j = -NZ; j <= NZ; j++) blocks.push({ i, j, kind: blockKind(i, j) });
  const go = (id: DistrictId) => {
    close();
    teleport(id);
  };
  return (
    <Sheet open={open} onClose={close} labelledBy="citymap-title" variant="center">
      <SheetHeader id="citymap-title" eyebrow="Fast travel" title="City map" onClose={close} />
      <div className="grid gap-4 overflow-y-auto p-4 sm:grid-cols-[1fr_220px] sm:p-5">
        <div className="relative mx-auto aspect-square w-full max-w-[440px] rounded-xl bg-[#0b1630]">
          <svg viewBox={`${-span / 2} ${-span / 2} ${span} ${span}`} className="absolute inset-0 h-full w-full" aria-hidden>
            {blocks.map((b) => (
              <rect key={`${b.i},${b.j}`} x={b.i * PITCH_X - BLOCK_X / 2} y={b.j * PITCH_Z - BLOCK_Z / 2} width={BLOCK_X} height={BLOCK_Z} rx={2} fill={b.kind === "park" ? "#163d24" : b.kind === "landmark" ? "#3a3157" : b.kind === "square" ? "#5a2440" : "#1d2335"} />
            ))}
          </svg>
          {destinations.map((d) => {
            const [x, z] = cityPlacement(d.id).position;
            return (
              <button key={d.id} type="button" tabIndex={-1} aria-hidden onClick={() => go(d.id)} style={{ left: pct(x), top: pct(z) }} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full p-1">
                <span className="block h-4 w-4 rounded-full border-2 border-black shadow-lg" style={{ background: d.accent }} />
                <span className="absolute top-full left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-black/70 px-1 text-[10px] font-semibold">{d.short}</span>
              </button>
            );
          })}
          <div ref={me} aria-hidden className="pointer-events-none absolute h-0 w-0 border-x-[7px] border-b-[14px] border-x-transparent border-b-white" />
        </div>
        <ul className="space-y-1" aria-label="Districts">
          {destinations.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => go(d.id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/5">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: d.accent }} />
                <span className="text-sm font-semibold">
                  <span className="sr-only">Travel to </span>
                  {d.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <a href="https://csbros.in" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-10 px-4 text-sm">
            CSBROS site ↗
          </a>
          <a href="https://blogs-of-kamal.vercel.app" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-10 px-4 text-sm">
            Blog ↗
          </a>
        </div>
      </div>
    </Sheet>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="w-20 font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex rounded-full border border-white/15 p-0.5">
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={`rounded-full px-3 py-1 text-xs font-semibold transition ${v === value ? "bg-white text-black" : "text-white/75 hover:text-white"}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Quality and motion, saved on this device; quality applies at once (anti-aliasing on the next visit). */
function Settings() {
  const [prefs, setPrefs] = useState<Prefs>(() => readPrefs());
  const update = (p: Partial<Prefs>) => {
    writePrefs(p);
    setPrefs((cur) => ({ ...cur, ...p }));
    const c = detectCapability();
    useWorld.setState({ quality: c.level, reducedMotion: c.reducedMotion });
  };
  return (
    <section aria-label="Settings" className="space-y-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
      <Segmented label="Quality" value={prefs.quality} options={[["auto", "Auto"], ["high", "High"], ["balanced", "Balanced"], ["low", "Low"]]} onChange={(quality) => update({ quality })} />
      <Segmented label="Motion" value={prefs.motion} options={[["auto", "System"], ["full", "Full"], ["reduced", "Reduced"]]} onChange={(motion) => update({ motion })} />
      <p className="text-xs text-stone-dim">Reduced motion skips the cinematics (suits change with a quick scan) and calms the camera.</p>
    </section>
  );
}

function GameHelp({ touch }: { touch: boolean }) {
  const open = useWorld((s) => s.overlay === "help");
  const close = useWorld((s) => s.closeOverlay);
  const hero = HEROES[useGame((s) => s.hero)];
  return (
    <Sheet open={open} onClose={close} labelledBy="gamehelp-title" variant="center">
      <SheetHeader id="gamehelp-title" eyebrow={hero.name} title="Controls & settings" onClose={close} />
      <div className="space-y-4 overflow-y-auto p-5 text-sm">
        <Settings />
        {touch && <MotionSettings />}
        {touch ? (
          <p>Left stick to move (push all the way to sprint). Drag anywhere to look. The buttons on the right change with your hero: jump or swing, attack, fly up and down, drive, and open districts. With motion controls on, tilt the phone to steer, fly and swing.</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
            {hero.controls.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>
                  <kbd className="rounded border border-white/25 px-2 py-0.5 font-mono text-xs">{k}</kbd>
                </dt>
                <dd className="text-stone/85">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="text-stone-dim">Every portfolio district is a plaza in the city. Walk onto it and open it, or use the map to travel instantly.</p>
      </div>
    </Sheet>
  );
}
