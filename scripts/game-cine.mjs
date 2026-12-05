// Cinematic stunt check: each hero presses Q; shots mid-orbit. Logs page errors and audio state.
// Usage: node scripts/game-cine.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { enterToSelect } from "./lib/enter.mjs";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--autoplay-policy=no-user-gesture-required"] });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.screenshot({ path: `${out}/site_header.png`, clip: { x: 0, y: 0, width: 1366, height: 80 } });
await enterToSelect(page);
await page.waitForFunction(() => performance.getEntriesByName("game:ready").length > 0, null, { timeout: 180000 });
for (const hero of ["Spider-Man", "Iron Man", "Kamalan"]) {
  await page.getByRole("radio", { name: new RegExp(hero) }).click();
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: /^Play as/ }).click();
  await page.waitForTimeout(3500);
  await page.keyboard.press("q");
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/cine_${hero.replace(/\W/g, "")}.png` });
  console.log(hero, await page.evaluate(() => ({ t: window.__hero.rt.cine.t.toFixed(2), scale: window.__hero.rt.timeScale.toFixed(2), mode: window.__hero.rt.mode })));
  await page.waitForTimeout(2600);
  // Back to hero select.
  await page.getByRole("button", { name: /switch hero/ }).click();
  await page.waitForTimeout(800);
}
await browser.close();
