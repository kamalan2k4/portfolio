// G11 falling rescue: Kamalan off a tall roof → time slows and the suit-up prompt shows; Iron Man
// catches him mid-air and flies off; the nanotech forms mid-fall and he webs away; landing
// unsuited is game over and the game exits. A small drop doesn't trigger any of it.
// Usage: node scripts/universe-rescue.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(1500);

/** Puts Kamalan just off the east edge of a tall roof, stepping off it. Returns the roof. */
const stepOff = (minTop = 30) =>
  page.evaluate(async (minTop) => {
    const H = window.__hero;
    H.game.getState().set({ hero: "human", fall: "none" });
    await new Promise((r) => setTimeout(r, 700));
    const b = H.city.buildings.find((b) => !b.hidden && !b.landmark && b.top > minTop && b.top < 90 && H.city.supportBelow(b.maxX + 2.5, (b.minZ + b.maxZ) / 2, b.top) < 1 && H.city.supportBelow(b.maxX + 8, (b.minZ + b.maxZ) / 2, b.top) < 1);
    const z = (b.minZ + b.maxZ) / 2;
    H.rt.pos.set(b.maxX + 0.6, b.top, z);
    H.rt.vel.set(3, 0, 0);
    H.rt.yaw = -Math.PI / 2; // facing east
    H.rt.camYaw = -Math.PI / 2;
    H.rt.mode = "air";
    H.rt.grounded = false;
    H.rt.jumps = 0;
    return { top: b.top, x: b.maxX, z };
  }, minTop);

const waitFor = (fn, ms = 8000, arg) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

// 1. Iron Man catch.
let roof = await stepOff();
check(Boolean(roof), `a tall roof over a street (top ${roof.top.toFixed(1)})`);
check(await waitFor(() => window.__hero.game.getState().fall === "danger", 4000), "falling: danger state");
await page.waitForTimeout(500);
let s = await page.evaluate(() => ({ ts: window.__hero.rt.timeScale, y: window.__hero.rt.pos.y, prompt: Boolean(document.querySelector('[aria-label="Falling: suit up"]')) }));
check(s.ts < 0.3, `time slows (scale ${s.ts.toFixed(2)})`);
check(s.prompt, "SUIT UP prompt shows");
check(s.y > 3, `still in the air at the prompt (${s.y.toFixed(1)} m)`);
await page.screenshot({ path: `${out}/r1_prompt.png` });
await page.keyboard.press("Digit1");
check(await waitFor(() => window.__hero.seq.active && window.__hero.seq.kind === "iron-catch", 2000), "1: the Mark 85 catch starts in the air");
let minH = Infinity;
for (const at of [400, 1200, 2000, 2800, 3500]) {
  await page.waitForTimeout(at === 400 ? 400 : 800);
  const h = await page.evaluate(() => window.__hero.rt.pos.y - window.__hero.city.supportBelow(window.__hero.rt.pos.x, window.__hero.rt.pos.z, window.__hero.rt.pos.y));
  minH = Math.min(minH, h);
  await page.screenshot({ path: `${out}/r2_iron_${at}.png` });
}
check(await waitFor(() => !window.__hero.seq.active, 6000), "catch finishes");
s = await page.evaluate(() => ({ hero: window.__hero.game.getState().hero, mode: window.__hero.rt.mode, fall: window.__hero.game.getState().fall, locked: window.__hero.seq.locked }));
check(minH > 0.5, `never touched the ground during the catch (lowest ${minH.toFixed(2)} m)`);
check(s.hero === "ironman" && s.mode === "fly" && s.locked === 6, `flies out as Iron Man (${s.hero}, ${s.mode}, ${s.locked} groups locked)`);
await page.waitForTimeout(1500);
check(await page.evaluate(() => window.__hero.rt.timeScale > 0.9), "time back to full speed");

// 2. Spider-Man catch.
roof = await stepOff();
check(await waitFor(() => window.__hero.game.getState().fall === "danger", 4000), "second fall: danger state");
await page.waitForTimeout(300);
await page.keyboard.press("Digit2");
check(await waitFor(() => window.__hero.seq.active && window.__hero.seq.kind === "nano-catch", 2000), "2: the nanotech catch starts in the air");
for (const at of [300, 900, 1500, 2100]) {
  await page.waitForTimeout(at === 300 ? 300 : 600);
  await page.screenshot({ path: `${out}/r3_nano_${at}.png` });
}
check(await waitFor(() => !window.__hero.seq.active, 6000), "nanotech catch finishes");
await page.waitForTimeout(250);
s = await page.evaluate(() => ({ hero: window.__hero.game.getState().hero, mode: window.__hero.rt.mode, fall: window.__hero.game.getState().fall }));
await page.screenshot({ path: `${out}/r4_web.png` });
check(s.hero === "spiderman" && (s.mode === "swing" || s.mode === "air" || s.mode === "ground"), `Spider-Man after the catch (${s.hero}, ${s.mode})`);
check(s.mode === "swing", `webs away (mode ${s.mode})`);
await page.waitForTimeout(2500);
check(await page.evaluate(() => window.__hero.game.getState().fall === "none"), "no game over for Spider-Man");

// 3. A small drop: no prompt.
await page.evaluate(async () => {
  const H = window.__hero;
  H.game.getState().set({ hero: "human" });
  await new Promise((r) => setTimeout(r, 700));
  H.rt.pos.set(-42, 6, 140);
  H.rt.vel.set(0, 0, 0);
  H.rt.mode = "air";
  H.rt.grounded = false;
});
await page.waitForTimeout(1500);
s = await page.evaluate(() => ({ fall: window.__hero.game.getState().fall, mode: window.__hero.rt.mode, pos: window.__hero.rt.pos.toArray().map((v) => +v.toFixed(2)), vel: window.__hero.rt.vel.toArray().map((v) => +v.toFixed(2)), hero: window.__hero.game.getState().hero, seq: window.__hero.seq.active, ts: window.__hero.rt.timeScale }));
check(s.fall === "none" && s.mode === "ground", `a 6 m drop is survivable, no prompt (${s.fall}, ${s.mode})`);

// 4. No suit: game over, then the game exits.
roof = await stepOff();
check(await waitFor(() => window.__hero.game.getState().fall === "danger", 4000), "third fall: danger state");
check(await waitFor(() => window.__hero.game.getState().fall === "down", 30000), "ignored the prompt: down on landing");
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/r5_down.png` });
s = await page.evaluate(() => ({ alert: document.querySelector('[role="alert"]')?.textContent ?? "" }));
check(/NO SUIT/.test(s.alert), "game-over message");
const exited = await waitFor(() => !document.querySelector('[aria-label="Game controls"]') && !document.querySelector('[role="alert"]'), 8000);
await page.screenshot({ path: `${out}/r6_exited.png` });
check(exited, "the game exits");

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
