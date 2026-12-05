// Close-ups of the procedural human hero: select screen, idle, and each signature move.
// Usage: node scripts/game-human.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { enterToSelect } from "./lib/enter.mjs";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/", { waitUntil: "networkidle" });
await enterToSelect(page);
await page.waitForFunction(() => performance.getEntriesByName("game:ready").length > 0, null, { timeout: 180000 });
await page.getByRole("radio", { name: /Kamalan/ }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/human_select.png` });
await page.getByRole("button", { name: /^Play as/ }).click();
await page.waitForTimeout(3500);
const front = async (name, setup, wait = 700, dist = 0) => {
  await page.evaluate(([setup, dist]) => {
    const r = window.__hero.rt;
    window.__hero.pad.zoom = 0.38;
    r.vel.set(0, 0, 0);
    r.camYaw = r.yaw + Math.PI;
    r.camPitch = -0.05 + dist;
    if (setup === "this") { r.attackKind = 0; r.attackT = 0; }
    if (setup === "hair") { r.attackKind = 1; r.attackT = 0; }
    if (setup === "shades") { r.attackKind = 2; r.attackT = 0; }
  }, [setup, dist]);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name);
};
await front("human_idle", "idle", 1500);
await front("human_this", "this", 800);
await front("human_hair", "hair", 750);
await front("human_shades", "shades", 650);
await browser.close();
