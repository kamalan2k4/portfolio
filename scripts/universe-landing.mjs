// The arrival only: skips the fall, then shoots the landing beats (portal, parachute open,
// gliding, cut away, slow motion, three-point landing, welcome).
// Usage: node scripts/universe-landing.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name, await page.evaluate(() => JSON.stringify({ y: window.__hero?.rt.pos.y.toFixed(1), portal: window.__hero?.opening.portal.toFixed(2), since: window.__hero?.opening.since.toFixed(2) })));
};
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 60000 });
await page.waitForTimeout(800);
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero && window.__hero.game.getState().phase === "landing", null, { timeout: 180000 });
const land = async (cond, name) => {
  await page.waitForFunction(cond, null, { timeout: 60000, polling: 16 });
  await shot(name);
};
await land(() => window.__hero.opening.t > 0.6, "m1_portal");
await land(() => window.__hero.opening.chuteAt >= 0, "m2_chute_pull");
await land(() => window.__hero.opening.chuteAt >= 0 && window.__hero.opening.t - window.__hero.opening.chuteAt > 0.5, "m2b_chute_inflating");
await land(() => window.__hero.rt.pos.y < 22, "m2c_chute_glide");
await page.waitForFunction(() => window.__hero.rt.pos.y < 12, null, { timeout: 60000, polling: 16 });
const sink = await page.evaluate(() => window.__hero.rt.vel.y);
console.log(`${sink > -10 ? "PASS" : "FAIL"} under the canopy he sinks slowly (${sink.toFixed(1)} m/s at 12 m)`);
await shot("m2d_chute_low");
await land(() => window.__hero.opening.cutAt >= 0, "m2e_cutaway");
await land(() => window.__hero.rt.pos.y < 3, "m3b_slowmo");
await land(() => window.__hero.opening.cutAt >= 0 && window.__hero.opening.t - window.__hero.opening.cutAt > 1.0, "m3c_canopy_away");
await land(() => window.__hero.opening.since > 0.15, "m4_impact");
await land(() => window.__hero.opening.since > 2.0, "m5_welcome");
await land(() => window.__hero.game.getState().phase === "play", "m6_play");
await page.waitForTimeout(1500);
await shot("m7_play");
await browser.close();
