"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * The gateway's sky, in plain 2D canvas so the landing page stays light: a slowly turning
 * nebula, three layers of parallax stars, and a spiral of energy around the centre.
 * `warp` (0..1, a ref so it never re-renders) pulls everything into a hyperspace rush.
 */

type Star = { a: number; r: number; z: number; tw: number; hue: number };
type Mote = { a: number; r: number; arm: number; size: number };

const HUES = [42, 190, 265, 325]; // gold, cyan, violet, magenta

function nebula(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "lighter";
  const blobs: [number, number, number, string][] = [
    [0.35, 0.4, 0.42, "rgba(124, 58, 237, 0.30)"],
    [0.65, 0.55, 0.4, "rgba(219, 39, 119, 0.22)"],
    [0.5, 0.3, 0.3, "rgba(8, 145, 178, 0.24)"],
    [0.3, 0.7, 0.32, "rgba(245, 158, 11, 0.13)"],
    [0.72, 0.28, 0.26, "rgba(56, 189, 248, 0.16)"],
    [0.5, 0.52, 0.18, "rgba(250, 232, 255, 0.16)"],
    [0.2, 0.3, 0.22, "rgba(168, 85, 247, 0.16)"],
    [0.8, 0.78, 0.28, "rgba(76, 29, 149, 0.28)"],
  ];
  for (const [x, y, r, col] of blobs) {
    const grad = g.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size);
    grad.addColorStop(0, col);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

export function CosmosCanvas({ warp, still }: { warp: RefObject<number>; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    const neb = nebula(768);
    const stars: Star[] = Array.from({ length: 520 }, () => ({ a: Math.random() * Math.PI * 2, r: Math.sqrt(Math.random()), z: 0.25 + Math.random() * 0.75, tw: Math.random() * 6.28, hue: HUES[Math.floor(Math.random() * 4)] }));
    const motes: Mote[] = Array.from({ length: 760 }, () => {
      const r = 0.04 + Math.pow(Math.random(), 0.7) * 0.5;
      const arm = Math.floor(Math.random() * 3);
      return { r, arm, a: (arm * Math.PI * 2) / 3 + Math.log(r) * 2.4 + (Math.random() - 0.5) * 0.7, size: 0.6 + Math.random() * 1.6 };
    });
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (still) draw(0);
    });
    ro.observe(canvas);

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.ty = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let time = 0;
    let wv = 0;
    function draw(dt: number) {
      time += dt;
      wv += ((warp.current ?? 0) - wv) * Math.min(1, dt * 1.6);
      mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 2);
      mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 2);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.hypot(w, h) / 2;
      ctx!.globalCompositeOperation = "source-over";
      ctx!.fillStyle = "#04020b";
      ctx!.fillRect(0, 0, w, h);

      // Nebula, slowly turning, swelling with the warp.
      ctx!.save();
      ctx!.translate(cx - mouse.x * 10, cy - mouse.y * 10);
      ctx!.rotate(time * 0.012 + wv * 0.8);
      const ns = R * 2.3 * (1 + wv * 0.6);
      ctx!.globalAlpha = 0.95;
      ctx!.drawImage(neb, -ns / 2, -ns / 2, ns, ns);
      ctx!.restore();
      ctx!.globalAlpha = 1;
      ctx!.globalCompositeOperation = "lighter";

      // Stars: drift in idle, stream outward as streaks in the warp.
      for (const s of stars) {
        const prevR = s.r;
        s.a += dt * 0.004 * s.z;
        if (wv > 0.01) {
          s.r *= 1 + dt * wv * 3.2 * (0.25 + s.r) * s.z;
          if (s.r > 1.1) {
            s.r = 0.02 + Math.random() * 0.08;
            continue;
          }
        }
        const px = mouse.x * 22 * s.z;
        const py = mouse.y * 22 * s.z;
        const x = cx + Math.cos(s.a) * s.r * R - px;
        const y = cy + Math.sin(s.a) * s.r * R - py;
        const tw = 0.55 + 0.45 * Math.sin(time * (1.5 + s.z * 2) + s.tw);
        const light = 70 + s.z * 25;
        if (wv > 0.05) {
          const x0 = cx + Math.cos(s.a) * prevR * R * (1 - wv * 0.15) - px;
          const y0 = cy + Math.sin(s.a) * prevR * R * (1 - wv * 0.15) - py;
          ctx!.strokeStyle = `hsla(${s.hue}, 90%, ${light}%, ${0.4 + wv * 0.6})`;
          ctx!.lineWidth = s.z * (1 + wv * 1.5);
          ctx!.beginPath();
          ctx!.moveTo(x0, y0);
          ctx!.lineTo(x, y);
          ctx!.stroke();
        } else {
          ctx!.fillStyle = `hsla(${s.hue}, 70%, ${light}%, ${tw * s.z})`;
          const sz = s.z * 1.7;
          ctx!.fillRect(x, y, sz, sz);
        }
      }

      // The energy spiral around the centre.
      const scale = Math.min(w, h) * 0.95 * (1 + wv * 0.8);
      for (const m of motes) {
        m.a += dt * (0.12 / (m.r + 0.06)) * (1 + wv * 7);
        if (wv > 0.01) {
          m.r -= dt * wv * 0.25 * m.r;
          if (m.r < 0.03) m.r = 0.5 + Math.random() * 0.05;
        }
        const x = cx + Math.cos(m.a) * m.r * scale - mouse.x * 6;
        const y = cy + Math.sin(m.a) * m.r * scale * 0.62 - mouse.y * 6;
        const hue = m.r < 0.15 ? 42 : m.r < 0.28 ? 325 : m.r < 0.4 ? 265 : 190;
        ctx!.fillStyle = `hsla(${hue}, 95%, 68%, ${(0.18 + wv * 0.5) * (1 - m.r * 1.2)})`;
        ctx!.fillRect(x, y, m.size, m.size);
      }

      // Core glow.
      const core = Math.min(w, h) * (0.18 + wv * 0.9);
      const grad = ctx!.createRadialGradient(cx, cy, 0, cx, cy, core);
      grad.addColorStop(0, `rgba(255, 245, 255, ${0.16 + wv * 0.8})`);
      grad.addColorStop(0.35, `rgba(167, 139, 250, ${0.1 + wv * 0.4})`);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx!.fillStyle = grad;
      ctx!.fillRect(cx - core, cy - core, core * 2, core * 2);
    }

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(dt);
      raf = requestAnimationFrame(loop);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !still) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };
    if (still) draw(0.016);
    else raf = requestAnimationFrame(loop);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [warp, still]);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 h-full w-full" />;
}
