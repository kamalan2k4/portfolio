// Aerial establishing shots of the city (dev inspection).
// Usage: node scripts/game-aerial.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /Enter the city/ }).click();
await page.waitForFunction(() => performance.getEntriesByName("game:ready").length > 0, null, { timeout: 180000 });
await page.getByRole("radio", { name: /Iron Man/ }).click();
await page.waitForTimeout(2500);
await page.getByRole("button", { name: /^Play as/ }).click();
await page.waitForTimeout(3200);
const shots = [
  ["aerial_south", [0, 170, 420], Math.PI * 0, -0.42],
  ["aerial_park", [-30, 120, -60], Math.PI * 0, -0.5],
  ["street_level", [42, 6, 60], 0, -0.02],
];
for (const [name, [x, y, z], yaw, pitch] of shots) {
  await page.evaluate(([x, y, z, yaw, pitch]) => {
    const r = window.__hero.rt;
    r.mode = "fly";
    r.pos.set(x, y, z);
    r.vel.set(0, 0, 0);
    r.yaw = yaw;
    r.camYaw = yaw;
    r.camPitch = pitch;
  }, [x, y, z, yaw, pitch]);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name);
}
await browser.close();
