// G4 signature behaviours (Spider-Man): three-point landing that holds for a beat, a forward
// roll that keeps momentum, a wall run along a facade (and the kick off it), and the rooftop
// perch (prompt, snap to the lip facing out, dive off into a swing, stand back up).
// Usage: node scripts/universe-signature.mjs <baseUrl> <outDir>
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
    /** Waits for `s` seconds of game time (the frame clock), or until `until()` is true. */
    async game(s, until) {
      const c0 = H.rt.clock;
      while (H.rt.clock - c0 < s) {
        if (until?.()) return true;
        await new Promise((r) => setTimeout(r, 10));
      }
      return false;
    },
    place(x, y, z, vx, vy, vz, yaw = 0) {
      H.rt.pos.set(x, y, z);
      H.rt.vel.set(vx, vy, vz);
      H.rt.mode = "air";
      H.rt.grounded = false;
      H.rt.camYaw = yaw;
      H.rt.yaw = yaw;
      H.rt.webCool = 0;
      H.rt.landing = 0;
      H.rt.stunt.t = 1;
      H.rt.cine.cool = 99;
      H.pad.move.x = H.pad.move.y = 0;
      H.pad.jumpHeld = false;
    },
  };
});

// A street spot to land on: open ground, nothing overhead.
const street = await page.evaluate(() => {
  const H = window.__hero;
  for (let z = 140; z > -140; z -= 4) {
    const x = -42;
    if (H.city.supportBelow(x, z, 200) < 0.5 && H.city.supportBelow(x, z - 6, 200) < 0.5) return { x, z };
  }
  return null;
});
check(!!street, `a street spot to land on (${street?.x}, ${street?.z})`);

// 1. Three-point landing: a hard drop with no forward speed plants and holds.
const three = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 26, s.z, 0, -20, 0);
  await T.game(4, () => H.rt.mode === "ground");
  const landing = H.rt.landing;
  const p0 = H.rt.pos.clone();
  H.pad.move.y = 1; // try to run off straight away
  await T.game(0.3);
  const heldMove = H.rt.pos.distanceTo(p0);
  await T.game(1.4);
  const laterMove = H.rt.pos.distanceTo(p0);
  H.pad.move.y = 0;
  return { landing, heldMove, laterMove, mode: H.rt.mode };
}, street);
check(three.landing > 1, `three-point landing: planted (landing ${three.landing.toFixed(2)})`);
check(three.heldMove < 0.3, `three-point landing: holds before moving off (moved ${three.heldMove.toFixed(2)} m in 0.3 s)`);
check(three.laterMove > 2, `three-point landing: then runs (moved ${three.laterMove.toFixed(1)} m)`);

// Pose snapshot of the hold.
await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 26, s.z, 0, -20, 0);
  H.rt.camYaw = Math.PI * 0.75;
  await T.game(4, () => H.rt.mode === "ground");
  await T.game(0.25);
}, street);
await page.screenshot({ path: `${out}/g4_land3.png` });

// 2. Landing roll: hard and fast keeps most of the speed and rolls out forward.
const roll = await page.evaluate(async (s) => {
  const H = window.__hero;
  const T = window.__t;
  T.place(s.x, 14, s.z + 30, 0, -12, -15);
  H.pad.move.y = 1;
  await T.game(4, () => H.rt.mode === "ground");
  const kind = H.rt.stunt.kind;
  const rolling = H.rt.stunt.t < 1;
  const hs = Math.hypot(H.rt.vel.x, H.rt.vel.z);
  const landing = H.rt.landing;
  H.pad.move.y = 0;
  return { kind, rolling, hs, landing };
}, street);
check(roll.rolling && roll.kind === 0, `landing roll: rolls out forward (kind ${roll.kind}, rolling ${roll.rolling})`);
check(roll.hs > 8 && roll.landing === 0, `landing roll: keeps momentum (${roll.hs.toFixed(1)} m/s, no planted hold)`);

// 3. Wall run along a long, tall facade.
const wall = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const B = H.city.buildings;
  // An east facade at least 30 m long and 30 m tall with open street beside it.
  const b = B.find((b) => !b.landmark && b.bottom === 0 && b.top > 30 && b.maxZ - b.minZ > 30 && H.city.supportBelow(b.maxX + 3, (b.minZ + b.maxZ) / 2, 200) < 0.5 && H.city.supportBelow(b.maxX + 3, b.maxZ - 2, 200) < 0.5);
  if (!b) return null;
  // Gliding north beside it, drifting into it at a shallow angle.
  T.place(b.maxX + 1.2, Math.min(18, b.top - 8), b.maxZ - 3, -4, 1, -20, 0);
  let ran = false;
  let z0 = 0;
  let maxRun = 0;
  const c0 = H.rt.clock;
  while (H.rt.clock - c0 < 4) {
    if (H.rt.mode === "wallrun") {
      if (!ran) z0 = H.rt.pos.z;
      ran = true;
      maxRun = Math.max(maxRun, z0 - H.rt.pos.z);
    } else if (ran) break;
    await T.wait(10);
  }
  const ended = H.rt.mode;
  // The kick: run again and jump mid-run.
  T.place(b.maxX + 1.2, Math.min(18, b.top - 8), b.maxZ - 3, -4, 1, -20, 0);
  await T.game(2, () => H.rt.mode === "wallrun");
  await T.game(0.25);
  const wasRunning = H.rt.mode === "wallrun";
  H.pad.taps.jump++;
  await T.game(0.15);
  return { face: b.maxX, ran, maxRun, ended, wasRunning, kickMode: H.rt.mode, kickVx: H.rt.vel.x, x: H.rt.pos.x };
});
check(!!wall, "wall run: found a long facade beside a street");
if (wall) {
  check(wall.ran, "wall run: a glancing hit at speed runs along the wall");
  check(wall.maxRun > 10, `wall run: covers ground along it (${wall.maxRun.toFixed(1)} m)`);
  check(wall.ended !== "wallrun" && wall.ended !== "wall", `wall run: ends by itself (then ${wall.ended})`);
  check(wall.wasRunning && wall.kickMode === "air" && wall.kickVx > 5, `wall run: jump kicks off away from the wall (vx ${wall.kickVx.toFixed(1)} m/s)`);
}
await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const b = H.city.buildings.find((b) => !b.landmark && b.bottom === 0 && b.top > 30 && b.maxZ - b.minZ > 30 && H.city.supportBelow(b.maxX + 3, (b.minZ + b.maxZ) / 2, 200) < 0.5 && H.city.supportBelow(b.maxX + 3, b.maxZ - 2, 200) < 0.5);
  T.place(b.maxX + 1.2, Math.min(18, b.top - 8), b.maxZ - 3, -4, 1, -20, 0);
  H.rt.camYaw = -Math.PI / 2;
  await T.game(2, () => H.rt.mode === "wallrun");
  await T.game(0.4);
});
await page.screenshot({ path: `${out}/g4_wallrun.png` });

// 4. Perch on a tall roof's east edge.
const roof = await page.evaluate(() => {
  const H = window.__hero;
  const b = H.city.buildings
    .filter((b) => !b.landmark && b.top > 40 && b.maxX - b.minX > 8 && b.maxZ - b.minZ > 8 && H.city.supportBelow(b.maxX + 2, (b.minZ + b.maxZ) / 2, b.top) < b.top - 20)
    .sort((a, b) => a.top - b.top)[0];
  return b ? { maxX: b.maxX, cz: (b.minZ + b.maxZ) / 2, top: b.top, cx: (b.minX + b.maxX) / 2 } : null;
});
check(!!roof, `perch: a tall roof with a drop to the east (top ${roof?.top.toFixed(1)})`);
if (roof) {
  const perch = await page.evaluate(async (r) => {
    const H = window.__hero;
    const T = window.__t;
    const G = H.game.getState;
    // Standing well back from the edge: no prompt.
    const stand = (x) => {
      T.place(x, r.top, r.cz, 0, 0, 0);
      H.rt.mode = "ground";
      H.rt.grounded = true;
    };
    stand(r.maxX - 5);
    await T.game(0.4);
    const promptMiddle = G().canPerch;
    // At the east lip.
    stand(r.maxX - 0.9);
    await T.game(0.4);
    const promptEdge = G().canPerch;
    H.pad.taps.interact++;
    await T.game(0.3);
    const mode = H.rt.mode;
    const dEdge = r.maxX - H.rt.pos.x;
    const out = H.rt.perchOut.clone();
    const facing = -Math.sin(H.rt.yaw); // x of forward
    await T.game(0.7);
    const stillPerched = H.rt.mode === "perch" && Math.abs(H.rt.pos.y - r.top) < 0.01;
    // 1 s in: the front hero shot.
    return { promptMiddle, promptEdge, mode, dEdge, outX: out.x, facing, stillPerched };
  }, roof);
  check(!perch.promptMiddle, "perch: no prompt in the middle of the roof");
  check(perch.promptEdge, "perch: PERCH prompt at the edge");
  check(perch.mode === "perch", `perch: E perches (mode ${perch.mode})`);
  check(perch.dEdge > 0 && perch.dEdge < 0.5 && perch.outX > 0.9 && perch.facing > 0.9, `perch: on the lip (${perch.dEdge.toFixed(2)} m in), facing out (${perch.facing.toFixed(2)})`);
  check(perch.stillPerched, "perch: holds steady on the edge");
  await page.screenshot({ path: `${out}/g4_perch_front.png` });
  await page.evaluate(() => window.__t.game(4.2));
  await page.screenshot({ path: `${out}/g4_perch_over.png` });

  // Stand back up with E.
  const stand = await page.evaluate(async () => {
    const H = window.__hero;
    H.pad.taps.interact++;
    await window.__t.game(0.3);
    return H.rt.mode;
  });
  check(stand === "ground", `perch: E stands back up (mode ${stand})`);

  // Perch again and dive into a swing.
  const dive = await page.evaluate(async (r) => {
    const H = window.__hero;
    const T = window.__t;
    window.__t.place(r.maxX - 0.9, r.top, r.cz, 0, 0, 0);
    H.rt.mode = "ground";
    H.rt.grounded = true;
    await T.game(0.4);
    H.pad.taps.interact++;
    await T.game(0.6);
    const perched = H.rt.mode === "perch";
    H.pad.taps.jump++;
    H.pad.jumpHeld = true;
    await T.game(0.12);
    const diving = H.rt.mode === "air" && H.rt.vel.x > 5;
    const swung = await T.game(3, () => H.rt.mode === "swing");
    H.pad.jumpHeld = false;
    return { perched, diving, swung };
  }, roof);
  check(dive.perched && dive.diving, "perch: jump dives off the edge, outwards");
  check(dive.swung, "perch: holding jump turns the dive into a swing");
}

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
