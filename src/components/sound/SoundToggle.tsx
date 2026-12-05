"use client";

import { useSyncExternalStore } from "react";
import { onSoundChange, setSoundEnabled, SOUND_ON, soundEnabled } from "@/lib/sound";

/** Speaker button: sound on/off for the whole site (remembered). */
export function SoundToggle({ className = "" }: { className?: string }) {
  const on = useSyncExternalStore(onSoundChange, soundEnabled, () => true);
  // Sound is off site-wide, so there is nothing to toggle.
  if (!SOUND_ON) return null;
  return (
    <button type="button" aria-pressed={on} aria-label={on ? "Mute sound" : "Turn sound on"} title={on ? "Sound on" : "Sound off"} onClick={() => setSoundEnabled(!on)} className={className}>
      <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H3v6h3l5 4V5z" />
        {on ? (
          <>
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </>
        ) : (
          <path d="m16 9 5 6m0-6-5 6" />
        )}
      </svg>
    </button>
  );
}
