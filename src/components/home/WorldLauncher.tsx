"use client";

import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Capability } from "@/world/quality";

const load = () => import("@/game/GameExperience");
const GameExperience = lazy(load);

type Mode = { state: "idle" } | { state: "open"; capability: Capability } | { state: "unsupported" } | { state: "failed" };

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

/** Hero call-to-action: loads the playable city on demand. The page is fully usable without it. */
export function WorldLauncher() {
  const [mode, setMode] = useState<Mode>({ state: "idle" });

  const enter = useCallback(async () => {
    performance.mark("world:request");
    const { detectCapability } = await import("@/world/quality");
    const capability = detectCapability();
    if (!capability.webgl) {
      setMode({ state: "unsupported" });
      return;
    }
    setMode({ state: "open", capability });
    if (location.hash !== "#explore") history.pushState({ world: true }, "", "#explore");
  }, []);

  const exit = useCallback(() => {
    setMode({ state: "idle" });
    if (location.hash === "#explore") history.back();
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (location.hash !== "#explore") setMode((m) => (m.state === "open" ? { state: "idle" } : m));
    };
    window.addEventListener("popstate", onPop);
    // Deep link: /#explore opens the city directly. `enter` only sets state after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (location.hash === "#explore") void enter();
    return () => window.removeEventListener("popstate", onPop);
  }, [enter]);

  usePageInert(mode.state === "open");
  const prefetch = () => void load();

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={enter} onPointerEnter={prefetch} onFocus={prefetch}>
        Enter the city
      </button>

      {(mode.state === "unsupported" || mode.state === "failed") && (
        <p role="alert" className="w-full text-sm text-amber">
          {mode.state === "unsupported" ? "Your browser or device can't run the 3D city (WebGL 2 is unavailable)." : "The 3D city couldn't start on this device."}{" "}
          <a className="link" href="/recruiter">
            Open recruiter mode
          </a>{" "}
          for everything in text.
        </p>
      )}

      {mode.state === "open" &&
        createPortal(
          <div data-game-root>
            <GameBoundary onError={() => setMode({ state: "failed" })}>
              <Suspense
                fallback={
                  <div className="fixed inset-0 z-50 grid place-items-center bg-black" role="status">
                    <p className="font-display text-lg">Loading the city…</p>
                  </div>
                }
              >
                <GameExperience capability={mode.capability} onExit={exit} />
              </Suspense>
            </GameBoundary>
          </div>,
          document.body,
        )}
    </>
  );
}
