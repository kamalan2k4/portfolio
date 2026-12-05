// Character select and HUD at common laptop sizes, plus input-isolation checks.
// Usage: node scripts/game-laptop.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { enterToSelect } from "./lib/enter.mjs";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
for (const [w, h] of [[1366, 768], [1280, 720], [1536, 864]]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await enterToSelect(page);
  await page.waitForFunction(() => performance.getEntriesByName("game:ready").length > 0, null, { timeout: 180000 });
  await page.waitForTimeout(2000);
  // Does the select panel fit without its content being cut off?
  const fit = await page.evaluate(() => {
    const s = document.querySelector("section[aria-labelledby=select-title]");
    const play = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Play as"));
    const r = play?.getBoundingClientRect();
    return { overflow: s ? s.scrollHeight - s.clientHeight : -1, playVisible: !!r && r.bottom <= innerHeight && r.top >= 0 };
  });
  await page.screenshot({ path: `${out}/laptop_${w}x${h}_select.png` });
  await page.getByRole("button", { name: /^Play as/ }).click();
  await page.waitForTimeout(3300);
  // Click a HUD button so it holds focus, close what it opened, then play with Shift+arrows and Space.
  await page.getByRole("button", { name: /^Map$/ }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  await page.keyboard.down("ShiftLeft");
  for (const k of ["ArrowUp", "ArrowLeft", "ArrowUp", "ArrowRight"]) await page.keyboard.press(k);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.press("Space");
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({ selection: window.getSelection()?.toString().length ?? 0, dialogs: document.querySelectorAll("dialog[open]").length, scrollY, inertPage: document.querySelector("body > :not([data-game-root])")?.hasAttribute("inert") }));
  await page.screenshot({ path: `${out}/laptop_${w}x${h}_play.png` });
  console.log(`${w}x${h}`, JSON.stringify({ ...fit, ...after }), errors.length ? "ERRORS " + errors.join(" | ") : "ok");
}
await browser.close();
