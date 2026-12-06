// Close-ups of the human hero's face from several angles (film-mode camera), to check the baked
// face from all sides. Usage: node scripts/face/preview.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.addInitScript(() => localStorage.setItem("kcs-quality", "high"));
await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(2500);
await page.addStyleTag({ content: "body * { visibility: hidden } canvas { visibility: visible }" });

const shots = [
  ["front", 0, 1.64, 1.25, 26],
  ["three-quarter", 0.7, 1.64, 1.25, 26],
  ["side", 1.45, 1.64, 1.25, 26],
  ["other-side", -0.8, 1.66, 1.25, 26],
  ["above", 0.35, 1.95, 1.3, 28],
  ["full", 0.4, 1.3, 3.2, 40],
];
for (const [name, ang, h, dist, fov] of shots) {
  await page.evaluate(
    ([ang, h, dist, fov]) => {
      const H = window.__hero;
      const p = H.rt.pos;
      const yaw = H.rt.yaw; // facing direction: (-sin yaw, -cos yaw)
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const a = Math.atan2(fx, fz) + ang;
      H.film.camera = (cam) => {
        cam.position.set(p.x + Math.sin(a) * dist, p.y + h, p.z + Math.cos(a) * dist);
        cam.lookAt(p.x, p.y + (dist > 2 ? 1 : 1.6), p.z);
        cam.fov = fov;
        cam.updateProjectionMatrix();
      };
    },
    [ang, h, dist, fov],
  );
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/face_${name}.png` });
}
await browser.close();
