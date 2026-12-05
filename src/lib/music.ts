import { audioOut } from "./sound";

/**
 * The universe's score, synthesised live (nothing licensed, nothing downloaded):
 * a cosmic pad for the gateway, the activation surge, a driving score for the
 * dimensional fall, and the landing hit with a welcome chord.
 * Every function is a no-op while sound is off or still locked by the browser.
 */

type Out = NonNullable<ReturnType<typeof audioOut>>;
type Stop = () => void;
const noop: Stop = () => undefined;

function voice(a: Out, type: OscillatorType, freq: number, detune = 0) {
  const o = a.ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = detune;
  return o;
}

/** A gain node that fades in now and can fade out on stop. */
function envelope(a: Out, level: number, attack: number) {
  const g = a.ctx.createGain();
  const t = a.ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + attack);
  return g;
}

function release(a: Out, g: GainNode, nodes: AudioScheduledSourceNode[], time = 0.8) {
  const t = a.ctx.currentTime;
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  for (const n of nodes) n.stop(t + time + 0.05);
}

function bell(a: Out, freq: number, when: number, level: number, dur = 2.4) {
  const t = a.ctx.currentTime + when;
  const o = voice(a, "sine", freq);
  const o2 = voice(a, "sine", freq * 2.01);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const g2 = a.ctx.createGain();
  g2.gain.value = 0.25;
  o.connect(g);
  o2.connect(g2).connect(g);
  g.connect(a.out);
  o.start(t);
  o2.start(t);
  o.stop(t + dur + 0.1);
  o2.stop(t + dur + 0.1);
}

function boom(a: Out, when: number, level: number) {
  const t = a.ctx.currentTime + when;
  const o = voice(a, "sine", 110);
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(32, t + 1.2);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
  o.connect(g).connect(a.out);
  o.start(t);
  o.stop(t + 1.7);
  const n = a.ctx.createBufferSource();
  n.buffer = a.noise;
  const f = a.ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(2400, t);
  f.frequency.exponentialRampToValueAtTime(80, t + 1.4);
  const ng = a.ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(level * 0.7, t + 0.01);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  n.connect(f).connect(ng).connect(a.out);
  n.start(t);
  n.stop(t + 1.5);
}

/** Rising noise and pitch, `dur` seconds long, starting after `when`. */
function riser(a: Out, when: number, dur: number, level: number) {
  const t = a.ctx.currentTime + when;
  const n = a.ctx.createBufferSource();
  n.buffer = a.noise;
  n.loop = true;
  const f = a.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 2;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(6000, t + dur);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
  n.connect(f).connect(g).connect(a.out);
  n.start(t);
  n.stop(t + dur + 0.2);
  const o = voice(a, "sawtooth", 110);
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(880, t + dur);
  const of = a.ctx.createBiquadFilter();
  of.type = "lowpass";
  of.frequency.value = 1800;
  const og = a.ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(level * 0.35, t + dur);
  og.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
  o.connect(of).connect(og).connect(a.out);
  o.start(t);
  o.stop(t + dur + 0.2);
}

/** Gateway: a slow, wide cosmic pad (A minor add9) that breathes. Null while audio is unavailable. */
export function gatewayPad(): Stop | null {
  const a = audioOut();
  if (!a) return null;
  const g = envelope(a, 0.55, 3);
  const filter = a.ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 900;
  filter.Q.value = 3;
  const lfo = voice(a, "sine", 0.07);
  const lfoGain = a.ctx.createGain();
  lfoGain.gain.value = 500;
  lfo.connect(lfoGain).connect(filter.frequency);
  const notes = [55, 82.41, 110, 130.81, 164.81, 246.94];
  const oscs = notes.flatMap((f, i) => [voice(a, i < 2 ? "sawtooth" : "triangle", f, -7), voice(a, i < 2 ? "sawtooth" : "triangle", f, 7)]);
  const mix = a.ctx.createGain();
  mix.gain.value = 0.09;
  for (const o of oscs) o.connect(mix);
  mix.connect(filter).connect(g).connect(a.out);
  for (const o of [...oscs, lfo]) o.start();
  // A distant shimmer every few seconds.
  let alive = true;
  const shimmer = () => {
    if (!alive) return;
    const scale = [659.25, 783.99, 880, 987.77, 1318.5];
    bell(a, scale[Math.floor(Math.random() * scale.length)], 0, 0.05, 3.5);
    timer = window.setTimeout(shimmer, 2600 + Math.random() * 3000);
  };
  let timer = window.setTimeout(shimmer, 1800);
  return () => {
    alive = false;
    window.clearTimeout(timer);
    release(a, g, [...oscs, lfo], 1.2);
  };
}

/** The energy gate opening: a surge that climbs for `dur` seconds and bursts. */
export function activationSurge(dur = 1.6) {
  const a = audioOut();
  if (!a) return;
  riser(a, 0, dur, 0.5);
  boom(a, dur, 0.9);
  [440, 554.37, 659.25].forEach((f, i) => bell(a, f * 2, dur + i * 0.04, 0.12, 2));
}

/**
 * The dimensional fall: a driving drone that opens up shot by shot, a sub pulse like a
 * heartbeat that quickens, whooshes on every cut, and a riser into the exit light.
 * `cuts` are shot start times in seconds; returns a stop function (used by skip).
 */
export function fallScore(dur: number, cuts: number[]): Stop {
  const raw = audioOut();
  if (!raw) return noop;
  // Everything goes through one gain so a skip silences the whole score at once.
  const master = raw.ctx.createGain();
  master.connect(raw.out);
  const a: Out = { ...raw, out: master };
  const t0 = a.ctx.currentTime;
  const g = envelope(a, 0.7, 0.6);
  const filter = a.ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 4;
  filter.frequency.setValueAtTime(220, t0);
  filter.frequency.exponentialRampToValueAtTime(3200, t0 + dur);
  const oscs = [voice(a, "sawtooth", 55, -9), voice(a, "sawtooth", 55, 9), voice(a, "sawtooth", 82.41, 4), voice(a, "square", 27.5)];
  const mix = a.ctx.createGain();
  mix.gain.value = 0.12;
  for (const o of oscs) o.connect(mix);
  mix.connect(filter).connect(g).connect(a.out);
  for (const o of oscs) o.start(t0);
  const nodes: AudioScheduledSourceNode[] = [...oscs];

  // Heartbeat pulses, quickening from 1.1 s apart to 0.35 s.
  for (let t = 0.2, gap = 1.1; t < dur - 0.4; t += gap, gap = Math.max(0.35, gap * 0.9)) {
    const k = voice(a, "sine", 90);
    const kt = t0 + t;
    k.frequency.setValueAtTime(95, kt);
    k.frequency.exponentialRampToValueAtTime(38, kt + 0.25);
    const kg = a.ctx.createGain();
    kg.gain.setValueAtTime(0.0001, kt);
    kg.gain.exponentialRampToValueAtTime(0.6, kt + 0.005);
    kg.gain.exponentialRampToValueAtTime(0.0001, kt + 0.3);
    k.connect(kg).connect(a.out);
    k.start(kt);
    k.stop(kt + 0.35);
    nodes.push(k);
  }
  // A whoosh on every cut.
  for (const c of cuts.slice(1)) {
    const n = a.ctx.createBufferSource();
    n.buffer = a.noise;
    const f = a.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 1.2;
    const ct = t0 + c - 0.25;
    f.frequency.setValueAtTime(400, ct);
    f.frequency.exponentialRampToValueAtTime(3000, ct + 0.5);
    const ng = a.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, ct);
    ng.gain.exponentialRampToValueAtTime(0.35, ct + 0.2);
    ng.gain.exponentialRampToValueAtTime(0.0001, ct + 0.6);
    n.connect(f).connect(ng).connect(a.out);
    n.start(ct);
    n.stop(ct + 0.65);
    nodes.push(n);
  }
  // Melody: a rising heroic motif over the last half.
  const motif = [220, 261.63, 329.63, 392, 440, 523.25, 659.25];
  motif.forEach((f, i) => bell(a, f, dur * 0.45 + i * ((dur * 0.4) / motif.length), 0.08, 2.2));
  riser(a, dur - 3, 3, 0.55);

  return () => {
    release(a, master, nodes, 0.4);
    window.setTimeout(() => master.disconnect(), 600);
  };
}

/** The heroic landing: the impact and a bright welcome chord. */
export function landingHit() {
  const a = audioOut();
  if (!a) return;
  boom(a, 0, 1);
  [261.63, 329.63, 392, 523.25].forEach((f, i) => bell(a, f, 0.35 + i * 0.07, 0.11, 3.2));
}

/** A short holographic chime for titles and system messages. */
export function titleChime() {
  const a = audioOut();
  if (!a) return;
  [880, 1318.5].forEach((f, i) => bell(a, f, i * 0.09, 0.06, 1.4));
}

/** A soft holographic blip for HUD lines and checklist ticks. */
export function hudBlip(high = false) {
  const a = audioOut();
  if (!a) return;
  bell(a, high ? 1760 : 1174.66, 0, 0.035, 0.5);
}

/** An armour piece locking on: a metal clank (inharmonic partials) with a servo chirp. */
export function armourClank(power = 1) {
  const a = audioOut("impacts");
  if (!a) return;
  const t = a.ctx.currentTime;
  for (const [f, lv, d] of [
    [180, 0.32, 0.35],
    [507, 0.16, 0.5],
    [1243, 0.1, 0.4],
    [2190, 0.06, 0.25],
  ] as const) {
    const o = voice(a, "triangle", f * (0.97 + Math.random() * 0.06));
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lv * power, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(a.out);
    o.start(t);
    o.stop(t + d + 0.05);
  }
  const s = voice(a, "sawtooth", 600);
  s.frequency.setValueAtTime(600, t + 0.05);
  s.frequency.exponentialRampToValueAtTime(1400, t + 0.2);
  const sg = a.ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t + 0.05);
  sg.gain.exponentialRampToValueAtTime(0.03 * power, t + 0.08);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  s.connect(sg).connect(a.out);
  s.start(t + 0.05);
  s.stop(t + 0.25);
}

/**
 * The suit-up score: a low pulse under the deployment, a heroic motif that climbs as the
 * pieces lock, and a full chord on "assembly complete" at `peak` seconds. Returns a stop.
 */
export function suitScore(dur: number, peak: number, metal = true): Stop {
  const raw = audioOut();
  if (!raw) return noop;
  const master = raw.ctx.createGain();
  master.connect(raw.out);
  const a: Out = { ...raw, out: master };
  const t0 = a.ctx.currentTime;
  const g = envelope(a, 0.55, 1.2);
  const filter = a.ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 3;
  filter.frequency.setValueAtTime(180, t0);
  filter.frequency.exponentialRampToValueAtTime(2400, t0 + peak);
  filter.frequency.exponentialRampToValueAtTime(900, t0 + dur);
  const root = metal ? 49 : 58.27;
  const oscs = [voice(a, "sawtooth", root, -7), voice(a, "sawtooth", root, 7), voice(a, "sawtooth", root * 1.5, 3)];
  const mix = a.ctx.createGain();
  mix.gain.value = 0.1;
  for (const o of oscs) o.connect(mix);
  mix.connect(filter).connect(g).connect(a.out);
  for (const o of oscs) o.start(t0);
  const nodes: AudioScheduledSourceNode[] = [...oscs];
  // Pulse (a ticking servo rhythm for the armour, a soft heartbeat for the nanotech).
  for (let t = 0.4; t < peak - 0.2; t += metal ? 0.5 : 0.75) {
    const k = voice(a, "sine", 70);
    const kt = t0 + t;
    k.frequency.setValueAtTime(metal ? 80 : 95, kt);
    k.frequency.exponentialRampToValueAtTime(40, kt + 0.2);
    const kg = a.ctx.createGain();
    kg.gain.setValueAtTime(0.0001, kt);
    kg.gain.exponentialRampToValueAtTime(0.35 * Math.min(1, 0.4 + t / peak), kt + 0.005);
    kg.gain.exponentialRampToValueAtTime(0.0001, kt + 0.25);
    k.connect(kg).connect(a.out);
    k.start(kt);
    k.stop(kt + 0.3);
    nodes.push(k);
  }
  const motif = metal ? [196, 246.94, 293.66, 392, 369.99, 440, 493.88] : [233.08, 277.18, 349.23, 415.3, 466.16, 554.37];
  motif.forEach((f, i) => bell(a, f, peak * 0.35 + i * ((peak * 0.6) / motif.length), 0.07, 2));
  riser(a, peak - 2.2, 2.2, 0.45);
  boom(a, peak, 0.8);
  const chord = metal ? [196, 246.94, 293.66, 392, 587.33] : [233.08, 293.66, 349.23, 466.16, 698.46];
  chord.forEach((f, i) => bell(a, f, peak + 0.05 + i * 0.05, 0.1, 3.4));
  return () => {
    release(a, master, nodes, 0.5);
    window.setTimeout(() => master.disconnect(), 700);
  };
}

/** Nanotech flowing over the body: a shimmering hiss that rises with the spread. */
export function nanoFlow(dur = 2.5, rising = true) {
  const a = audioOut("heroes");
  if (!a) return;
  const t = a.ctx.currentTime;
  const n = a.ctx.createBufferSource();
  n.buffer = a.noise;
  n.loop = true;
  const f = a.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 6;
  f.frequency.setValueAtTime(rising ? 1500 : 6500, t);
  f.frequency.exponentialRampToValueAtTime(rising ? 6500 : 1200, t + dur);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.28, t + 0.25);
  g.gain.setValueAtTime(0.28, t + dur - 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  // A fast amplitude flutter: thousands of tiny pieces clicking into place.
  const lfo = voice(a, "square", 38);
  const lg = a.ctx.createGain();
  lg.gain.value = 0.12;
  lfo.connect(lg).connect(g.gain);
  n.connect(f).connect(g).connect(a.out);
  n.start(t);
  n.stop(t + dur + 0.05);
  lfo.start(t);
  lfo.stop(t + dur + 0.05);
}
