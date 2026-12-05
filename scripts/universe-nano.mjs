// Spider-Man nanotech suit-up and suit-off: screenshots through the cinematic.
// Usage: node scripts/universe-nano.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text().slice(0, 300)));
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name, await page.evaluate(() => { const s = window.__hero.seq; const g = window.__hero.game.getState(); return `t=${s.t.toFixed(2)} ${s.kind} active=${s.active} hero=${g.hero} beat=${g.seqBeat} nano=${s.nanoReady}`; }));
};
const waitT = (t) => page.waitForFunction((t) => !window.__hero.seq.active || window.__hero.seq.t >= t, t, { timeout: 60000 });
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await page.keyboard.press("Digit2");
await page.waitForTimeout(800);
await page.keyboard.press("ArrowDown");
await page.waitForTimeout(2500);
await page.getByRole("button", { name: /Suit up as Spider-Man/ }).click();
await page.waitForFunction(() => window.__hero.seq.active, null, { timeout: 5000 });
for (const t of [0.8, 1.6, 2.2, 2.8, 3.4, 4.3, 5.2]) {
  await waitT(t);
  await shot(`n_${String(t).replace(".", "_")}`);
}
await page.waitForFunction(() => !window.__hero.seq.active, null, { timeout: 30000 });
await page.waitForTimeout(800);
await shot("n_play");
await page.keyboard.press("KeyT");
await page.waitForTimeout(800);
await page.getByRole("radio", { name: /Kamalan/ }).click();
await page.getByRole("button", { name: /Take the suit off/ }).click();
await page.waitForFunction(() => window.__hero.seq.active, null, { timeout: 5000 });
for (const t of [0.6, 1.2, 1.9, 2.8]) {
  await waitT(t);
  await shot(`m_${String(t).replace(".", "_")}`);
}
await page.waitForFunction(() => !window.__hero.seq.active, null, { timeout: 30000 });
await shot("m_play");
await browser.close();
