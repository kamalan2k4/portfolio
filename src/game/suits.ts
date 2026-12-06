import { titleChime } from "@/lib/music";
import { sfx } from "@/lib/sound";
import type { HeroId } from "./heroes";
import { rt, useGame } from "./state";
import { director } from "./stunts/director";
import { seq, type SeqKind, startCatch, startSeq } from "./suitup/seq";
import { canCatch } from "./suitup/rescue";
import { onHelipad } from "./suitup/dock";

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

const onKind = (h: HeroId): SeqKind | null => (h === "ironman" ? "iron-on" : h === "spiderman" ? "nano-on" : null);
const offKind = (h: HeroId): SeqKind | null => (h === "ironman" ? "iron-off" : h === "spiderman" ? "nano-off" : null);

/**
 * Transformation manager. A change always plays its own cinematic where the hero is standing
 * (the armour and the nanotech follow his live position). If he isn't somewhere safe to stand
 * (mid-air, swinging, on a wall, flying, in a vehicle) the request is *queued* until he is on
 * his feet, rather than swapping suits abruptly. Iron Man is guided down to the surface below.
 * Suit to suit chains the two cinematics: the old suit comes off, then the new one goes on.
 * Reduced motion keeps the quick holographic change (the user's explicit setting).
 */
export const transform = {
  /** Waiting for a safe place to change into this. */
  pending: null as HeroId | null,
  /** After the current suit-off finishes, put this one on. */
  chain: null as HeroId | null,
};

const setPending = (id: HeroId | null) => {
  if (useGame.getState().suitPending !== id) useGame.getState().set({ suitPending: id });
};

function quickChange(id: HeroId) {
  Object.assign(suitSwap, { active: true, t: 0, to: id, swapped: false });
  sfx.whoosh(1.1);
  titleChime();
}

export function chooseSuit(id: HeroId) {
  const g = useGame.getState();
  g.set({ suitUi: "none" });
  if (id === g.hero) {
    // Picking the suit you're already in cancels a queued change.
    transform.pending = transform.chain = null;
    setPending(null);
    return;
  }
  if (reducedMotion.on) {
    transform.pending = transform.chain = null;
    setPending(null);
    quickChange(id);
    return;
  }
  // Falling: the suit goes on in mid-air and saves him, rather than waiting for the ground.
  if (id !== "human" && canCatch(g.hero) && !seq.active && !suitSwap.active) {
    transform.pending = transform.chain = null;
    setPending(null);
    if (startCatch(id)) return;
  }
  transform.pending = id;
  transform.chain = null;
  setPending(id);
  tryStartTransform();
}

/** Safe to start a suit cinematic: on his feet, past any landing hold, nothing else playing. */
export function safeToTransform() {
  const g = useGame.getState();
  return g.phase === "play" && !seq.active && !suitSwap.active && !director.active && rt.mode === "ground" && rt.grounded && rt.landing <= 0.3;
}

/** Starts the queued change if he's somewhere safe. Returns true when a cinematic started. */
export function tryStartTransform(): boolean {
  const id = transform.pending;
  if (!id) return false;
  // Perched: stand up off the lip first.
  if (rt.mode === "perch") {
    rt.mode = "ground";
    rt.pos.addScaledVector(rt.perchOut, -0.45);
  }
  if (!safeToTransform()) return false;
  const from = useGame.getState().hero;
  let kind: SeqKind | null;
  if (from === "human") kind = onKind(id);
  // On the Stark Tower helipad the armour comes off in the gantry instead of flying home.
  else if (id === "human") kind = from === "ironman" && onHelipad(rt.pos.x, rt.pos.y, rt.pos.z) ? "iron-dock" : offKind(from);
  else {
    // Suit to suit: take this one off, then put the next one on.
    kind = offKind(from);
    transform.chain = id;
  }
  if (!kind || !startSeq(kind)) {
    transform.chain = null;
    return false;
  }
  transform.pending = null;
  setPending(transform.chain);
  sfx.whoosh(0.8);
  return true;
}

/** Once a frame: chains suit-to-suit changes and starts queued ones when it's safe. */
export function stepTransform() {
  if (transform.chain && !seq.active && useGame.getState().hero === "human") {
    transform.pending = transform.chain;
    transform.chain = null;
  }
  if (transform.pending) tryStartTransform();
}

export function resetTransform() {
  transform.pending = transform.chain = null;
  setPending(null);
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
