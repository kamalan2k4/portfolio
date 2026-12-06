// G3 Spider-Man: webs only attach to real building facades, ahead; open sky gives no web and he
// falls; swings conserve momentum (no free lift); release keeps velocity; chained swings stay
// bounded; the same swing plays out alike under a 4x CPU slowdown.
// Usage: node scripts/universe-swing.mjs <baseUrl> <outDir>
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
await page.waitForTimeout(400);
await page.evaluate(() => window.__hero.game.getState().set({ hero: "spiderman" }));
await page.waitForTimeout(1500);

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

// Helpers run in the page.
await page.evaluate(() => {
  const H = window.__hero;
  window.__t = {
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    place(x, y, z, vx, vz, camYaw) {
      H.rt.pos.set(x, y, z);
      H.rt.vel.set(vx, 0, vz);
      H.rt.mode = "air";
      H.rt.grounded = false;
      H.rt.camYaw = camYaw;
      H.rt.yaw = camYaw;
      H.rt.webCool = 0;
      H.rt.cine.cool = 99; // keep auto slow-motion out of the measurements
    },
    onFacade(p) {
      const e = 0.06;
      return H.city.buildings.some((b) => {
        const inside = p.x >= b.minX - e && p.x <= b.maxX + e && p.z >= b.minZ - e && p.z <= b.maxZ + e && p.y >= b.bottom - e && p.y <= b.top + e;
        if (!inside) return false;
        const side = Math.abs(p.x - b.minX) < e || Math.abs(p.x - b.maxX) < e || Math.abs(p.z - b.minZ) < e || Math.abs(p.z - b.maxZ) < e;
        const under = Math.abs(p.y - b.bottom) < e && b.bottom > 0;
        return side || under;
      });
    },
  };
});

// 1. Open sky: facing the water from the shore, 60 m up. No anchor, he falls.
const sky = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.place(0, 60, -300, 0, -8, 0);
  H.pad.jumpHeld = true;
  let swung = false;
  let flagged = false;
  const y0 = H.rt.pos.y;
  for (let i = 0; i < 12; i++) {
    await T.wait(100);
    if (H.rt.mode === "swing") swung = true;
    if (H.rt.webFail > 0) flagged = true;
  }
  H.pad.jumpHeld = false;
  return { swung, flagged, drop: y0 - H.rt.pos.y };
});
check(!sky.swung, "open sky: no web is fabricated");
check(sky.flagged, "open sky: 'no anchor' is signalled");
check(sky.drop > 5, `open sky: gravity takes over (fell ${sky.drop.toFixed(1)} m)`);

// 2. Street canyon (an avenue through midtown), moving north at 16 m/s, 30 m up.
const swing = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.place(-42, 30, 40, 0, -16, 0);
  await T.wait(150);
  H.pad.jumpHeld = true;
  let anchor = null;
  for (let i = 0; i < 20 && !anchor; i++) {
    await T.wait(50);
    if (H.rt.mode === "swing") anchor = H.rt.anchor.clone();
  }
  if (!anchor) return { anchor: null };
  const p0 = H.rt.pos.clone();
  const ahead = (anchor.z - p0.z) * -1 > 0; // north is -Z
  // Swing until he's past the bottom and rising, then let go.
  let vBefore = null;
  const c0 = H.rt.clock;
  while (H.rt.clock - c0 < 4) {
    await T.wait(25);
    if (H.rt.mode !== "swing") break;
    if (H.rt.vel.y > 3) {
      vBefore = H.rt.vel.clone();
      H.pad.jumpHeld = false;
      break;
    }
  }
  // Energy at the release (recorded in-game) vs in flight a moment later: the release itself
  // must add nothing, whatever the frame timing (v²/2 + g·y, g = 30).
  while (vBefore && H.rt.mode === "swing") await T.wait(5);
  await T.wait(60);
  const eRelease = H.rt.releaseE;
  const eAfter = H.rt.vel.lengthSq() / 2 + 30 * H.rt.pos.y;
  // Track the flight after release.
  let maxY = H.rt.pos.y;
  for (let i = 0; i < 30; i++) {
    await T.wait(50);
    maxY = Math.max(maxY, H.rt.pos.y);
    if (H.rt.mode !== "air") break;
  }
  return { anchor, facade: T.onFacade(anchor), ahead, eRelease, eAfter, maxY, released: !!vBefore, endMode: H.rt.mode, endPos: H.rt.pos.toArray().map((n) => +n.toFixed(1)) };
});
check(!!swing.anchor, "canyon: a web attaches");
if (swing.anchor) {
  check(swing.facade, `canyon: anchor is on a building facade (${swing.anchor.x.toFixed(1)}, ${swing.anchor.y.toFixed(1)}, ${swing.anchor.z.toFixed(1)})`);
  check(swing.ahead, "canyon: anchor is ahead, not behind");
  check(swing.released, `canyon: swung through the bottom and rose${swing.released ? "" : ` (ended ${swing.endMode} at ${swing.endPos})`}`);
  if (swing.released) {
    // Kept: within 3 % (air drag); added: nothing.
    const de = (swing.eAfter - swing.eRelease) / swing.eRelease;
    check(de < 0.01 && de > -0.03, `canyon: release keeps momentum, adds none (energy ${(de * 100).toFixed(1)} %)`);
    check(swing.maxY < swing.anchor.y + 2, `canyon: no free lift: peak ${swing.maxY.toFixed(1)} m vs anchor ${swing.anchor.y.toFixed(1)} m`);
  }
}

// 3. Chained swings for 10 s (hold 0.9 s, release 0.35 s), steering north: altitude stays bounded.
const chain = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.place(-42, 40, 120, 0, -18, 0);
  H.pad.move.y = 1;
  let maxY = 0;
  let maxV = 0;
  let maxH = 0;
  let swings = 0;
  let lastAnchor = null;
  let nan = false;
  const t0 = performance.now();
  while (performance.now() - t0 < 10000) {
    H.pad.jumpHeld = true;
    for (let i = 0; i < 18; i++) {
      await T.wait(50);
      // Count each new attach (a swing may end on its own before the hold does).
      const a = H.rt.mode === "swing" ? H.rt.anchor.x * 1e3 + H.rt.anchor.z : null;
      if (a !== null && a !== lastAnchor) swings++;
      lastAnchor = a ?? lastAnchor;
      maxY = Math.max(maxY, H.rt.pos.y);
      // The cap is on the swing itself; a fall after a fast exit may add gravity on top.
      if (H.rt.mode === "swing") maxV = Math.max(maxV, H.rt.vel.length());
      maxH = Math.max(maxH, Math.hypot(H.rt.vel.x, H.rt.vel.z));
      // Ran head-on into a wall: kick off it, as a player would.
      if (H.rt.mode === "wall") H.pad.taps.jump++;
      if (!Number.isFinite(H.rt.pos.x + H.rt.pos.y + H.rt.vel.x)) nan = true;
    }
    H.pad.jumpHeld = false;
    for (let i = 0; i < 7; i++) {
      await T.wait(50);
      maxY = Math.max(maxY, H.rt.pos.y);
    }
    if (H.rt.mode === "ground") {
      // Landed on the street: jump again and keep going.
      H.pad.jumpHeld = false;
      H.rt.vel.y = 15;
      H.rt.mode = "air";
    }
  }
  H.pad.move.y = 0;
  H.pad.jumpHeld = false;
  return { maxY, maxV, maxH, swings, nan, travelled: 120 - H.rt.pos.z };
});
console.log(`chain: ${chain.swings} swings, peak ${chain.maxY.toFixed(1)} m, top swing speed ${chain.maxV.toFixed(1)} m/s, top horizontal ${chain.maxH.toFixed(1)} m/s, travelled ${chain.travelled.toFixed(0)} m north`);
check(!chain.nan, "chain: no NaN or blow-ups");
check(chain.swings >= 3, "chain: swings chain together");
check(chain.maxY < 140, "chain: altitude stays bounded (no climbing into the sky)");
check(chain.maxV <= 56 && chain.maxH <= 56, "chain: speed stays under the cap");
await page.screenshot({ path: `${out}/sw_chain.png` });

// 4. Frame-rate independence: the same canyon swing at normal speed and under 4x CPU throttle.
async function arc() {
  return page.evaluate(async () => {
    const H = window.__hero;
    const T = window.__t;
    T.place(-42, 30, 40, 0, -16, 0);
    H.pad.jumpHeld = true;
    // Sample by physics time since the attach (rt.webT, per fixed step): interpolate between
    // the frames either side of exactly 1.2 s and compare absolute positions.
    while (H.rt.mode !== "swing") await T.wait(10);
    const a = H.rt.anchor.clone();
    let prevT = H.rt.webT;
    let prev = H.rt.pos.clone();
    while (H.rt.webT < 1.2 && H.rt.mode === "swing") {
      prevT = H.rt.webT;
      prev = H.rt.pos.clone();
      await T.wait(5);
    }
    const dt = H.rt.webT;
    const k = dt > prevT ? (1.2 - prevT) / (dt - prevT) : 1;
    const p = prev.lerp(H.rt.pos, Math.min(1, k));
    H.pad.jumpHeld = false;
    return { a, p, dt };
  });
}
const fast = await arc();
await page.waitForTimeout(1500);
const cdp = await ctx.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const slow = await arc();
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
const same = Math.hypot(fast.a.x - slow.a.x, fast.a.y - slow.a.y, fast.a.z - slow.a.z);
const dp = Math.hypot(fast.p.x - slow.p.x, fast.p.y - slow.p.y, fast.p.z - slow.p.z);
console.log(`frame-rate: same anchor (Δ ${same.toFixed(2)} m); position after ~1.2 s of swing differs by ${dp.toFixed(2)} m (clock windows ${fast.dt.toFixed(3)} / ${slow.dt.toFixed(3)} s)`);
check(same < 0.5 && dp < 2, "frame-rate independent swing");

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
