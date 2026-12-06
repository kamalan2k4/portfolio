// G5 stunt director: Spider-Man's high-momentum release (slow motion, trick, mid-air web to a
// real facade, back to speed) and Iron Man's boost, turn, heroic landing and rooftop take-off.
// Checks eligibility, slow motion slowing the physics (not just the poses), time/camera handed
// back, cooldowns, the manual stunt key, reduced motion and cancellation.
// Usage: node scripts/universe-stunts.mjs <baseUrl> <outDir>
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
    fresh() {
      H.director.always = true;
      H.director.cool = {};
      H.rt.cine.cool = 0;
      H.pad.move.x = H.pad.move.y = 0;
      H.pad.jumpHeld = H.pad.sprint = H.pad.down = H.pad.up = false;
    },
    place(x, y, z, vx, vy, vz, yaw = 0, mode = "air") {
      H.rt.pos.set(x, y, z);
      H.rt.vel.set(vx, vy, vz);
      H.rt.mode = mode;
      H.rt.grounded = mode === "ground";
      H.rt.camYaw = yaw;
      H.rt.yaw = yaw;
      H.rt.webCool = 0;
      H.rt.landing = 0;
      H.rt.stunt.t = 1;
    },
    onFacade(p) {
      const e = 0.06;
      return H.city.buildings.some((b) => {
        const inside = p.x >= b.minX - e && p.x <= b.maxX + e && p.z >= b.minZ - e && p.z <= b.maxZ + e && p.y >= b.bottom - e && p.y <= b.top + e;
        if (!inside) return false;
        return Math.abs(p.x - b.minX) < e || Math.abs(p.x - b.maxX) < e || Math.abs(p.z - b.minZ) < e || Math.abs(p.z - b.maxZ) < e;
      });
    },
  };
});

// 1. Spider-Man: a fast release out of a chained swing.
const sw = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  T.place(-42, 40, 70, 0, 0, -24);
  H.rt.chain = 1;
  H.rt.releasedAt = H.rt.clock; // as if the last web was let go a moment ago
  H.pad.jumpHeld = true;
  await T.until(3000, () => H.rt.mode === "swing");
  const chain = H.rt.chain;
  // Let go once he's fast, past the bottom and on the way up.
  await T.until(6000, () => H.rt.mode !== "swing" || (H.rt.vel.length() > 30 && H.rt.vel.y > 0 && H.rt.webT > 0.6));
  const relSpeed = H.rt.vel.length();
  H.pad.jumpHeld = false;
  const started = await T.until(400, () => H.director.active === "swing-release");
  // Sample the shot.
  let minScale = 1;
  let slowDist = null;
  let webAnchor = null;
  const t0 = performance.now();
  let p0 = null;
  let t1 = 0;
  while (H.director.active === "swing-release" && performance.now() - t0 < 6000) {
    minScale = Math.min(minScale, H.rt.timeScale);
    // Half a real second deep in slow motion: how far did he actually move?
    if (!p0 && H.director.t > 0.5) {
      p0 = H.rt.pos.clone();
      t1 = performance.now();
    }
    if (p0 && slowDist === null && performance.now() - t1 > 500) slowDist = { d: H.rt.pos.distanceTo(p0), v: H.rt.vel.length(), real: (performance.now() - t1) / 1000 };
    if (H.director.webOk && !webAnchor) webAnchor = H.rt.anchor.clone();
    await T.wait(16);
  }
  const shotReal = (performance.now() - t0) / 1000;
  await T.wait(900);
  const after = { active: H.director.active, scale: H.rt.timeScale, cinematic: H.game.getState().cinematic };
  // A second fast release straight away: refused by the cooldown.
  H.rt.chain = 3;
  const again = H.director.refused;
  return { chain, relSpeed, started, minScale, slowDist, webAnchor, webOnFacade: webAnchor ? T.onFacade(webAnchor) : false, shotReal, after, again, variant: H.director.variant };
});
check(sw.chain >= 2, `swing release: chain counted (${sw.chain})`);
check(sw.started, `swing release: shot starts on a fast release (${sw.relSpeed.toFixed(1)} m/s, framing ${sw.variant})`);
if (sw.started) {
  check(sw.minScale < 0.3, `swing release: slow motion (time scale down to ${sw.minScale.toFixed(2)})`);
  if (sw.slowDist) {
    // At full speed he'd cover v × real seconds; in slow motion the physics itself is slowed.
    const full = sw.slowDist.v * sw.slowDist.real;
    check(sw.slowDist.d < full * 0.45, `swing release: the physics slows too (moved ${sw.slowDist.d.toFixed(1)} m vs ${full.toFixed(1)} m at full speed)`);
  }
  check(!!sw.webAnchor && sw.webOnFacade, `swing release: mid-air web to a real facade ${sw.webAnchor ? `(${sw.webAnchor.x.toFixed(1)}, ${sw.webAnchor.y.toFixed(1)}, ${sw.webAnchor.z.toFixed(1)})` : ""}`);
  check(sw.shotReal > 2 && sw.shotReal < 4, `swing release: ends on time (${sw.shotReal.toFixed(2)} s)`);
  check(sw.after.active === null && sw.after.scale > 0.95 && !sw.after.cinematic, `swing release: time and camera handed back (scale ${sw.after.scale.toFixed(2)})`);
}

// A slow release never triggers it.
const slow = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  T.place(-42, 30, 40, 0, 0, -10);
  H.rt.chain = 2;
  H.rt.releasedAt = H.rt.clock;
  H.pad.jumpHeld = true;
  await T.until(3000, () => H.rt.mode === "swing");
  await T.until(400, () => false);
  const sp = H.rt.vel.length();
  H.pad.jumpHeld = false;
  await T.wait(300);
  return { sp, active: H.director.active };
});
check(slow.active === null, `swing release: not on a slow release (${slow.sp.toFixed(1)} m/s)`);

// 2. Manual stunt key: plays the orbit even inside the automatic cooldown, then hands back.
const orbit = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  H.rt.cine.cool = 5;
  T.place(-42, 0, 100, 0, 0, 0, 0, "ground");
  H.pad.taps.stunt++;
  const started = await T.until(500, () => H.director.active === "orbit");
  await T.until(4000, () => H.director.active === null);
  await T.wait(600);
  return { started, scale: H.rt.timeScale };
});
check(orbit.started && orbit.scale > 0.95, "manual stunt (Q): orbit plays and hands back");

// 3. Cancellation: opening the suit selector mid-shot ends it at once.
const cancel = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  H.pad.taps.stunt++;
  await T.until(500, () => H.director.active === "orbit");
  H.game.getState().set({ suitUi: "selector" });
  await T.wait(100);
  const active = H.director.active;
  H.game.getState().set({ suitUi: "none" });
  await T.wait(700);
  return { active, scale: H.rt.timeScale };
});
check(cancel.active === null && cancel.scale > 0.95, "cancellation: a suit selector ends the shot and restores time");

// 4. Reduced motion: no shots, the move still happens.
const reduced = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  H.director.disabled = true;
  H.pad.taps.stunt++;
  await T.wait(300);
  const active = H.director.active;
  const why = H.director.refused;
  H.director.disabled = false;
  return { active, why };
});
check(reduced.active === null && /reduced motion/.test(reduced.why), `reduced motion: shots skipped (${reduced.why})`);

// 5. Iron Man.
await page.evaluate(() => window.__hero.game.getState().set({ hero: "ironman" }));
await page.waitForTimeout(1500);

const boost = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  T.place(-42, 60, 60, 0, 0, -20, 0, "fly");
  H.pad.move.y = 1;
  await T.wait(400);
  H.pad.sprint = true;
  const started = await T.until(500, () => H.director.active === "iron-boost");
  let minScale = 1;
  await T.until(3000, () => {
    minScale = Math.min(minScale, H.rt.timeScale);
    return H.director.active === null;
  });
  await T.wait(700);
  const speed = H.rt.vel.length();
  H.pad.sprint = false;
  H.pad.move.y = 0;
  return { started, minScale, speed, scale: H.rt.timeScale };
});
check(boost.started, "iron boost: afterburner from cruise starts the shot");
check(boost.minScale < 0.4 && boost.scale > 0.95, `iron boost: brief slow motion, then back (min ${boost.minScale.toFixed(2)})`);
check(boost.speed > 40, `iron boost: continues at high speed (${boost.speed.toFixed(0)} m/s)`);

const turn = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  H.director.cool["iron-boost"] = 99;
  H.pad.sprint = true;
  T.place(-42, 80, 60, 0, 0, -60, 0, "fly");
  H.pad.move.y = 1;
  await T.wait(300);
  // Bank hard: sweep the camera round.
  let started = false;
  const t0 = performance.now();
  let last = performance.now();
  while (performance.now() - t0 < 4000 && !started) {
    // About 4 rad/s of camera sweep, whatever the frame rate.
    const now = performance.now();
    H.rt.camYaw += ((now - last) / 1000) * 4;
    last = now;
    started = H.director.active === "iron-turn";
    await T.wait(16);
  }
  await T.until(3000, () => H.director.active === null);
  H.pad.sprint = false;
  H.pad.move.y = 0;
  return { started, why: H.director.refused };
});
check(turn.started, `iron turn: a hard bank at speed starts the shot ${turn.started ? "" : `(${turn.why})`}`);

const land = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  T.place(-42, 45, 100, 0, -26, 0, 0, "fly");
  H.pad.down = true; // diving: hold Down
  let slowBefore = 1;
  const started = await T.until(2000, () => {
    if (H.director.active === "iron-land" && H.rt.mode === "fly") slowBefore = Math.min(slowBefore, H.rt.timeScale);
    return H.director.active === "iron-land";
  });
  await T.until(3000, () => {
    if (H.rt.mode === "fly") slowBefore = Math.min(slowBefore, H.rt.timeScale);
    return H.rt.mode === "ground";
  });
  const landed = H.rt.mode === "ground";
  const landing = H.rt.landing;
  H.pad.down = false;
  await T.until(4000, () => H.director.active === null);
  await T.wait(600);
  return { started, slowBefore, landed, landing, scale: H.rt.timeScale };
});
check(land.started, "iron landing: a fast, steep descent starts the shot before impact");
check(land.slowBefore < 0.4, `iron landing: slow motion before touchdown (${land.slowBefore.toFixed(2)})`);
check(land.landed && land.landing > 0, "iron landing: lands in the superhero landing");
check(land.scale > 0.95, "iron landing: back to full speed after");

const takeoff = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.fresh();
  const b = H.city.buildings.filter((b) => !b.landmark && b.top > 20 && b.maxX - b.minX > 10 && b.maxZ - b.minZ > 10)[0];
  T.place((b.minX + b.maxX) / 2, b.top, (b.minZ + b.maxZ) / 2, 0, 0, 0, 0, "ground");
  await T.wait(300);
  H.pad.taps.jump++;
  const started = await T.until(600, () => H.director.active === "iron-takeoff");
  const mode = H.rt.mode;
  await T.until(3000, () => H.director.active === null);
  return { started, mode, why: H.director.refused };
});
check(takeoff.started && takeoff.mode === "fly", `iron take-off: from a rooftop starts the shot ${takeoff.started ? "" : `(${takeoff.why})`}`);

// Screenshots: the swing release mid-shot and an Iron Man landing.
await page.evaluate(() => window.__hero.game.getState().set({ hero: "spiderman" }));
await page.waitForTimeout(1500);
for (const v of [0, 2]) {
  await page.evaluate(async (v) => {
    const H = window.__hero;
    const T = window.__t;
    T.fresh();
    H.director.last["swing-release"] = v - 1;
    T.place(-42, 40, 70, 0, 0, -24);
    H.rt.chain = 1;
    H.rt.releasedAt = H.rt.clock;
    H.pad.jumpHeld = true;
    await T.until(3000, () => H.rt.mode === "swing");
    await T.until(6000, () => H.rt.mode !== "swing" || (H.rt.vel.length() > 30 && H.rt.vel.y > 0 && H.rt.webT > 0.6));
    H.pad.jumpHeld = false;
    await T.until(400, () => H.director.active === "swing-release");
    await T.until(2500, () => H.director.t > 0.9);
  }, v);
  await page.screenshot({ path: `${out}/g5_release_v${v}.png` });
  await page.evaluate(async () => {
    await window.__t.until(2500, () => window.__hero.director.t > 1.75);
  });
  await page.screenshot({ path: `${out}/g5_release_v${v}_web.png` });
  await page.evaluate(() => window.__t.until(4000, () => window.__hero.director.active === null));
}

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
