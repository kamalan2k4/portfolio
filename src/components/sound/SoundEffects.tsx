"use client";

import { useEffect } from "react";
import { sfx, unlockSound } from "@/lib/sound";

const INTERACTIVE = "a[href], button:not([disabled]), [role='button'], [role='radio'], [role='tab'], summary, input[type='checkbox'], select";

/** Mild UI sounds for the whole portfolio: a soft tick on hover, a click on press. */
export function SoundEffects() {
  useEffect(() => {
    // Audio may only start after a user gesture.
    const unlock = () => unlockSound();
    let hovered: Element | null = null;
    let lastHover = 0;
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE) ?? null;
      if (el === hovered) return;
      hovered = el;
      const now = performance.now();
      if (!el || now - lastHover < 70) return;
      lastHover = now;
      sfx.hover();
    };
    const click = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE);
      if (el) sfx.click();
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
    document.addEventListener("pointerover", over);
    document.addEventListener("click", click, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("keydown", unlock, { capture: true });
      document.removeEventListener("pointerover", over);
      document.removeEventListener("click", click, { capture: true });
    };
  }, []);
  return null;
}
