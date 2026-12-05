"use client";

import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Capability } from "@/world/quality";

export const loadGame = () => import("@/game/GameExperience");
const GameExperience = lazy(loadGame);

export type LaunchMode = { state: "idle" } | { state: "open"; capability: Capability } | { state: "unsupported" } | { state: "failed" };

class GameBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("City failed to start", error);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** While the city is open, the page behind it can't be focused, selected or dragged. */
function usePageInert(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const page = [...document.body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !el.hasAttribute("data-game-root"));
    page.forEach((el) => el.setAttribute("inert", ""));
    window.getSelection()?.removeAllRanges();
    (document.activeElement as HTMLElement | null)?.blur?.();
    return () => page.forEach((el) => el.removeAttribute("inert"));
  }, [active]);
}

/**
 * Opens the playable city on demand (#explore in the URL, so Back closes it).
 * `forceReducedMotion` lets the site's own motion toggle override the OS setting.
 */
export function useGameLauncher({ forceReducedMotion = false }: { forceReducedMotion?: boolean } = {}) {
  const [mode, setMode] = useState<LaunchMode>({ state: "idle" });

  const enter = useCallback(async () => {
    performance.mark("world:request");
    const { detectCapability } = await import("@/world/quality");
    const capability = detectCapability();
    if (!capability.webgl) {
      setMode({ state: "unsupported" });
      return false;
    }
    if (forceReducedMotion) capability.reducedMotion = true;
    setMode({ state: "open", capability });
    if (location.hash !== "#explore") history.pushState({ world: true }, "", "#explore");
    return true;
  }, [forceReducedMotion]);

  const exit = useCallback(() => {
    setMode({ state: "idle" });
    if (location.hash === "#explore") history.back();
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (location.hash !== "#explore") setMode((m) => (m.state === "open" ? { state: "idle" } : m));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  usePageInert(mode.state === "open");
  return { mode, enter, exit, fail: useCallback(() => setMode({ state: "failed" }), []) };
}

/** The game, portalled over the page while open. */
export function GamePortal({ mode, exit, fail, entry = "universe" }: { mode: LaunchMode; exit: () => void; fail: () => void; entry?: "universe" | "select" }) {
  if (mode.state !== "open") return null;
  return createPortal(
    <div data-game-root>
      <GameBoundary onError={fail}>
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 grid place-items-center bg-black" role="status">
              <p className="font-display text-lg">Opening the universe…</p>
            </div>
          }
        >
          <GameExperience capability={mode.capability} onExit={exit} entry={entry} />
        </Suspense>
      </GameBoundary>
    </div>,
    document.body,
  );
}

/** Shown when the 3D world can't run: everything is still available as pages. */
export function LaunchFallback({ mode }: { mode: LaunchMode }) {
  if (mode.state !== "unsupported" && mode.state !== "failed") return null;
  return (
    <p role="alert" className="w-full text-sm text-amber">
      {mode.state === "unsupported" ? "Your browser or device can't run the 3D world (WebGL 2 is unavailable)." : "The 3D world couldn't start on this device."}{" "}
      <a className="link" href="/recruiter">
        Open recruiter mode
      </a>{" "}
      for everything in text.
    </p>
  );
}
