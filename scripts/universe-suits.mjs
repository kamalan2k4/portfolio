// Milestone 4 flow: identity choice after the landing, the suit selector with its hologram,
// suiting up, and taking the suit off with T.
// Usage: node scripts/universe-suits.mjs <baseUrl> <outDir>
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
const state = () => page.evaluate(() => { const g = window.__hero.game.getState(); return `${g.hero} ${g.suitUi} ${g.suitFocus}`; });
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await shot("s1_choice", 700);
await page.getByRole("button", { name: /Suit Up/ }).click();
await shot("s2_selector_ironman", 2500);
await page.keyboard.press("ArrowDown");
await shot("s3_selector_spiderman", 2500);
console.log(await state());
await page.keyboard.press("ArrowUp");
await page.waitForTimeout(300);
await page.getByRole("button", { name: /Suit up as Iron Man/ }).click();
// The suit-up plays as a cinematic (later milestones); check it starts, then skip to its end.
await page.waitForFunction(() => window.__hero.seq.active && window.__hero.seq.kind === "iron-on", null, { timeout: 10000 });
await page.waitForTimeout(1500);
await page.evaluate(() => window.__hero.suits.skipSeq());
await page.waitForFunction(() => window.__hero.game.getState().hero === "ironman" && !window.__hero.seq.active, null, { timeout: 15000 });
await shot("s4_swap");
await shot("s5_ironman", 1800);
await page.keyboard.press("KeyT");
await shot("s6_selector_worn", 1500);
await page.getByRole("radio", { name: /Kamalan/ }).click();
await page.getByRole("button", { name: /Take the suit off/ }).click();
await page.waitForFunction(() => window.__hero.seq.active && window.__hero.seq.kind === "iron-off", null, { timeout: 10000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__hero.suits.skipSeq());
await page.waitForFunction(() => window.__hero.game.getState().hero === "human" && !window.__hero.seq.active, null, { timeout: 15000 });
await shot("s7_human", 1800);
console.log(await state());
await browser.close();
