// Records the in-game Iron Man trailer director ("a cinematic journey to Stark Tower",
// src/game/trailer/starkTrailer.ts) frame by frame: the page runs on a virtual clock stepped
// 1/30 s at a time, and every frame is a screenshot. The director owns the hero, the camera and
// the timing, so this only enters the game, lets it preload, rolls and captures.
// Writes JPEG frames and frames.json; encode with: python encode.py <dir> <out.mp4> --silent
// Usage: node scripts/trailer/record-stark.mjs <baseUrl> <outDir> [--every N] [--size WxH]
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const [base, out] = args;
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i > 0 ? args[i + 1] : d;
};
const every = Number(opt("--every", 1));
const [W, H] = opt("--size", "1920x1080").split("x").map(Number);
const FPS = 30;
mkdirSync(out, { recursive: true });

const CLOCK = `(() => {
  const realRaf = window.requestAnimationFrame.bind(window);
  const realCancel = window.cancelAnimationFrame.bind(window);
  const realNow = performance.now.bind(performance);
  const realDate = Date.now.bind(Date);
  let virt = false, t = 0, base = 0, id = 1e6;
  const q = new Map();
  performance.now = () => (virt ? t : realNow());
  Date.now = () => (virt ? base + t : realDate());
  window.requestAnimationFrame = (cb) => { if (!virt) return realRaf(cb); const i = ++id; q.set(i, cb); return i; };
  window.cancelAnimationFrame = (i) => { if (q.has(i)) q.delete(i); else realCancel(i); };
  window.__clock = {
    start() { t = realNow(); base = realDate() - t; virt = true; },
    step(ms) { t += ms; const cbs = [...q.values()]; q.clear(); for (const cb of cbs) { try { cb(t); } catch (e) { console.error(e); } } },
    get virtual() { return virt; },
  };
  try { localStorage.setItem("kcs-quality", "high"); localStorage.setItem("kcs-motion", "full"); localStorage.setItem("ku.motion.v1", JSON.stringify({ mode: "touch", offered: true })); } catch {}
})();`;

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx.addInitScript(CLOCK);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => {
  if (m.type() === "error") console.log("console", m.text().slice(0, 200));
});

await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(2500);

// Preload in real time (models, the armour bay), then roll on the virtual clock.
await page.evaluate(() => window.__hero.trailer.prepare());
await page.waitForTimeout(1500);
await page.evaluate(() => {
  window.__clock.start();
  window.__hero.trailer.start();
});

const log = [];
let frame = 0;
const t0 = Date.now();
for (;;) {
  const s = await page.evaluate(() => {
    window.__clock.step(1000 / 30);
    const H = window.__hero;
    const st = H.trailer.state;
    return { t: st.t, scene: st.scene, done: st.done, active: st.active, pos: H.rt.pos.toArray().map((n) => +n.toFixed(2)), hero: H.game.getState().hero, seq: H.seq.active ? +H.seq.t.toFixed(2) : null };
  });
  if (s.done || !s.active) break;
  if (frame % every === 0) await page.screenshot({ path: join(out, `f${String(frame).padStart(5, "0")}.jpg`), type: "jpeg", quality: 92 });
  log.push(s);
  if (frame % 150 === 0) console.log(`frame ${frame} t ${s.t.toFixed(2)} scene ${s.scene} ${s.hero} ${s.pos.join(",")}${s.seq !== null ? ` seq ${s.seq}` : ""} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  frame++;
  if (frame > FPS * 60) {
    console.log("stopped at 60 s");
    break;
  }
}
writeFileSync(join(out, "frames.json"), JSON.stringify({ fps: FPS, frames: frame, log }, null, 0));
console.log(`${frame} frames, ${(frame / FPS).toFixed(2)} s`);
// Back to the game: the next frame restores it.
await page.evaluate(() => window.__clock.step(1000 / 30));
const back = await page.evaluate(() => ({ active: window.__hero.trailer.state.active, hero: window.__hero.game.getState().hero, film: !!window.__hero.film.camera, cls: document.body.classList.contains("ku-trailer") }));
console.log("after:", JSON.stringify(back));
await browser.close();
