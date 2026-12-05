// Milestone 10: the "Go to" bar, the on-screen marker and edge arrow, Travel, holo-panels, E to open.
// Usage: node scripts/universe-nav.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = async (name, wait = 0) => {
  if (wait) await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name);
};
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await page.keyboard.press("Digit1");
await shot("g1_bar", 1200);
await page.getByRole("button", { name: /Career/ }).click();
await shot("g2_target", 1000);
// Turn away so the target is off screen: the edge arrow.
await page.evaluate(() => { window.__hero.rt.camYaw += Math.PI * 0.8; });
await shot("g3_arrow", 800);
await page.getByRole("button", { name: /^Travel/ }).click();
await shot("g4_arrived", 1500);
await page.keyboard.press("KeyE");
await shot("g5_open", 1200);
await page.keyboard.press("Escape");
await page.keyboard.press("Digit3");
await page.waitForTimeout(400);
await page.keyboard.press("KeyG");
await shot("g6_projects", 1500);
// Face the place from its viewpoint: the holo-panel above it.
await page.evaluate(() => {
  const { rt: r, way } = window.__hero;
  const dx = r.pos.x - way.tx;
  const dz = r.pos.z - way.tz;
  const l = Math.hypot(dx, dz) || 1;
  r.yaw = r.camYaw = Math.atan2(dx, dz);
  r.camPitch = 0.22;
});
await shot("g7_panel", 1500);
await browser.close();
