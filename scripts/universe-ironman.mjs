// Iron Man suit-up and suit-off: screenshots at each beat of the cinematic.
// Usage: node scripts/universe-ironman.mjs <baseUrl> <outDir> [times...]
import { chromium } from "@playwright/test";
const [base, out, ...rest] = process.argv.slice(2);
const times = rest.length ? rest.map(Number) : [1.2, 3.0, 4.6, 5.8, 6.8, 8.2, 9.6, 10.6, 12.0, 13.4, 14.6, 15.6, 17.0];
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name, await page.evaluate(() => { const s = window.__hero.seq; const g = window.__hero.game.getState(); return `t=${s.t.toFixed(2)} ${s.kind} active=${s.active} hero=${g.hero} beat=${g.seqBeat} locked=${g.seqLocked} iron=${s.ironReady}`; }));
};
const waitT = (t) => page.waitForFunction((t) => !window.__hero.seq.active || window.__hero.seq.t >= t, t, { timeout: 60000 });
await page.goto(base + "/#explore", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero?.game.getState().phase === "landing", null, { timeout: 180000 });
await page.keyboard.press("Escape");
await page.waitForFunction(() => window.__hero.game.getState().suitUi === "choice", null, { timeout: 20000 });
await page.keyboard.press("Digit2");
await page.waitForTimeout(2500);
await page.getByRole("button", { name: /Suit up as Iron Man/ }).click();
await page.waitForFunction(() => window.__hero.seq.active, null, { timeout: 5000 });
for (const t of times) {
  await waitT(t);
  await shot(`i_${String(t).replace(".", "_")}`);
}
await page.waitForFunction(() => !window.__hero.seq.active, null, { timeout: 30000 });
await page.waitForTimeout(800);
await shot("i_play");
// And off again.
await page.keyboard.press("KeyT");
await page.waitForTimeout(800);
await page.getByRole("radio", { name: /Kamalan/ }).click();
await page.getByRole("button", { name: /Take the suit off/ }).click();
await page.waitForFunction(() => window.__hero.seq.active, null, { timeout: 5000 });
for (const t of [0.5, 1.4, 2.2, 3.2, 4.4]) {
  await waitT(t);
  await shot(`o_${String(t).replace(".", "_")}`);
}
await page.waitForFunction(() => !window.__hero.seq.active, null, { timeout: 30000 });
await shot("o_play");
await browser.close();
