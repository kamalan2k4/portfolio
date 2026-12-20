/**
 * Site-wide sound: every effect is synthesised with WebAudio (no audio files to download or
 * license). Five buses keep the mix gentle and consistent: UI ticks are the quietest, impacts
 * the loudest. Browsers only allow audio after a user gesture, so the context is created on
 * the first click/keypress. Sound starts muted for every visitor; turning it on with the speaker
 * button is remembered.
 */

export type Bus = "ui" | "ambience" | "heroes" | "vehicles" | "impacts" | "music";
const BUS_LEVEL: Record<Bus, number> = { ui: 0.16, ambience: 0.22, heroes: 0.42, vehicles: 0.36, impacts: 0.55, music: 0.3 };
const STORE_KEY = "kcs-sound";

type Engine = {
  ctx: AudioContext;
  master: GainNode;
  filter: BiquadFilterNode;
  buses: Record<Bus, GainNode>;
  noise: AudioBuffer;
};

let engine: Engine | null = null;
/** Master switch. Off: every sfx, loop and music call is a no-op and no sound UI is shown. */
export const SOUND_ON = true;
/** Muted by default: only an explicit "on" (the visitor pressed the speaker) turns sound on. */
let enabled = false;
const listeners = new Set<(on: boolean) => void>();

if (typeof window !== "undefined") {
  try {
    enabled = window.localStorage.getItem(STORE_KEY) === "on";
  } catch {
    enabled = false;
  }
}

function create(): Engine | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = enabled ? 0.8 : 0;
  // Gentle limiter so stacked explosions never clip.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 20000;
  filter.connect(comp).connect(master).connect(ctx.destination);
  const buses = {} as Record<Bus, GainNode>;
  for (const b of Object.keys(BUS_LEVEL) as Bus[]) {
    const g = ctx.createGain();
    g.gain.value = BUS_LEVEL[b];
    g.connect(filter);
    buses[b] = g;
  }
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return { ctx, master, filter, buses, noise };
}

/**
 * Creates/resumes the audio context. Call from a user gesture (click, key). While muted nothing
 * is created at all, so a muted visitor's device does no audio work.
 */
export function unlockSound() {
  if (!SOUND_ON || !enabled) return;
  if (!engine) engine = create();
  if (engine && engine.ctx.state === "suspended") void engine.ctx.resume();
}

export const soundEnabled = () => SOUND_ON && enabled;

/** Raw access for the synthesised score (src/lib/music.ts): null while muted or locked. */
export function audioOut(bus: Bus = "music"): { ctx: AudioContext; out: GainNode; noise: AudioBuffer } | null {
  const e = ready();
  return e ? { ctx: e.ctx, out: e.buses[bus], noise: e.noise } : null;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
  try {
    window.localStorage.setItem(STORE_KEY, on ? "on" : "off");
  } catch {
    /* private mode */
  }
  if (on) unlockSound();
  if (engine) {
    engine.master.gain.setTargetAtTime(on ? 0.8 : 0, engine.ctx.currentTime, 0.05);
    // Muted: let the fade finish, then suspend the context so the audio thread goes idle.
    if (!on) setTimeout(() => !enabled && engine && engine.ctx.state === "running" && void engine.ctx.suspend(), 300);
  }
  for (const l of listeners) l(on);
}

export function onSoundChange(fn: (on: boolean) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Muffles everything (slow motion, underwater-style), or restores it. */
export function setMuffle(amount: number) {
  if (!engine) return;
  const f = 20000 * Math.pow(600 / 20000, Math.max(0, Math.min(1, amount)));
  engine.filter.frequency.setTargetAtTime(f, engine.ctx.currentTime, 0.08);
}

// ------------------------------------------------------------------ building blocks

type Opts = { bus?: Bus; gain?: number; pan?: number; rate?: number };

function out(e: Engine, o: Opts) {
  const g = e.ctx.createGain();
  g.gain.value = o.gain ?? 1;
  if (o.pan) {
    const p = e.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, o.pan));
    g.connect(p).connect(e.buses[o.bus ?? "heroes"]);
  } else g.connect(e.buses[o.bus ?? "heroes"]);
  return g;
}

function ready(): Engine | null {
  if (!enabled || !engine || engine.ctx.state !== "running") return null;
  return engine;
}

/** Enveloped oscillator with a pitch sweep. */
function tone(e: Engine, o: Opts, type: OscillatorType, f0: number, f1: number, dur: number, attack = 0.005, peak = 1) {
  const t = e.ctx.currentTime;
  const osc = e.ctx.createOscillator();
  osc.type = type;
  const r = o.rate ?? 1;
  osc.frequency.setValueAtTime(f0 * r, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * r), t + dur);
  const env = e.ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(env).connect(out(e, o));
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** Filtered noise burst with a filter sweep. */
function hiss(e: Engine, o: Opts, type: BiquadFilterType, f0: number, f1: number, dur: number, attack = 0.005, peak = 1, q = 1) {
  const t = e.ctx.currentTime;
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.playbackRate.value = o.rate ?? 1;
  const filter = e.ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(f0, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const env = e.ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(env).connect(out(e, o));
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
}

// ------------------------------------------------------------------ one-shots

export const sfx = {
  // UI: barely-there.
  hover() {
    const e = ready();
    if (e) tone(e, { bus: "ui", gain: 0.35 }, "sine", 2400, 2100, 0.03, 0.002, 0.6);
  },
  click() {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "ui", gain: 0.7 }, "triangle", 1200, 700, 0.06, 0.002);
    hiss(e, { bus: "ui", gain: 0.25 }, "highpass", 4000, 6000, 0.03);
  },
  open() {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "ui", gain: 0.6 }, "sine", 420, 900, 0.18, 0.01, 0.8);
    tone(e, { bus: "ui", gain: 0.3 }, "sine", 630, 1350, 0.2, 0.02, 0.6);
  },
  close() {
    const e = ready();
    if (e) tone(e, { bus: "ui", gain: 0.55 }, "sine", 900, 380, 0.16, 0.01, 0.8);
  },

  // Movement.
  step(heavy = false, o: Opts = {}) {
    const e = ready();
    if (!e) return;
    const r = 0.85 + Math.random() * 0.3;
    hiss(e, { bus: "heroes", gain: heavy ? 0.5 : 0.22, ...o, rate: r }, "lowpass", heavy ? 900 : 2200, 300, heavy ? 0.12 : 0.07, 0.003);
    if (heavy) tone(e, { bus: "heroes", gain: 0.35, ...o }, "square", 140 * r, 60, 0.08, 0.002, 0.5);
  },
  jump(o: Opts = {}) {
    const e = ready();
    if (e) hiss(e, { bus: "heroes", gain: 0.3, ...o }, "bandpass", 600, 1600, 0.18, 0.02, 0.8, 0.8);
  },
  land(power: number, o: Opts = {}) {
    const e = ready();
    if (!e) return;
    const p = Math.max(0.2, Math.min(1.5, power));
    tone(e, { bus: "impacts", gain: 0.6 * p, ...o }, "sine", 120, 38, 0.35 + p * 0.2, 0.004);
    hiss(e, { bus: "impacts", gain: 0.45 * p, ...o }, "lowpass", 1400, 120, 0.3 + p * 0.3, 0.003);
  },
  whoosh(power = 1, o: Opts = {}) {
    const e = ready();
    if (e) hiss(e, { bus: "heroes", gain: 0.5 * power, ...o }, "bandpass", 300, 2400, 0.45, 0.12, 1, 1.4);
  },
  thwip(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    hiss(e, { bus: "heroes", gain: 0.55, ...o }, "highpass", 2500, 7000, 0.09, 0.002);
    tone(e, { bus: "heroes", gain: 0.25, ...o }, "sine", 2200, 500, 0.1, 0.002);
  },

  // Powers.
  repulsor(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "heroes", gain: 0.45, ...o }, "sawtooth", 900, 160, 0.22, 0.003);
    hiss(e, { bus: "heroes", gain: 0.5, ...o }, "bandpass", 3000, 600, 0.25, 0.003, 1, 2);
  },
  unibeam(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "heroes", gain: 0.5, ...o }, "sawtooth", 140, 70, 0.9, 0.04);
    tone(e, { bus: "heroes", gain: 0.3, ...o }, "square", 280, 120, 0.8, 0.04, 0.6);
    hiss(e, { bus: "heroes", gain: 0.6, ...o }, "bandpass", 1800, 400, 0.9, 0.03, 1, 1.5);
  },
  gesture(o: Opts = {}) {
    const e = ready();
    if (e) hiss(e, { bus: "heroes", gain: 0.18, ...o }, "bandpass", 900, 2600, 0.25, 0.05, 0.7, 1.2);
  },

  // Destruction.
  explosion(power = 1, o: Opts = {}) {
    const e = ready();
    if (!e) return;
    const p = Math.max(0.2, Math.min(1.6, power));
    tone(e, { bus: "impacts", gain: 0.9 * p, ...o }, "sine", 90, 28, 1.2 + p * 0.6, 0.006);
    hiss(e, { bus: "impacts", gain: 0.85 * p, ...o }, "lowpass", 3200, 90, 1.4 + p * 0.8, 0.004);
    hiss(e, { bus: "impacts", gain: 0.3 * p, ...o }, "highpass", 3000, 1200, 0.25, 0.002);
  },
  sparks(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    hiss(e, { bus: "impacts", gain: 0.3, ...o }, "highpass", 5000, 2500, 0.15, 0.002);
    tone(e, { bus: "impacts", gain: 0.12, ...o }, "triangle", 3200, 2400, 0.12, 0.002);
  },
  glass(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    hiss(e, { bus: "impacts", gain: 0.45, ...o }, "highpass", 6000, 3000, 0.4, 0.002);
    for (let i = 0; i < 6; i++) {
      const f = 2500 + Math.random() * 4500;
      setTimeout(() => {
        const e2 = ready();
        if (e2) tone(e2, { bus: "impacts", gain: 0.12, ...o }, "sine", f, f * 0.97, 0.18, 0.001);
      }, i * 35 + Math.random() * 40);
    }
  },
  crunch(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    hiss(e, { bus: "impacts", gain: 0.6, ...o }, "bandpass", 900, 300, 0.35, 0.003, 1, 1.8);
    tone(e, { bus: "impacts", gain: 0.3, ...o }, "square", 110, 55, 0.3, 0.003, 0.7);
  },

  // Vehicles.
  door(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "vehicles", gain: 0.5, ...o }, "sine", 160, 70, 0.18, 0.002);
    hiss(e, { bus: "vehicles", gain: 0.3, ...o }, "lowpass", 1500, 300, 0.12, 0.002);
  },
  horn(o: Opts = {}) {
    const e = ready();
    if (!e) return;
    tone(e, { bus: "vehicles", gain: 0.25, ...o }, "square", 350, 348, 0.45, 0.01, 0.6);
    tone(e, { bus: "vehicles", gain: 0.25, ...o }, "square", 440, 438, 0.45, 0.01, 0.6);
  },
  screech(power = 1, o: Opts = {}) {
    const e = ready();
    if (e) hiss(e, { bus: "vehicles", gain: 0.35 * power, ...o }, "bandpass", 2600, 2200, 0.5, 0.03, 1, 8);
  },
  shift(o: Opts = {}) {
    const e = ready();
    if (e) tone(e, { bus: "vehicles", gain: 0.3, ...o }, "square", 400, 200, 0.05, 0.002, 0.6);
  },

  // Cinematic.
  slowmoIn() {
    const e = ready();
    if (!e) return;
    hiss(e, { bus: "impacts", gain: 0.5 }, "bandpass", 3000, 200, 0.8, 0.02, 1, 2);
    tone(e, { bus: "impacts", gain: 0.45 }, "sine", 220, 45, 1.0, 0.02);
  },
  slowmoOut() {
    const e = ready();
    if (e) hiss(e, { bus: "impacts", gain: 0.35 }, "bandpass", 250, 2600, 0.45, 0.05, 1, 2);
  },
};

// ------------------------------------------------------------------ continuous loops

/** A looping voice whose pitch and level are steered every frame (engines, thrusters, wind). */
export class Loop {
  private nodes: { stop: () => void; set: (level: number, pitch: number) => void } | null = null;
  constructor(
    private readonly kind: "engine" | "bike" | "thrust" | "wind" | "city" | "crowd" | "water",
    private readonly bus: Bus,
  ) {}

  /** level 0..1, pitch 0..1 (rpm, speed). Starts lazily once audio is unlocked. */
  update(level: number, pitch: number) {
    const e = ready();
    if (!e) {
      if (this.nodes && !enabled) this.stop();
      return;
    }
    if (!this.nodes) {
      if (level < 0.01) return;
      this.nodes = this.build(e);
    }
    this.nodes.set(Math.max(0, Math.min(1, level)), Math.max(0, Math.min(1, pitch)));
  }

  stop() {
    this.nodes?.stop();
    this.nodes = null;
  }

  private build(e: Engine) {
    const t0 = e.ctx.currentTime;
    const gain = e.ctx.createGain();
    gain.gain.value = 0;
    gain.connect(e.buses[this.bus]);
    const stops: (() => void)[] = [];
    const noise = (type: BiquadFilterType, f: number, q = 1) => {
      const src = e.ctx.createBufferSource();
      src.buffer = e.noise;
      src.loop = true;
      const filter = e.ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = f;
      filter.Q.value = q;
      src.connect(filter).connect(gain);
      src.start(t0, Math.random());
      stops.push(() => src.stop());
      return filter;
    };
    const osc = (type: OscillatorType, f: number, level: number, through?: AudioNode | AudioParam) => {
      const o = e.ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = e.ctx.createGain();
      g.gain.value = level;
      o.connect(g);
      if (through instanceof AudioParam) g.connect(through);
      else g.connect(through ?? gain);
      o.start(t0);
      stops.push(() => o.stop());
      return o;
    };
    let set: (level: number, pitch: number) => void;
    const k = 0.06;
    if (this.kind === "engine" || this.kind === "bike") {
      // Two detuned saws through a lowpass: rpm drives pitch and brightness.
      const lp = e.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 3;
      lp.connect(gain);
      const base = this.kind === "bike" ? 70 : 45;
      const a = osc("sawtooth", base, 0.5, lp);
      const b = osc("square", base * 0.5, 0.35, lp);
      const c = osc("sawtooth", base * 1.01, 0.3, lp);
      set = (level, pitch) => {
        const f = base * (1 + pitch * (this.kind === "bike" ? 4.5 : 3.2));
        const t = e.ctx.currentTime;
        a.frequency.setTargetAtTime(f, t, k);
        b.frequency.setTargetAtTime(f * 0.5, t, k);
        c.frequency.setTargetAtTime(f * 1.012, t, k);
        lp.frequency.setTargetAtTime(400 + pitch * 2600 + level * 600, t, k);
        gain.gain.setTargetAtTime(0.25 + level * 0.55, t, k);
      };
    } else if (this.kind === "thrust") {
      const f = noise("bandpass", 600, 0.7);
      const rumble = osc("sawtooth", 55, 0.25);
      set = (level, pitch) => {
        const t = e.ctx.currentTime;
        f.frequency.setTargetAtTime(400 + pitch * 2200, t, k);
        rumble.frequency.setTargetAtTime(45 + pitch * 40, t, k);
        gain.gain.setTargetAtTime(level * 0.9, t, k);
      };
    } else if (this.kind === "wind") {
      const f = noise("bandpass", 500, 0.5);
      set = (level, pitch) => {
        const t = e.ctx.currentTime;
        f.frequency.setTargetAtTime(250 + pitch * 1400, t, 0.2);
        gain.gain.setTargetAtTime(level * 0.8, t, 0.15);
      };
    } else if (this.kind === "city") {
      // Distant traffic: low rumble.
      noise("lowpass", 260, 0.7);
      set = (level) => gain.gain.setTargetAtTime(level * 0.9, e.ctx.currentTime, 0.4);
    } else if (this.kind === "crowd") {
      // Times Square murmur: voice-band noise with a slow swell.
      const f = noise("bandpass", 900, 0.6);
      const lfo = osc("sine", 0.23, 300, f.frequency);
      void lfo;
      set = (level) => gain.gain.setTargetAtTime(level * 0.7, e.ctx.currentTime, 0.4);
    } else {
      noise("highpass", 1800, 0.5);
      set = (level) => gain.gain.setTargetAtTime(level * 0.6, e.ctx.currentTime, 0.3);
    }
    return {
      set,
      stop: () => {
        gain.gain.setTargetAtTime(0, e.ctx.currentTime, 0.05);
        setTimeout(() => {
          for (const s of stops) s();
          gain.disconnect();
        }, 300);
      },
    };
  }
}
