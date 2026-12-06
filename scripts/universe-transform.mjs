// G6 transformations: a suited hero's change requested mid-air waits for a safe landing (no abrupt swap;
// Kamalan falling is the exception: G11's mid-air catch),
// then plays its cinematic where he landed; suit to suit chains suit-off into suit-on; Iron Man
// is guided down to land first; a perched hero stands and changes; picking the current suit
// cancels; reduced motion keeps the quick change.
// Usage: node scripts/universe-transform.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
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

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

await page.evaluate(() => {
  const H = window.__hero;
  window.__t = {
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    async until(ms, fn) {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 10));
      }
      return false;
    },
    place(x, y, z, vx, vy, vz, mode = "air") {
      H.rt.pos.set(x, y, z);
      H.rt.vel.set(vx, vy, vz);
      H.rt.mode = mode;
      H.rt.grounded = mode === "ground";
      H.rt.landing = 0;
      H.rt.cine.cool = 99; // keep stunt shots out of these checks
      H.pad.move.x = H.pad.move.y = 0;
      H.pad.jumpHeld = H.pad.down = H.pad.sprint = false;
    },
    /** Finishes the running cinematic quickly (once its start has been checked). */
    async finish() {
      await new Promise((r) => setTimeout(r, 400));
      H.suits.skipSeq();
      return this.until(15000, () => !H.seq.active);
    },
  };
});

// Find an open street spot.
const street = await page.evaluate(() => {
  const H = window.__hero;
  for (let z = 140; z > -140; z -= 4) if (H.city.supportBelow(-42, z, 200) < 0.5 && H.city.supportBelow(-42, z - 6, 200) < 0.5) return { x: -42, z };
  return null;
});

// 1a. Kamalan falling: the suit goes on in the air (G11), it doesn't wait for the ground.
const catchAir = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 30, s.z, 0, 0, 0);
  await T.wait(100);
  H.suits.chooseSuit("spiderman");
  await T.wait(150);
  const inAir = { mode: H.rt.mode, seq: H.seq.active, kind: H.seq.kind, y: H.rt.pos.y };
  await T.until(8000, () => !H.seq.active);
  return { inAir, hero: H.game.getState().hero, pending: H.game.getState().suitPending };
}, street);
check(catchAir.inAir.seq && catchAir.inAir.kind === "nano-catch" && catchAir.inAir.mode === "air" && catchAir.inAir.y > 20, `Kamalan mid-air: the nanotech goes on in the air (${catchAir.inAir.kind}, ${catchAir.inAir.y.toFixed(1)} m up)`);
check(catchAir.hero === "spiderman" && catchAir.pending === null, "Kamalan mid-air: ends as Spider-Man, nothing queued");

// 1b. A suited hero mid-air: the change is queued, no swap in the air, then the cinematic where he lands.
const air = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 30, s.z, 0, 0, 0);
  await T.wait(100);
  H.suits.chooseSuit("human");
  await T.wait(150);
  const inAir = { mode: H.rt.mode, hero: H.game.getState().hero, seq: H.seq.active, pending: H.game.getState().suitPending };
  let swappedInAir = false;
  await T.until(5000, () => {
    if (H.rt.mode !== "ground" && (H.game.getState().hero !== "spiderman" || H.seq.active)) swappedInAir = true;
    return H.seq.active;
  });
  const started = { kind: H.seq.kind, mode: H.rt.mode, pos: H.rt.pos.clone() };
  await T.wait(1500);
  const drift = H.rt.pos.distanceTo(started.pos);
  const done = await T.finish();
  return { inAir, swappedInAir, started, drift, done, hero: H.game.getState().hero, pending: H.game.getState().suitPending };
}, street);
check(air.inAir.mode === "air" && air.inAir.seq === false && air.inAir.hero === "spiderman" && air.inAir.pending === "human", "suited mid-air: the request is queued (no cinematic in the air)");
check(!air.swappedInAir, "suited mid-air: no suit swap before landing");
check(air.started.kind === "nano-off" && air.started.mode === "ground", `suited mid-air: the suit comes off once he's down (${air.started.kind})`);
check(Math.abs(air.started.pos.x - street.x) < 1 && Math.abs(air.started.pos.z - street.z) < 1 && air.drift < 0.05, `suited mid-air: it plays where he landed (drift ${air.drift.toFixed(3)} m)`);
check(air.done && air.hero === "human" && air.pending === null, "suited mid-air: he ends as Kamalan, nothing left queued");
await page.evaluate(async () => {
  window.__hero.game.getState().set({ hero: "spiderman" });
  await window.__t.wait(800);
});

// 2. Suit to suit: Spider-Man → Iron Man chains nano-off, then iron-on, in place.
const chain = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 0, s.z - 10, 0, 0, 0, "ground");
  await T.wait(300);
  const p0 = H.rt.pos.clone();
  H.suits.chooseSuit("ironman");
  await T.wait(100);
  const first = H.seq.kind;
  await T.finish();
  const mid = H.game.getState().hero;
  const second = await T.until(3000, () => H.seq.active && H.seq.kind === "iron-on");
  await T.finish();
  return { first, mid, second, hero: H.game.getState().hero, moved: H.rt.pos.distanceTo(p0) };
}, street);
check(chain.first === "nano-off", `suit to suit: the old suit comes off first (${chain.first})`);
check(chain.mid === "human" && chain.second, "suit to suit: then the new suit goes on (iron-on)");
check(chain.hero === "ironman" && chain.moved < 0.05, `suit to suit: ends as Iron Man where he stood (moved ${chain.moved.toFixed(3)} m)`);

// 3. Iron Man in flight → human: guided down, then the armour comes off on the ground.
const fly = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 50, s.z, 0, 0, 0, "fly");
  await T.wait(200);
  H.suits.chooseSuit("human");
  await T.wait(400);
  const descending = H.rt.vel.y < -3;
  const status = document.querySelector('[role="status"]')?.textContent ?? "";
  const started = await T.until(8000, () => H.seq.active);
  const kind = H.seq.kind;
  const mode = H.rt.mode;
  await T.finish();
  return { descending, status, started, kind, mode, hero: H.game.getState().hero };
}, street);
check(fly.descending, "Iron Man in flight: guided down to land first");
check(/Landing to change into Kamalan/.test(fly.status), `Iron Man in flight: the HUD says so ("${fly.status}")`);
check(fly.started && fly.kind === "iron-off" && fly.mode === "ground", "Iron Man in flight: the armour comes off once he's landed");
check(fly.hero === "human", "Iron Man in flight: ends as the human");

// 4. Cancel: choosing the current suit drops a queued change (Spider-Man in the air).
const cancel = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  H.game.getState().set({ hero: "spiderman" });
  await T.wait(800);
  T.place(s.x, 30, s.z, 0, 0, 0);
  await T.wait(100);
  H.suits.chooseSuit("ironman");
  await T.wait(100);
  const queued = H.game.getState().suitPending;
  H.suits.chooseSuit("spiderman");
  await T.until(4000, () => H.rt.mode === "ground");
  await T.wait(800);
  return { queued, pending: H.game.getState().suitPending, seq: H.seq.active, hero: H.game.getState().hero };
}, street);
check(cancel.queued === "ironman" && cancel.pending === null && !cancel.seq && cancel.hero === "spiderman", "cancel: picking the current suit drops the queued change");

// 5. Perched: he stands off the lip and changes at once.
const perch = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  H.game.getState().set({ hero: "spiderman" });
  await T.wait(800);
  const b = H.city.buildings.filter((b) => !b.landmark && b.top > 40 && b.maxX - b.minX > 8 && b.maxZ - b.minZ > 8 && H.city.supportBelow(b.maxX + 2, (b.minZ + b.maxZ) / 2, b.top) < b.top - 20).sort((a, b) => a.top - b.top)[0];
  T.place(b.maxX - 0.9, b.top, (b.minZ + b.maxZ) / 2, 0, 0, 0, "ground");
  await T.wait(400);
  H.pad.taps.interact++;
  await T.wait(300);
  const perched = H.rt.mode === "perch";
  H.suits.chooseSuit("human");
  await T.wait(200);
  const r = { perched, seq: H.seq.active, kind: H.seq.kind, onRoof: Math.abs(H.rt.pos.y - b.top) < 0.05 && H.rt.pos.x < b.maxX - 0.3 };
  await T.finish();
  return r;
});
check(perch.perched && perch.seq && perch.kind === "nano-off" && perch.onRoof, "perched: stands back onto the roof and the suit comes off there");

// 6. Reduced motion: the quick holographic change, right away, even mid-air.
const quick = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  H.game.getState().set({ hero: "human" });
  await T.wait(600);
  H.suits.reducedMotion.on = true;
  T.place(s.x, 30, s.z, 0, 0, 0);
  await T.wait(100);
  H.suits.chooseSuit("spiderman");
  await T.wait(50);
  const r = { swap: H.suits.suitSwap.active, seq: H.seq.active, pending: H.game.getState().suitPending };
  await T.until(3000, () => !H.suits.suitSwap.active);
  H.suits.reducedMotion.on = false;
  return { ...r, hero: H.game.getState().hero };
}, street);
check(quick.swap && !quick.seq && quick.pending === null && quick.hero === "spiderman", "reduced motion: the quick change plays at once (the user's setting)");

await page.screenshot({ path: `${out}/g6_end.png` });
await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
