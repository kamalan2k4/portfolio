// Music player (mass & swag playlist): the three language lists, picking a track plays it full
// length through YouTube's embed, +10 / -10, next / previous, the seek bar, moving on when a
// track ends, and closing the panel pausing it. Uses the real YouTube embed (needs network).
// Usage: node scripts/universe-music.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base, out = "scratch-music"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(800);

const panel = page.locator("#music-panel");
await page.getByRole("button", { name: /^Music$|Music/ }).first().click();
await panel.waitFor({ state: "visible" });
const tracks = async () => (await panel.locator("ol li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
for (const lang of ["Tamil", "Telugu", "Kannada"]) {
  await panel.getByRole("tab", { name: lang }).click();
  const t = await tracks();
  check(t.length === 5, `${lang}: 5 tracks (${t.map((x) => x.replace(/^\S+ /, "")).join(" / ")})`);
}

// Pick Vaathi Coming (Tamil #1).
await panel.getByRole("tab", { name: "Tamil" }).click();
await panel.locator("ol li button").first().click();
const frame = page.locator("#music-panel iframe");
await frame.waitFor({ timeout: 20000 });
check(/youtube-nocookie\.com\/embed\/fRD_3vJagxk/.test((await frame.getAttribute("src")) ?? ""), "the official upload loads in the privacy-enhanced embed");
const box = await frame.boundingBox();
check(box && box.width >= 200 && box.height >= 200, `player is visible and at least 200x200 (${box && Math.round(box.width)}x${box && Math.round(box.height)})`);

const state = () =>
  panel.evaluate((el) => {
    const t = el.querySelectorAll(".tabular-nums span");
    return { pos: t[0]?.textContent, dur: t[1]?.textContent, playing: !!el.querySelector('button[aria-label="Pause"]'), title: el.querySelector("p.truncate")?.textContent };
  });
const secs = (s) => {
  const [m, x] = (s ?? "0:0").split(":").map(Number);
  return m * 60 + x;
};
let s = {};
for (let i = 0; i < 40; i++) {
  s = await state();
  if (s.playing && secs(s.pos) >= 2) break;
  await page.waitForTimeout(500);
}
check(s.playing && secs(s.pos) >= 2 && secs(s.dur) > 120, `plays full length (at ${s.pos} of ${s.dur})`);
await page.screenshot({ path: `${out}/music_playing.png` });

const before = secs((await state()).pos);
await panel.getByRole("button", { name: "Forward 10 seconds" }).click();
await page.waitForTimeout(1200);
const after = secs((await state()).pos);
check(after >= before + 9, `+10 jumps ahead (${before}s → ${after}s)`);
await panel.getByRole("button", { name: "Back 10 seconds" }).click();
await page.waitForTimeout(1200);
const back = secs((await state()).pos);
check(back <= after - 8, `-10 goes back (${after}s → ${back}s)`);

// Seek bar: drag to about half way.
const bar = panel.getByRole("slider", { name: "Seek" });
const bb = await bar.boundingBox();
await page.mouse.click(bb.x + bb.width * 0.5, bb.y + bb.height / 2);
await page.waitForTimeout(1500);
const mid = await state();
check(Math.abs(secs(mid.pos) - secs(mid.dur) / 2) < 15, `seek bar jumps to the middle (${mid.pos} of ${mid.dur})`);

await panel.getByRole("button", { name: "Next track" }).click();
await page.waitForTimeout(3500);
const nx = await state();
check(/Hukum/.test(nx.title ?? "") && nx.playing, `next plays the next track (${nx.title})`);
await panel.getByRole("button", { name: "Previous track" }).click();
await page.waitForTimeout(2500);
check(/Vaathi/.test((await state()).title ?? ""), "previous goes back");

// Near the end it moves on by itself.
await page.mouse.click(bb.x + bb.width - 2, bb.y + bb.height / 2);
let moved = false;
for (let i = 0; i < 30 && !moved; i++) {
  await page.waitForTimeout(1000);
  moved = /Hukum/.test((await state()).title ?? "");
}
check(moved, "moves on to the next track when one ends");

// Arrow keys on the controls don't drive the hero.
const p0 = await page.evaluate(() => window.__hero.rt.pos.x);
await bar.focus();
await page.keyboard.press("ArrowRight");
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(400);
check(Math.abs((await page.evaluate(() => window.__hero.rt.pos.x)) - p0) < 0.05, "keys in the player stay out of the game");

// Closing pauses (YouTube needs the player on screen to play).
await panel.getByRole("button", { name: /Close/ }).click();
await page.waitForTimeout(1200);
const playingHidden = await page.evaluate(() => {
  const f = document.querySelector("#music-panel iframe");
  return f && f.offsetParent !== null;
});
check(!playingHidden, "closing hides the player");
await page.getByRole("button", { name: /Music/ }).first().click();
await page.waitForTimeout(800);
check(!(await state()).playing, "and it was paused, not playing hidden");

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
