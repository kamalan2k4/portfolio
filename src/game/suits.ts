import { titleChime } from "@/lib/music";
import { sfx } from "@/lib/sound";
import type { HeroId } from "./heroes";
import { useGame } from "./state";
import { seq, type SeqKind, startSeq } from "./suitup/seq";

/**
 * Identity: the human is the default protagonist; suits are put on (and taken off) from the
 * holographic selector (T). Each suit has its own suit-up sequence.
 */

export type SuitInfo = {
  id: HeroId;
  label: string;
  codename: string;
  /** How the suit goes on. */
  sequence: string;
  blurb: string;
};

export const SUITS: SuitInfo[] = [
  { id: "ironman", label: "Iron Man", codename: "Mark 85", sequence: "Armour deployment from Stark Tower", blurb: "Flight, repulsors, unibeam. The armour flies to you piece by piece." },
  { id: "spiderman", label: "Spider-Man", codename: "Nanotech suit", sequence: "Nanotech suit-up", blurb: "Web-swing, wall-crawl, web-zip. The suit flows over you from the emblem." },
  { id: "human", label: "Kamalan", codename: "No suit", sequence: "Suit off", blurb: "Just you: parkour, style and the fastest ride in the city." },
];
export const suitInfo = (id: HeroId) => SUITS.find((s) => s.id === id)!;

/**
 * The fallback change (reduced motion, mid-air, in a vehicle, or suit to suit): a scan
 * ring sweeps up the body and the new suit resolves halfway through. The full cinematics
 * live in suitup/seq.ts.
 */
export const reducedMotion = { on: false };

export const suitSwap = { active: false, t: 0, to: "human" as HeroId, swapped: false };

export function openSuitSelector() {
  const g = useGame.getState();
  if (g.phase !== "play" || suitSwap.active || seq.active) return;
  g.set({ suitUi: "selector", suitFocus: g.hero === "human" ? "ironman" : g.hero });
  sfx.open();
  titleChime();
}

export function offerIdentity() {
  const g = useGame.getState();
  if (g.phase === "play" && g.suitUi === "none" && g.hero === "human") g.set({ suitUi: "choice" });
}

export function closeSuitUi() {
  if (useGame.getState().suitUi === "none") return;
  useGame.getState().set({ suitUi: "none" });
  sfx.close();
}

/** The cinematic for a change: Iron Man's armour deploys and returns, Spider-Man's nanotech flows on and off. */
function cinematicFor(from: HeroId, to: HeroId): SeqKind | null {
  if (to === "ironman" && from === "human") return "iron-on";
  if (to === "spiderman" && from === "human") return "nano-on";
  if (to === "human" && from === "ironman") return "iron-off";
  if (to === "human" && from === "spiderman") return "nano-off";
  return null;
}

export function chooseSuit(id: HeroId) {
  const g = useGame.getState();
  g.set({ suitUi: "none" });
  if (id === g.hero) return;
  // Under reduced motion, or mid-air / in a vehicle, or suit to suit: the quick holographic change.
  const kind = cinematicFor(g.hero, id);
  if (kind && !reducedMotion.on && startSeq(kind)) return;
  Object.assign(suitSwap, { active: true, t: 0, to: id, swapped: false });
  sfx.whoosh(1.1);
  titleChime();
}

/** Advances the quick-change; returns true on the frame the suit switches. */
export function stepSuitSwap(dt: number): boolean {
  if (!suitSwap.active) return false;
  suitSwap.t = Math.min(1, suitSwap.t + dt / 1.4);
  let switched = false;
  if (!suitSwap.swapped && suitSwap.t >= 0.5) {
    suitSwap.swapped = true;
    useGame.getState().setHero(suitSwap.to);
    sfx.land(0.4);
    switched = true;
  }
  if (suitSwap.t >= 1) suitSwap.active = false;
  return switched;
}
