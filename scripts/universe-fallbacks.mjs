// Milestone 11: no-WebGL fallback, mobile (touch) game, and the settings sheet.
// Usage: node scripts/universe-fallbacks.mjs <baseUrl> <outDir>
import { chromium, devices } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const log = (p) => p.on("pageerror", (e) => console.log("pageerror", e.message));

// 1. No WebGL: /#explore must land on the readable fallback, not a black screen.
let browser = await chromium.launch({ channel: "chrome", args: ["--disable-3d-apis", "--disable-webgl"] });
let page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
log(page);
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/f1_nowebgl.png` });
console.log("no-webgl text:", (await page.locator("body").innerText()).slice(0, 200).replace(/\n+/g, " | "));
await browser.close();

// 2. Mobile: the gateway and the game with touch controls.
browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
page = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
log(page);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(4000);
await page.screenshot({ path: `${out}/f2_mobile_gateway.png` });
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await page.screenshot({ path: `${out}/f3_mobile_choice.png` });
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/f4_mobile_play.png` });
await browser.close();

// 3. Settings: quality and motion in the controls sheet, saved on the device.
browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
log(page);
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await page.keyboard.press("Digit1");
await page.getByRole("button", { name: /Controls and settings/ }).click();
await page.getByRole("radio", { name: "Low" }).click();
await page.getByRole("radio", { name: "Reduced" }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/f5_settings.png` });
console.log("saved:", await page.evaluate(() => [localStorage.getItem("kcs-quality"), localStorage.getItem("kcs-motion")].join(",")));
await page.getByRole("radio", { name: "Auto" }).click();
await page.getByRole("radio", { name: "System" }).click();
await browser.close();
