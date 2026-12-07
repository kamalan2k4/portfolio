// Close-ups of Spider-Man unmasked (Kamalan's head on the suit, src/game/rig/unmask.ts) from
// several angles and with several expressions, to check the join, the scale and the face rig.
// Usage: node scripts/trailer/preview-unmask.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text().slice(0, 300)));
await page.addInitScript(() => localStorage.setItem("kcs-quality", "high"));
await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(1500);
await page.evaluate(() => window.__hero.game.getState().setHero("spiderman"));
await page.waitForTimeout(4000);
await page.addStyleTag({ content: "body * { visibility: hidden } canvas { visibility: visible }" });
await page.evaluate(() => {
  const H = window.__hero;
  H.film.unmask = true;
  H.film.kinematic = true;
  H.film.pose = { weights: {}, head: { turn: 0, nod: 0, tilt: 0 } };
});
await page.waitForTimeout(3000);

const faces = {
  neutral: {},
  sad: { browInnerUp: 1, lids: 0.45, frown: 0.7, mouthOpen: 0.12, gazeY: -0.15 },
  tense: { browDown: 1, lids: 0.2, frown: 0.3 },
  blink: { blink: 1 },
  lookLeft: { gazeX: 0.35, gazeY: 0.15 },
};
const shots = [
  ["front", 0, 1.62, 1.1, 26, "neutral"],
  ["front-sad", 0, 1.62, 0.8, 24, "sad"],
  ["front-tense", 0, 1.62, 0.8, 24, "tense"],
  ["front-blink", 0, 1.62, 0.8, 24, "blink"],
  ["front-look", 0, 1.62, 0.8, 24, "lookLeft"],
  ["three-quarter", 0.7, 1.62, 1.1, 26, "sad"],
  ["side", 1.5, 1.62, 1.1, 26, "neutral"],
  ["back", 3.1, 1.7, 1.3, 28, "neutral"],
  ["neck-low", 0.4, 1.35, 1.0, 30, "neutral"],
  ["full", 0.4, 1.2, 3.4, 40, "neutral"],
  // A deep nod (the slump): the neck must bend inside the collar, no skin out of it.
  ["nod-side", 1.5, 1.55, 1.0, 30, "sad", 0.75],
  ["nod-back", 2.4, 1.6, 1.0, 30, "sad", 0.75],
  ["nod-front-low", 0.3, 1.25, 1.0, 34, "sad", 0.75],
  ["up-side", 1.4, 1.6, 1.0, 30, "neutral", -0.55],
];
for (const [name, ang, h, dist, fov, face, nod = 0] of shots) {
  await page.evaluate(
    ([ang, h, dist, fov, f, nod]) => {
      const H = window.__hero;
      H.film.face = f;
      H.film.pose = { weights: {}, head: { turn: 0, nod, tilt: 0 } };
      const p = H.rt.pos;
      const yaw = H.rt.yaw;
      const a = Math.atan2(-Math.sin(yaw), -Math.cos(yaw)) + ang;
      H.film.camera = (cam) => {
        cam.position.set(p.x + Math.sin(a) * dist, p.y + h, p.z + Math.cos(a) * dist);
        cam.lookAt(p.x, p.y + (dist > 2 ? 1 : 1.6), p.z);
        cam.fov = fov;
        cam.updateProjectionMatrix();
      };
    },
    [ang, h, dist, fov, faces[face], nod],
  );
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/unmask_${name}.png` });
}
await browser.close();
