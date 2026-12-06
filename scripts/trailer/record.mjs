// Records a trailer frame by frame at 1920×1080: the page runs on a virtual clock (rAF,
// performance.now and Date.now are stepped by this script), each shot from shots.js sets up
// the hero, camera, pose and overlays, and every frame is a screenshot. Writes JPEG frames and
// cues.json (shot starts and hit points, for the score). Encode with encode.py.
// Usage: node scripts/trailer/record.mjs <baseUrl> <ironman|spiderman|human> <outDir> [fromShot] [toShot]
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [base, which, out, fromArg, toArg] = process.argv.slice(2);
const FPS = 30;
const here = dirname(fileURLToPath(import.meta.url));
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

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await ctx.addInitScript(CLOCK);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => {
  if (m.type() === "error") console.log("console", m.text().slice(0, 200));
});

await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall, null, { timeout: 240000 });
// The shot library and the overlay.
await page.addScriptTag({ content: readFileSync(join(here, "shots.js"), "utf8") });
await page.evaluate((w) => window.__T.init(w), which);
const plan = await page.evaluate(() => window.__T.plan.map((s) => ({ name: s.name, dur: s.dur })));
const from = fromArg ? Number(fromArg) : 0;
const to = toArg ? Number(toArg) : plan.length - 1;
console.log(`${which}: ${plan.length} shots, ${plan.reduce((a, s) => a + s.dur, 0).toFixed(1)} s`);

let frame = 0;
const cues = [];
for (let i = 0; i < plan.length; i++) {
  const s = plan[i];
  const n = Math.round(s.dur * FPS);
  if (i > to) break;
  if (i < from) {
    // Fast-forward: run the shot unrecorded so later shots start from the same state.
    await page.evaluate(async (k) => window.__T.setup(k), i);
    await page.evaluate(([k, n]) => { for (let f = 0; f < n; f++) window.__T.frame(k, f / 30, f); }, [i, n]);
    frame += n;
    continue;
  }
  const t0 = Date.now();
  // Setup may wait in real time (loading, the game reaching a state).
  await page.evaluate(async (k) => window.__T.setup(k), i);
  cues.push({ shot: s.name, at: frame / FPS });
  for (let f = 0; f < n; f++) {
    const hits = await page.evaluate(([k, f]) => window.__T.frame(k, f / 30, f), [i, f]);
    for (const h of hits ?? []) cues.push({ hit: h, at: frame / FPS });
    await page.screenshot({ path: join(out, `f${String(frame).padStart(5, "0")}.jpg`), type: "jpeg", quality: 92 });
    frame++;
  }
  console.log(`shot ${i} ${s.name}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
writeFileSync(join(out, `cues${from || to < plan.length - 1 ? `-${from}-${to}` : ""}.json`), JSON.stringify({ fps: FPS, frames: frame, plan, cues }, null, 1));
await browser.close();
