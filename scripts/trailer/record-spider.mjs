// Records the in-game emotional Spider-Man trailer (src/game/trailer/spiderTrailer.ts) frame by
// frame on a virtual clock (1/30 s steps). The director owns the hero, the face, the camera, the
// grade and the timing; this enters the game, preloads, rolls and captures.
//
// --blur K: real motion blur — K captures across a 180° shutter (the first half of each frame
// interval), averaged into the frame. The director steps in the same sub-steps either way.
// --from S --to S: capture only that screen-time window (seconds; the rest still runs, uncaptured).
// Writes JPEG frames (f00000.jpg…; with --blur, PNG sub-frames: run blend.py on the folder first)
// and frames.json; encode with: python encode.py <ff> <dir> <out.mp4> --silent
// Usage: node scripts/trailer/record-spider.mjs <baseUrl> <outDir> [--every N] [--size WxH] [--blur K] [--from S] [--to S]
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
const blur = Math.max(1, Number(opt("--blur", 1)));
const from = Number(opt("--from", 0));
const to = Number(opt("--to", 1e9));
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

// Preload in real time (the suit, his head, the grade's shaders), then roll on the virtual clock.
await page.evaluate(() => window.__hero.spiderTrailer.prepare());
await page.waitForTimeout(2500);
console.log("timeline", JSON.stringify(await page.evaluate(() => window.__hero.spiderTrailer.timeline)));
await page.evaluate(() => {
  window.__clock.start();
  window.__hero.spiderTrailer.start();
});

const log = [];
let frame = 0;
const t0 = Date.now();
const sub = 1000 / FPS / 2 / blur; // 180° shutter split into `blur` captures
for (;;) {
  const s = await page.evaluate(() => {
    const H = window.__hero;
    const st = H.spiderTrailer.state;
    return { t: st.t, tau: st.tau, scene: st.scene, done: st.done, active: st.active, pos: H.rt.pos.toArray().map((n) => +n.toFixed(2)) };
  });
  if (s.done || !s.active) break;
  const want = frame % every === 0 && s.t >= from && s.t <= to;
  const name = `f${String(frame).padStart(5, "0")}`;
  if (blur === 1) {
    await page.evaluate(() => window.__clock.step(1000 / 30));
    if (want) await page.screenshot({ path: join(out, `${name}.jpg`), type: "jpeg", quality: 92 });
  } else {
    for (let k = 0; k < blur; k++) {
      await page.evaluate((ms) => window.__clock.step(ms), sub);
      if (want) await page.screenshot({ path: join(out, `${name}_${k}.png`), type: "png" });
    }
    await page.evaluate((ms) => window.__clock.step(ms), 1000 / FPS / 2);
  }
  log.push(s);
  if (frame % 150 === 0) console.log(`frame ${frame} t ${s.t.toFixed(2)} tau ${s.tau.toFixed(2)} scene ${s.scene} ${s.pos.join(",")} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  frame++;
  if (frame > FPS * 75) {
    console.log("stopped at 75 s");
    break;
  }
}
writeFileSync(join(out, "frames.json"), JSON.stringify({ fps: FPS, frames: frame, blur, log }, null, 0));
console.log(`${frame} frames, ${(frame / FPS).toFixed(2)} s`);
await page.evaluate(() => window.__clock.step(1000 / 30));
const back = await page.evaluate(() => ({ active: window.__hero.spiderTrailer.state.active, hero: window.__hero.game.getState().hero, film: !!window.__hero.film.camera, unmask: window.__hero.film.unmask, grade: window.__hero.film.grade, cls: document.body.classList.contains("ku-trailer") }));
console.log("after:", JSON.stringify(back));
await browser.close();
