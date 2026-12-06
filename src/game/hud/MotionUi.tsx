"use client";

import { useEffect, useRef, useState } from "react";
import type { HeroId } from "../heroes";
import { type ControlMode, type StuntFrequency, useMotionPrefs } from "../motion/prefs";
import { motion, recenter } from "../motion/sensors";
import { finishOnboarding, startMotion, useMotionUi } from "../motion/ui";
import { useGame } from "../state";

/**
 * Motion-control interface on touch devices: the one-time offer (or a resume chip on later
 * visits), the onboarding with calibration and a live practice gauge, RECENTER, notices for
 * denied or missing sensors, and the settings block in Controls & settings.
 */
export function MotionLayer() {
  const status = useMotionUi((s) => s.status);
  const onboarding = useMotionUi((s) => s.onboarding);
  const mode = useMotionPrefs((s) => s.mode);
  const asked = useMotionPrefs((s) => s.asked);
  const welcome = useGame((s) => s.welcome);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Let the arrival settle before offering anything.
    const t = setTimeout(() => setReady(true), 1800);
    return () => clearTimeout(t);
  }, []);
  const idle = status === "idle";
  return (
    <>
      {ready && idle && !asked && welcome === 0 && <MotionOffer />}
      {ready && idle && asked && mode !== "touch" && <ResumeChip />}
      {status === "live" && mode !== "touch" && !onboarding && <RecenterButton />}
      <Notice />
      {onboarding && <Onboarding />}
    </>
  );
}

const glass = "pointer-events-auto rounded-2xl border border-cyan-200/25 bg-[#06121c]/85 text-white shadow-2xl backdrop-blur-xl";

function MotionOffer() {
  const set = useMotionPrefs((s) => s.set);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[28%] z-30 flex justify-center px-4">
      <section aria-label="Motion controls" className={`${glass} max-w-sm p-4`}>
        <p className="font-mono text-[10px] tracking-[0.3em] text-cyan-200/80">NEW · MOTION CONTROLS</p>
        <p className="mt-1.5 text-sm leading-snug">Tilt your phone to fly, swing and steer. Your buttons stay where they are.</p>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-primary min-h-11 flex-1 px-4 text-sm" onClick={() => void startMotion(true)}>
            Enable motion
          </button>
          <button type="button" className="btn btn-ghost min-h-11 px-4 text-sm" onClick={() => set({ asked: true, mode: "touch" })}>
            Keep touch
          </button>
        </div>
      </section>
    </div>
  );
}

function ResumeChip() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[4.25rem] z-30 flex justify-center">
      <button type="button" className={`${glass} min-h-10 px-4 font-mono text-[11px] tracking-[0.2em] text-cyan-100`} onClick={() => void startMotion(false)}>
        ◉ TAP TO RESUME MOTION CONTROLS
      </button>
    </div>
  );
}

function RecenterButton() {
  const label = useRef<HTMLSpanElement>(null);
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (label.current) label.current.textContent = motion.calib.on ? "HOLD STEADY…" : "RECENTER";
      if (dot.current) dot.current.style.transform = `translate(${motion.preview.x * 7}px, ${-motion.preview.y * 7}px)`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <button
      type="button"
      aria-label="Recenter controls"
      onClick={recenter}
      className="pointer-events-auto absolute bottom-[11.5rem] left-4 z-20 flex min-h-10 items-center gap-2 rounded-full border border-cyan-200/30 bg-black/50 px-3 font-mono text-[10px] tracking-[0.2em] text-cyan-100 backdrop-blur-md sm:left-8 mb-[env(safe-area-inset-bottom)]"
    >
      <span aria-hidden className="relative grid h-5 w-5 place-items-center rounded-full border border-cyan-200/50">
        <span ref={dot} className="h-1.5 w-1.5 rounded-full bg-cyan-200" />
      </span>
      <span ref={label}>RECENTER</span>
    </button>
  );
}

function Notice() {
  const notice = useMotionUi((s) => s.notice);
  const set = useMotionUi((s) => s.set);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => set({ notice: null }), 4500);
    return () => clearTimeout(t);
  }, [notice, set]);
  if (!notice) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[28%] z-30 flex justify-center px-4">
      <p role="status" className={`${glass} max-w-sm px-4 py-2.5 text-sm`}>
        {notice}
      </p>
    </div>
  );
}

type Step = "title" | "init" | "calib" | "online" | "demo";

const DEMO: Record<HeroId, { lr: string; fwd: string; back: string; tip: string }> = {
  ironman: { lr: "Bank and curve your flight", fwd: "Pitch down into a dive", back: "Pitch up into a climb", tip: "Level the phone and he holds his course. Take off, boost and land with the buttons." },
  spiderman: { lr: "Steer the swing; the next web favours that side", fwd: "Tuck into a dive", back: "Pull up out of the arc", tip: "Webs still need a real building. Jump / Swing fires and releases them." },
  human: { lr: "Turn while you move", fwd: "Walk forward (Motion mode)", back: "Step back (Motion mode)", tip: "No tilt, no movement. The stick stays for precise steps in Hybrid." },
};

/** YOUR DEVICE IS NOW YOUR CONTROLLER: brief, skippable, with calibration and a practice gauge. */
function Onboarding() {
  const hero = useGame((s) => s.hero);
  const [step, setStep] = useState<Step>("title");
  const bar = useRef<HTMLSpanElement>(null);
  const steady = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (step === "title") {
      const t = setTimeout(() => setStep("init"), 1900);
      return () => clearTimeout(t);
    }
    if (step === "init") {
      const t = setTimeout(() => setStep("calib"), 2300);
      return () => clearTimeout(t);
    }
    if (step === "calib") {
      recenter();
      let raf = 0;
      const tick = () => {
        if (bar.current) bar.current.style.width = `${Math.round(motion.calib.progress * 100)}%`;
        if (steady.current) steady.current.textContent = motion.calib.steady ? "Capturing your neutral position…" : "Keep it still for a moment…";
        if (!motion.calib.on && motion.neutral.set) setStep("online");
        else raf = requestAnimationFrame(tick);
      };
      tick();
      return () => cancelAnimationFrame(raf);
    }
    if (step === "online") {
      const t = setTimeout(() => setStep("demo"), 1500);
      return () => clearTimeout(t);
    }
  }, [step]);
  const d = DEMO[hero];
  const portrait = typeof window !== "undefined" && window.innerHeight > window.innerWidth;
  return (
    <div role="dialog" aria-modal="true" aria-label="Motion controls setup" className="pointer-events-auto absolute inset-0 z-40 grid place-items-center bg-[#020a12]/80 p-4 backdrop-blur-sm">
      <style>{KEYFRAMES}</style>
      <button type="button" onClick={finishOnboarding} className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 min-h-10 rounded-full border border-white/20 px-4 font-mono text-[11px] tracking-[0.2em] text-white/80">
        SKIP
      </button>
      <div className="w-full max-w-md text-center font-mono text-cyan-100">
        {step === "title" && (
          <div className="mo-in">
            <p className="text-[10px] tracking-[0.5em] text-cyan-200/70">MOTION CONTROL</p>
            <h2 className="mt-3 text-2xl leading-tight font-bold tracking-[0.12em] text-white sm:text-3xl">YOUR DEVICE IS NOW YOUR CONTROLLER</h2>
          </div>
        )}
        {step === "init" && (
          <ul className="mo-in space-y-2 text-left text-[12px] tracking-[0.18em]">
            <li className="mo-line" style={{ animationDelay: "0s" }}>
              MARK 85 · PILOT INTERFACE <span className="text-cyan-300">INITIALISING</span>
            </li>
            <li className="mo-line" style={{ animationDelay: "0.5s" }}>
              ORIENTATION SENSOR <span className="text-emerald-300">DETECTED ✓</span>
            </li>
            <li className="mo-line" style={{ animationDelay: "1s" }}>
              SCREEN <span className="text-emerald-300">{portrait ? "PORTRAIT" : "LANDSCAPE"} ✓</span>
            </li>
            <li className="mo-line" style={{ animationDelay: "1.5s" }}>
              GYRO STABILISERS <span className="text-cyan-300">CALIBRATING…</span>
            </li>
          </ul>
        )}
        {step === "calib" && (
          <div className="mo-in">
            <Phone anim="mo-still" />
            <p className="mt-4 text-sm tracking-[0.15em] text-white">HOLD YOUR PHONE COMFORTABLY</p>
            <p ref={steady} className="mt-1 text-[11px] tracking-[0.1em] text-cyan-100/70">
              Capturing your neutral position…
            </p>
            <div className="mx-auto mt-3 h-1.5 w-48 overflow-hidden rounded-full bg-white/10">
              <span ref={bar} className="block h-full w-0 rounded-full bg-cyan-300 transition-[width]" />
            </div>
          </div>
        )}
        {step === "online" && (
          <div className="mo-in">
            <p className="text-[10px] tracking-[0.5em] text-cyan-200/70">CALIBRATED ✓</p>
            <h2 className="mt-3 text-2xl font-bold tracking-[0.14em] text-white">FLIGHT CONTROLS ONLINE</h2>
          </div>
        )}
        {step === "demo" && (
          <div className="mo-in">
            <div className="grid grid-cols-3 gap-2">
              <DemoCard anim="mo-lr" label="TILT LEFT / RIGHT" text={d.lr} />
              <DemoCard anim="mo-fwd" label="TILT FORWARD" text={d.fwd} />
              <DemoCard anim="mo-back" label="TILT BACK" text={d.back} />
            </div>
            <Practice />
            <p className="mt-3 text-[11px] leading-relaxed tracking-[0.05em] text-cyan-50/75">{d.tip}</p>
            <button type="button" onClick={finishOnboarding} className="btn btn-primary mt-4 min-h-11 px-6 font-sans text-sm">
              Start playing
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function DemoCard({ anim, label, text }: { anim: string; label: string; text: string }) {
  return (
    <div className="rounded-xl border border-cyan-200/20 bg-white/5 p-2">
      <Phone anim={anim} />
      <p className="mt-2 text-[9px] tracking-[0.2em] text-cyan-200">{label}</p>
      <p className="mt-1 font-sans text-[11px] leading-snug text-white/85">{text}</p>
    </div>
  );
}

function Phone({ anim }: { anim: string }) {
  return (
    <div className="mx-auto grid h-16 place-items-center [perspective:240px]">
      <div className={`${anim} h-9 w-14 rounded-md border-2 border-cyan-100/80 bg-cyan-300/10 shadow-[0_0_18px_rgba(103,232,249,0.35)]`}>
        <div className="m-1 h-[calc(100%-0.5rem)] rounded-sm bg-gradient-to-br from-cyan-300/30 to-transparent" />
      </div>
    </div>
  );
}

/** A safe practice gauge: the live tilt as a dot, with each direction ticked once reached. */
function Practice() {
  const dot = useRef<HTMLSpanElement>(null);
  const [done, setDone] = useState({ l: false, r: false, f: false, b: false });
  const seen = useRef(done);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const { x, y } = motion.preview;
      if (dot.current) dot.current.style.transform = `translate(${x * 34}px, ${-y * 34}px)`;
      const s = seen.current;
      const next = { l: s.l || x < -0.6, r: s.r || x > 0.6, f: s.f || y > 0.6, b: s.b || y < -0.6 };
      if (next.l !== s.l || next.r !== s.r || next.f !== s.f || next.b !== s.b) {
        seen.current = next;
        setDone(next);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  const tick = (ok: boolean, t: string) => <span className={ok ? "text-emerald-300" : "text-white/40"}>{ok ? `${t} ✓` : t}</span>;
  return (
    <div className="mt-4 flex items-center justify-center gap-4">
      <div aria-hidden className="relative grid h-20 w-20 place-items-center rounded-full border border-cyan-200/40 bg-cyan-300/5">
        <span className="absolute h-px w-full bg-cyan-200/15" />
        <span className="absolute h-full w-px bg-cyan-200/15" />
        <span ref={dot} className="h-3 w-3 rounded-full bg-cyan-200 shadow-[0_0_10px_rgba(103,232,249,0.9)]" />
      </div>
      <p className="grid grid-cols-2 gap-x-3 gap-y-1 text-left text-[10px] tracking-[0.15em]" aria-live="polite">
        {tick(done.l, "LEFT")}
        {tick(done.r, "RIGHT")}
        {tick(done.f, "FORWARD")}
        {tick(done.b, "BACK")}
      </p>
    </div>
  );
}

const KEYFRAMES = `
@keyframes mo-in { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
.mo-in { animation: mo-in .45s ease-out both }
.mo-line { opacity: 0; animation: mo-in .35s ease-out forwards }
@keyframes mo-lr { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-24deg) } 75% { transform: rotate(24deg) } }
@keyframes mo-fwd { 0%,100% { transform: rotateX(0) } 50% { transform: rotateX(42deg) } }
@keyframes mo-back { 0%,100% { transform: rotateX(0) } 50% { transform: rotateX(-42deg) } }
@keyframes mo-still { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-2px) } }
.mo-lr { animation: mo-lr 2.4s ease-in-out infinite }
.mo-fwd { animation: mo-fwd 2.4s ease-in-out infinite }
.mo-back { animation: mo-back 2.4s ease-in-out infinite }
.mo-still { animation: mo-still 2s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .mo-lr, .mo-fwd, .mo-back, .mo-still { animation: none } }
`;

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="w-24 font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex rounded-full border border-white/15 p-0.5">
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={`rounded-full px-3 py-1 text-xs font-semibold transition ${v === value ? "bg-white text-black" : "text-white/75 hover:text-white"}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-24 shrink-0 font-semibold">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300" />
      <span className="w-12 text-right font-mono text-xs text-white/70">{fmt(value)}</span>
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-24 shrink-0 font-semibold">{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-cyan-300" />
    </label>
  );
}

/** Motion settings for Controls & settings (touch devices). */
export function MotionSettings() {
  const p = useMotionPrefs();
  const status = useMotionUi((s) => s.status);
  const live = status === "live";
  const statusText = live ? "Sensors live" : status === "denied" ? "Access declined" : status === "unsupported" ? "No motion sensors on this device" : status === "requesting" ? "Starting…" : "Off";
  return (
    <section aria-label="Motion controls" className="space-y-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Motion controls</p>
        <p className="font-mono text-[11px] text-white/60">{statusText}</p>
      </div>
      <Seg<ControlMode> label="Controls" value={p.mode} options={[["touch", "Touch"], ["motion", "Motion"], ["hybrid", "Hybrid ★"]]} onChange={(mode) => p.set({ mode })} />
      <p className="text-xs text-stone-dim">Hybrid (recommended): stick and tilt together, the stick wins where touched. Motion: tilt walks and flies, buttons for actions.</p>
      <div className="flex flex-wrap gap-2">
        {!live && status !== "unsupported" && (
          <button type="button" className="btn btn-primary min-h-10 px-4 text-sm" onClick={() => void startMotion(!p.onboarded)}>
            Enable motion
          </button>
        )}
        {live && (
          <>
            <button type="button" className="btn btn-ghost min-h-10 px-4 text-sm" onClick={recenter} aria-label="Recenter controls">
              Recenter controls
            </button>
            <button type="button" className="btn btn-ghost min-h-10 px-4 text-sm" onClick={() => void startMotion(true)}>
              Replay tutorial
            </button>
          </>
        )}
      </div>
      <Slider label="Horizontal" value={p.hSens} min={0.5} max={2} step={0.05} onChange={(hSens) => p.set({ hSens })} fmt={(v) => `${v.toFixed(2)}×`} />
      <Slider label="Vertical" value={p.vSens} min={0.5} max={2} step={0.05} onChange={(vSens) => p.set({ vSens })} fmt={(v) => `${v.toFixed(2)}×`} />
      <Slider label="Smoothing" value={p.smoothing} min={0} max={1} step={0.05} onChange={(smoothing) => p.set({ smoothing })} fmt={(v) => `${Math.round(v * 100)}%`} />
      <Slider label="Dead zone" value={p.deadZone} min={2} max={8} step={0.5} onChange={(deadZone) => p.set({ deadZone })} fmt={(v) => `${v}°`} />
      <Slider label="Full tilt" value={p.range} min={18} max={45} step={1} onChange={(range) => p.set({ range })} fmt={(v) => `${v}°`} />
      <Slider label="Camera bank" value={p.bank} min={0} max={2} step={0.1} onChange={(bank) => p.set({ bank })} fmt={(v) => `${Math.round(v * 100)}%`} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Toggle label="Invert left/right" value={p.invertX} onChange={(invertX) => p.set({ invertX })} />
        <Toggle label="Invert up/down" value={p.invertY} onChange={(invertY) => p.set({ invertY })} />
        <Toggle label="Shake gestures" value={p.shake} onChange={(shake) => p.set({ shake })} />
      </div>
      <p className="text-xs text-stone-dim">Double shake: Iron Man boosts in flight, Spider-Man flips in the air. Off by default.</p>
      <Seg<StuntFrequency> label="Stunt shots" value={p.stunts} options={[["off", "Off"], ["low", "Low"], ["normal", "Normal"], ["high", "High"]]} onChange={(stunts) => p.set({ stunts })} />
    </section>
  );
}
