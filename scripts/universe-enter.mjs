// Feedback round: the ENTER transition (no white flash), the fall without islands, the
// in-game music player, and the map links. Usage: node scripts/universe-enter.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 657 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(3500);
const enter = page.getByRole("button", { name: /Enter the universe/i });
console.log("cursor:", await enter.evaluate((el) => getComputedStyle(el).cursor));
await enter.click();
// Sample brightness through the transition: a white flash would show as a bright frame.
let brightest = 0;
for (let i = 0; i < 14; i++) {
  await page.waitForTimeout(250);
  const buf = await page.screenshot({ path: i % 3 === 0 ? `${out}/e_${i}.png` : undefined });
  const lum = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 64; c.height = 32;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, 64, 32);
    const d = g.getImageData(0, 0, 64, 32).data;
    let s = 0;
    for (let k = 0; k < d.length; k += 4) s += (d[k] + d[k + 1] + d[k + 2]) / 3;
    return s / (d.length / 4);
  }, buf.toString("base64"));
  brightest = Math.max(brightest, lum);
}
console.log("brightest mean luminance during transition:", brightest.toFixed(1));
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/e_fall1.png` });
await page.waitForTimeout(3000);
await page.screenshot({ path: `${out}/e_fall2.png` });
// Skip the rest of the fall and the landing until the identity choice shows.
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/e_play.png` });
await page.getByRole("button", { name: /Music/ }).first().click();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${out}/e_music.png` });
console.log("iframe:", await page.locator("iframe[title='Spotify player']").getAttribute("src"));
await page.getByRole("button", { name: /Hide the music player/ }).click();
await page.keyboard.press("KeyM");
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}/e_map.png` });
await browser.close();
