"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { stopMix } from "./audio";
import type { DistrictId } from "@/content/types";
import type { Capability } from "@/world/quality";
import { disposeExhibitTextures } from "@/world/scene/exhibitTexture";
import { useWorld } from "@/world/store";
import { cityPlacement } from "./city/CityDistricts";
import { buildings, supportBelow } from "./city/layout";
import GameScene, { type GameQuality } from "./GameScene";
import { CharacterSelect } from "./hud/CharacterSelect";
import { GameHud } from "./hud/GameHud";
import { pad, resetPad } from "./input";
import { resetRuntime, rt, useGame } from "./state";
import { cars } from "./vehicles";
import DimensionalFall from "@/experience/DimensionalFall";
import { opening, startLanding } from "./landing";
import { chooseSuit, offerIdentity, openSuitSelector, reducedMotion as suitMotionPref, resetTransform, suitSwap, transform } from "./suits";
import { avatar, resetSeq, seq, skipSeq } from "./suitup/seq";
import { impactSpeed, inDanger, rescue, resetRescue } from "./suitup/rescue";
import { film, resetFilm } from "./film";
import { playStarkTrailer, prepareTrailer, startTrailer, stopTrailer, trailer } from "./trailer/starkTrailer";
import { playSpiderTrailer, prepareSpiderTrailer, SPIDER_TIMELINE, spiderTrailer, startSpiderTrailer, stopSpiderTrailer } from "./trailer/spiderTrailer";
import { PAD, UNITS, WALK } from "./suitup/dock";
import { director, endShot } from "./stunts/director";
import { way } from "./Wayfinding";
import { ctl, resetControls } from "./motion/adapters";
import { useMotionPrefs } from "./motion/prefs";
import { motion, recenter, resetMotionInput } from "./motion/sensors";
import { startMotion, stopMotion, useMotionUi } from "./motion/ui";
import { DebugPanel } from "./debug/DebugPanel";
import { DEBUG_ENABLED, diag } from "./debug/diag";

const QUALITY: Record<Capability["level"], GameQuality> = {
  high: { dpr: [1, 1.75], antialias: true, texScale: 1, bloom: true },
  balanced: { dpr: [1, 1.4], antialias: true, texScale: 0.75, bloom: true },
  low: { dpr: [0.7, 1], antialias: false, texScale: 0.5, bloom: false },
};

/**
 * The playable city. `entry`:
 * - "universe": the story opening (dimensional fall, then the landing as the human);
 * - "select": straight to the hero select.
 */
export default function GameExperience({ capability, onExit, entry = "universe" }: { capability: Capability; onExit: () => void; entry?: "universe" | "select" }) {
  const [ready, setReady] = useState(false);
  const [fallDone, setFallDone] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [contextLost, setContextLost] = useState(false);
  const phase = useGame((s) => s.phase);
  const root = useRef<HTMLDivElement>(null);
  const touch = capability.coarsePointer;
  // Live settings (the controls sheet can change them mid-game).
  const level = useWorld((s) => s.quality);
  const reducedNow = useWorld((s) => s.reducedMotion);
  // A panel, the map or the help sheet is open: the game is on hold (no input), so stop
  // re-rendering it underneath; the last frame stays on screen.
  const overlayOpen = useWorld((s) => s.overlay !== "none");

  useEffect(() => {
    // Dev-only inspection hook for automated play tests.
    (window as unknown as { __hero?: unknown }).__hero = { rt, cars, pad, opening, game: useGame, seq, avatar, way, director, suits: { chooseSuit, transform, skipSeq, reducedMotion: suitMotionPref, suitSwap }, dock: { PAD, WALK, UNITS }, city: { buildings, supportBelow }, rescue: { rescue, inDanger, impactSpeed }, film, trailer: { state: trailer, play: playStarkTrailer, prepare: prepareTrailer, start: startTrailer, stop: stopTrailer }, spiderTrailer: { state: spiderTrailer, play: playSpiderTrailer, prepare: prepareSpiderTrailer, start: startSpiderTrailer, stop: stopSpiderTrailer, timeline: SPIDER_TIMELINE }, motion: { motion, ctl, prefs: useMotionPrefs, ui: useMotionUi, recenter, startMotion }, diag };
    const [x, z] = cityPlacement("arrival").viewpoint;
    // Fresh start on every mount (cold or warm): no stale cinematic, time scale or input.
    resetRuntime(x, z);
    resetSeq();
    endShot();
    director.cool = {};
    resetTransform();
    resetRescue();
    resetFilm();
    suitSwap.active = false;
    resetPad();
    resetMotionInput();
    resetControls();
    const story = entry === "universe";
    useGame.setState({
      phase: story ? (capability.reducedMotion ? "play" : "fall") : "select",
      hero: story ? "human" : useGame.getState().hero,
      welcome: story && capability.reducedMotion ? 2 : 0,
      suitUi: "none",
      slowmo: false,
      mode: "ground",
      nearby: null,
      nearCar: false,
      cinematic: false,
      seq: null,
      seqBeat: -1,
      seqLocked: 0,
    });
    useWorld.setState({ ...useWorld.getInitialState(), quality: capability.level, reducedMotion: capability.reducedMotion });
    // Backgrounding the tab drops held keys and touches, so nothing keeps moving on return.
    const onHidden = () => document.hidden && resetPad();
    document.addEventListener("visibilitychange", onHidden);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    root.current?.focus();
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      document.documentElement.style.overflow = prev;
      resetPad();
      stopMotion();
      disposeExhibitTextures();
      if (document.pointerLockElement) document.exitPointerLock();
      useWorld.setState(useWorld.getInitialState());
    };
  }, [capability, entry]);

  // Reduced motion skips the opening: offer the identity choice once the welcome has been read.
  useEffect(() => {
    if (entry !== "universe" || !capability.reducedMotion) return;
    const id = setTimeout(() => {
      useGame.getState().set({ welcome: 0 });
      offerIdentity();
    }, 3500);
    return () => clearTimeout(id);
  }, [entry, capability]);

  // Dev playback of the trailers: `?trailer=stark` or `?trailer=spider` plays it once the game is in play.
  useEffect(() => {
    const which = new URLSearchParams(window.location.search).get("trailer");
    if (process.env.NODE_ENV === "production" || (which !== "stark" && which !== "spider")) return;
    let fired = false;
    return useGame.subscribe((s) => {
      if (fired || s.phase !== "play" || s.suitUi !== "none") return;
      fired = true;
      setTimeout(() => void (which === "stark" ? playStarkTrailer() : playSpiderTrailer()).catch(() => {}), 600);
    });
  }, []);

  // The fall ends (or is skipped) → once the city is ready, the arrival begins.
  useEffect(() => {
    if (fallDone && ready && useGame.getState().phase === "fall") {
      startLanding();
      useGame.getState().setPhase("landing");
    }
  }, [fallDone, ready]);

  /** Puts the hero on a district's plaza, facing its landmark. */
  const teleport = useCallback((id: DistrictId) => {
    if (rt.mode === "drive" && rt.car >= 0) cars[rt.car].state = "parked";
    rt.car = -1;
    const [x, z] = cityPlacement(id).viewpoint;
    rt.pos.set(x, 0, z);
    rt.vel.set(0, 0, 0);
    rt.mode = "ground";
    rt.yaw = 0;
    rt.camYaw = 0;
    rt.camPitch = -0.1;
  }, []);

  // Switching heroes drops any ability state the new hero doesn't have (flight, swinging, wall-crawl).
  useEffect(
    () =>
      useGame.subscribe((s, prev) => {
        if (s.hero === prev.hero) return;
        if (rt.mode !== "drive") rt.mode = rt.grounded ? "ground" : "air";
        rt.stunt.t = 1;
          }),
    [],
  );

  // Panels and the map request travel through the shared world store.
  useEffect(
    () =>
      useWorld.subscribe((s, prev) => {
        if (s.travel && s.travel.nonce !== prev.travel?.nonce) {
          const id = s.travel.id;
          teleport(id);
          setTimeout(() => useWorld.getState().openPanel(id), 350);
        }
      }),
    [teleport],
  );

  // Keyboard shortcuts for overlays; opening one releases the cursor so the UI is clickable.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || useGame.getState().phase !== "play" || useGame.getState().seq) return;
      const w = useWorld.getState();
      if (w.overlay !== "none") return;
      if (e.code === "KeyT") {
        if (useGame.getState().suitUi === "none") openSuitSelector();
        return;
      }
      if (useGame.getState().suitUi !== "none") return;
      if (e.code === "KeyM") w.openOverlay("map");
      else if (e.code === "KeyH") w.openOverlay("help");
    };
    window.addEventListener("keydown", down);
    const unsub = useWorld.subscribe((s, prev) => {
      if (s.overlay !== "none" && prev.overlay === "none") {
        resetPad();
        // Rendering pauses under the panel; silence the engine/wind loops instead of holding them.
        stopMix();
        if (document.pointerLockElement) document.exitPointerLock();
      }
    });
    const unsubSuit = useGame.subscribe((s, prev) => {
      if (s.suitUi !== "none" && prev.suitUi === "none") {
        resetPad();
        if (document.pointerLockElement) document.exitPointerLock();
      }
    });
    return () => {
      window.removeEventListener("keydown", down);
      unsub();
      unsubSuit();
    };
  }, []);

  const play = () => {
    if (capability.reducedMotion) return useGame.getState().setPhase("play");
    useGame.getState().setPhase("intro");
    setTimeout(() => useGame.getState().phase === "intro" && useGame.getState().setPhase("play"), 2600);
  };

  return (
    <div ref={root} tabIndex={-1} role="application" aria-roledescription="3D hero game" aria-label="Hero mode: explore the portfolio city" className="fixed inset-0 z-50 select-none bg-black outline-none" onDragStart={(e) => e.preventDefault()}>
      <GameScene
        key={generation}
        quality={QUALITY[level]}
        reducedMotion={reducedNow}
        paused={(phase === "fall" && ready) || (overlayOpen && phase === "play")}
        onReady={() => setReady(true)}
        onContextLost={() => setContextLost(true)}
      />
      {phase === "select" && <CharacterSelect ready={ready} touch={touch} onPlay={play} onExit={onExit} />}
      <GameHud touch={touch} onExit={onExit} teleport={teleport} />
      {DEBUG_ENABLED && <DebugPanel />}
      {phase === "fall" && !fallDone && <DimensionalFall dpr={QUALITY[level].dpr} onDone={() => setFallDone(true)} />}
      {!ready && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black" role="status">
          <div className="text-center">
            <span className="mx-auto mb-4 block h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-aqua motion-reduce:animate-none" />
            <p className="font-display text-lg">{fallDone ? "Arriving…" : "Lighting up the city…"}</p>
          </div>
        </div>
      )}
      {contextLost && (
        <div role="alertdialog" aria-labelledby="game-ctx" className="absolute inset-0 grid place-items-center bg-black/90 p-6 text-center">
          <div>
            <h2 id="game-ctx" className="font-display text-xl font-bold">
              The 3D view was paused by your device
            </h2>
            <button
              type="button"
              className="btn btn-primary mt-4"
              onClick={() => {
                setContextLost(false);
                setReady(false);
                setGeneration((g) => g + 1);
              }}
            >
              Restart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
