"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GamePortal, LaunchFallback, loadGame, useGameLauncher } from "@/components/home/WorldLauncher";
import { SoundToggle } from "@/components/sound/SoundToggle";
import { activationSurge, gatewayPad, titleChime } from "@/lib/music";
import { onSoundChange, sfx, soundEnabled, unlockSound } from "@/lib/sound";
import { CosmosCanvas } from "./CosmosCanvas";

/**
 * The home page: a cosmic gateway into Kamalan's world.
 * Two lines of story, the title, then the energy gate. Entering plays the activation, a
 * white flash, and hands over to the dimensional fall. Everything is skippable, the site's
 * own motion and sound toggles are remembered, and visitors get the projects and
 * contact one click away at every moment.
 */

const MOTION_KEY = "kcs-motion";
/** When each step of the sequence begins (ms): line 1 in/out, line 2 in/out, title, subtitle, gate. */
// The same on every visit: a repeat visitor uses "Skip intro" rather than getting a cut-down story.
const SEQUENCE = [500, 3300, 3900, 7100, 7700, 8900, 9700];

// The site's own reduce-motion switch (on top of the OS setting), shared via localStorage.
const motionListeners = new Set<() => void>();
const readMotion = () => {
  try {
    const m = localStorage.getItem(MOTION_KEY);
    return m === "reduced" || (m !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
};
const subscribeMotion = (fn: () => void) => {
  motionListeners.add(fn);
  const mq = matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", fn);
  return () => {
    motionListeners.delete(fn);
    mq.removeEventListener("change", fn);
  };
};
const setMotion = (reduced: boolean) => {
  try {
    localStorage.setItem(MOTION_KEY, reduced ? "reduced" : "full");
  } catch {
    /* private mode */
  }
  motionListeners.forEach((fn) => fn());
};

const QUICK = [
  { href: "/projects", label: "Projects" },
  { href: "/contact", label: "Contact" },
  { href: "/about", label: "About" },
];

export function UniverseGateway() {
  const reduced = useSyncExternalStore(subscribeMotion, readMotion, () => false);
  const [step, setStep] = useState(0);
  const [activating, setActivating] = useState(false);
  const [flash, setFlash] = useState(false);
  const warp = useRef(0);
  const { mode, enter, exit, fail } = useGameLauncher({ forceReducedMotion: reduced });
  const open = mode.state === "open";

  // --- the text sequence ---
  useEffect(() => {
    if (open) return;
    const schedule = reduced ? [0, 0, 0, 0, 0, 0, 0] : SEQUENCE;
    const timers = schedule.map((ms, i) => window.setTimeout(() => setStep((s) => Math.max(s, i + 1)), ms));
    return () => timers.forEach(clearTimeout);
  }, [reduced, open]);

  useEffect(() => {
    if (step === 5) titleChime();
  }, [step]);

  // Deep link: /#explore goes straight in (on load, or when the hash changes to it, e.g. Forward).
  useEffect(() => {
    const check = () => {
      if (location.hash === "#explore") void enter();
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [enter]);

  // --- the gateway's music: starts on the first gesture (browsers require one), pauses while inside ---
  const stopPad = useRef<(() => void) | null>(null);
  const startPad = useCallback(() => {
    if (stopPad.current || !soundEnabled()) return;
    unlockSound();
    let tries = 0;
    const attempt = () => {
      if (stopPad.current) return;
      const stop = gatewayPad();
      if (stop) stopPad.current = stop;
      else if (++tries < 8) window.setTimeout(attempt, 120);
    };
    attempt();
  }, []);
  const endPad = useCallback(() => {
    stopPad.current?.();
    stopPad.current = null;
  }, []);
  useEffect(() => {
    if (open || activating) {
      endPad();
      return;
    }
    const first = () => startPad();
    window.addEventListener("pointerdown", first);
    window.addEventListener("keydown", first);
    const off = onSoundChange((on) => (on ? startPad() : endPad()));
    return () => {
      window.removeEventListener("pointerdown", first);
      window.removeEventListener("keydown", first);
      off();
    };
  }, [open, activating, startPad, endPad]);
  useEffect(() => endPad, [endPad]);

  // Back from the city: reset the gate.
  useEffect(() => {
    if (open) return;
    warp.current = 0;
    const id = window.setTimeout(() => {
      setActivating(false);
      setFlash(false);
    }, 0);
    return () => clearTimeout(id);
  }, [open]);

  // Fetch the game while the story plays, so ENTER goes straight into the fall.
  useEffect(() => {
    if (step < 3) return;
    const id = window.setTimeout(() => void loadGame(), 300);
    return () => clearTimeout(id);
  }, [step]);

  const skip = () => {
    sfx.click();
    setStep(7);
  };

  const activate = async () => {
    if (activating) return;
    unlockSound();
    sfx.click();
    void loadGame();
    if (reduced) {
      await enter();
      return;
    }
    setActivating(true);
    endPad();
    activationSurge(1.5);
    warp.current = 1;
    window.setTimeout(() => setFlash(true), 1000);
    window.setTimeout(async () => {
      const ok = await enter();
      // (The game chunk was preloaded during the intro, so the fall starts straight away.)
      if (!ok) {
        warp.current = 0;
        setActivating(false);
        setFlash(false);
      }
    }, 1700);
  };

  const anim = (cls: string) => (reduced ? "" : cls);
  const line = (inStep: number, text: string) =>
    step >= inStep && step < inStep + 2 ? (
      <p key={text} className={`absolute inset-x-0 font-display text-2xl font-medium tracking-wide text-white/90 sm:text-4xl ${step === inStep + 1 ? anim("uv-line-out") : anim("uv-line-in")}`}>
        {text}
      </p>
    ) : null;

  return (
    <main id="main" className={`fixed inset-0 overflow-hidden bg-[#04020b] text-white ${open ? "invisible" : ""}`}>
      {/* Paused (and the page hidden) while the game is open on top: nobody can see it. */}
      <CosmosCanvas warp={warp} still={reduced} paused={open} />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.75)_100%)]" />

      {/* Top bar: who this is, and the quick shortcuts. */}
      <header className={`absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 p-4 transition-opacity duration-700 sm:p-6 ${activating ? "opacity-0" : "opacity-100"}`}>
        <p className="text-sm leading-tight text-white/70">
          <span className="block font-display font-bold tracking-wide text-white">Kamalan C S</span>
          <span className="text-xs text-white/50">Software Engineer · Full-stack &amp; AI</span>
        </p>
        <div className="flex items-center gap-2">
          <nav aria-label="Quick access" className="hidden items-center gap-1 md:flex">
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} onMouseEnter={() => sfx.hover()} className="rounded-full px-3 py-2 text-sm text-white/65 transition hover:bg-white/10 hover:text-white">
                {q.label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            aria-pressed={reduced}
            onClick={() => setMotion(!reduced)}
            title={reduced ? "Reduced motion is on" : "Reduce motion"}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/5 text-white/75 backdrop-blur transition hover:text-white"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {reduced ? <path d="M6 12h12" /> : <path d="M3 12c3-6 6 6 9 0s6 6 9 0" />}
            </svg>
            <span className="sr-only">{reduced ? "Allow motion" : "Reduce motion"}</span>
          </button>
          <SoundToggle className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/5 text-white/75 backdrop-blur transition hover:text-white" />
        </div>
      </header>

      {/* The story and the gate. */}
      <section aria-labelledby="universe-title" className="absolute inset-0 grid place-items-center px-6 text-center">
        <div className={`relative w-full max-w-4xl transition-all duration-700 ${activating ? "scale-110 opacity-0 blur-md" : ""}`}>
          <div aria-hidden className="relative h-12 sm:h-14 [@media(max-height:32rem)]:h-9">
            {line(1, "Every universe has a story.")}
            {line(3, "Beyond the ordinary lies a world yet to be explored.")}
          </div>
          <h1 id="universe-title" className={`mt-2 font-display text-5xl font-bold tracking-[0.12em] sm:text-7xl md:text-8xl [@media(max-height:32rem)]:text-4xl ${step >= 5 ? anim("uv-reveal") : "opacity-0"}`}>
            <span className="uv-gradient-text">KAMALAN&apos;S UNIVERSE</span>
          </h1>
          <p className="sr-only">Portfolio of Kamalan C S, software engineer: full-stack, AI and cloud. Explore it as a playable 3D world, or use the quick links for projects and contact.</p>
          <p className={`mt-5 text-base text-white/70 sm:text-lg [@media(max-height:32rem)]:mt-2 [@media(max-height:32rem)]:text-sm ${step >= 6 ? anim("uv-line-in") : "opacity-0"}`}>Brace yourself. You&apos;re about to enter my world.</p>
          <div className={`relative mx-auto mt-10 w-fit sm:mt-12 [@media(max-height:32rem)]:mt-4 ${step >= 7 ? anim("uv-line-in") : "pointer-events-none opacity-0"}`}>
            <div className={activating ? "uv-implode-run" : ""}>
              <button type="button" onClick={activate} onMouseEnter={() => sfx.hover()} onFocus={() => void loadGame()} className="uv-gate group relative isolate rounded-full px-9 py-4 sm:px-12 sm:py-5" disabled={activating}>
                <span aria-hidden className="uv-gate-ring absolute -inset-[2px] -z-10 rounded-full" />
                <span aria-hidden className="absolute inset-0 -z-10 rounded-full bg-[#0b0520]/90" />
                <span className="font-display text-sm font-bold tracking-[0.22em] whitespace-nowrap text-white sm:text-base sm:tracking-[0.35em]">ENTER THE UNIVERSE</span>
              </button>
            </div>
            {activating && <span aria-hidden className="uv-shock pointer-events-none absolute top-1/2 left-1/2 h-[220vmax] w-[220vmax] rounded-full" />}
          </div>
          {/* Reduced motion shortens the cinematics: say so, and offer the full version. */}
          {reduced && step >= 7 && !activating && (
            <p className="mx-auto mt-5 max-w-sm text-xs text-white/55 [@media(max-height:32rem)]:mt-2">
              Reduced motion is on, so the falling and suit-up cinematics will be skipped.{" "}
              <button type="button" onClick={() => setMotion(false)} className="text-aqua underline underline-offset-2 hover:text-white">
                Play the full cinematics
              </button>
            </p>
          )}
        </div>

        {/* Shown at once (even mid-intro, or on a deep link) when the 3D world can't run. */}
        {(mode.state === "unsupported" || mode.state === "failed") && (
          <div className="absolute inset-x-0 bottom-[7vh] z-10 mx-auto max-w-md rounded-xl border border-amber/30 bg-black/70 px-4 py-3 text-center backdrop-blur-md">
            <LaunchFallback mode={mode} />
          </div>
        )}
      </section>

      {/* Bottom: skip the story, and quick access on small screens. */}
      <footer className={`absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 p-4 transition-opacity duration-700 sm:p-6 ${activating ? "opacity-0" : ""}`}>
        <nav aria-label="Quick access" className="flex flex-wrap gap-1 md:hidden">
          {QUICK.map((q) => (
            <Link key={q.href} href={q.href} className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70">
              {q.label}
            </Link>
          ))}
        </nav>
        <p className="hidden text-xs text-white/40 md:block">Move with WASD · look with the mouse</p>
        {step < 7 && (
          <button type="button" onClick={skip} className="shrink-0 rounded-full border border-white/20 bg-black/40 px-4 py-2 font-mono text-xs tracking-[0.3em] text-white/75 uppercase backdrop-blur transition hover:text-white">
            Skip intro <span aria-hidden>▸▸</span>
          </button>
        )}
      </footer>

      <div aria-hidden className={`pointer-events-none absolute inset-0 z-20 bg-[radial-gradient(circle_at_center,#2a1060_0%,#04020b_70%)] transition-opacity ease-in ${flash ? "opacity-100 duration-500" : "opacity-0 duration-700"}`} />
      <GamePortal mode={mode} exit={exit} fail={fail} entry="universe" />
    </main>
  );
}
