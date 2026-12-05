// The opening, shot by shot: gateway sequence, activation, the seven fall shots, the landing.
// Usage: node scripts/universe.mjs <baseUrl> <outDir> [width] [height]
import { chromium } from "@playwright/test";
const [base, out, w = "1440", h = "900"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--autoplay-policy=no-user-gesture-required"] });
const page = await (await browser.newContext({ viewport: { width: +w, height: +h } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name);
};
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.evaluate(() => localStorage.removeItem("kcs-gateway-seen"));
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1600);
await shot("u01_line1");
await page.waitForTimeout(3300);
await shot("u02_line2");
await page.waitForTimeout(5200);
await shot("u03_title");
await page.getByRole("button", { name: /ENTER THE UNIVERSE/ }).hover();
await page.waitForTimeout(500);
await shot("u04_gate_hover");
await page.getByRole("button", { name: /ENTER THE UNIVERSE/ }).click();
await page.waitForTimeout(900);
await shot("u05_activation");
await page.waitForFunction(() => window.__fall, null, { timeout: 60000 });
const at = async (t, name) => {
  await page.waitForFunction((t) => window.__fall && window.__fall.t >= t, t, { timeout: 120000, polling: 16 });
  await shot(name);
};
for (const [t, n] of [[1.0, "f1_drop"], [2.4, "f2_face"], [3.8, "f3_side"], [5.2, "f4_below"], [6.8, "f5_orbit"], [8.6, "f6_shoulder"], [9.9, "f7_dive"]]) await at(t, n);
await page.waitForFunction(() => window.__hero && window.__hero.game.getState().phase === "landing", null, { timeout: 180000 });
const land = async (cond, name, wait = 0) => {
  await page.waitForFunction(cond, null, { timeout: 60000, polling: 16 });
  if (wait) await page.waitForTimeout(wait);
  await shot(name);
};
await land(() => window.__hero.opening.t > 0.5, "l1_portal");
await land(() => window.__hero.rt.pos.y < 40, "l2_track");
await land(() => window.__hero.rt.pos.y < 5, "l3_slowmo");
await land(() => window.__hero.opening.since > 0.3, "l4_impact");
await land(() => window.__hero.opening.since > 1.8, "l5_welcome");
await land(() => window.__hero.game.getState().phase === "play", "l6_play", 1200);
await browser.close();
