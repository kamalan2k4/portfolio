// G8 mobile motion controls, on an emulated phone with simulated sensors (DeviceOrientation and
// DeviceMotion events dispatched in the page, through the real pipeline): the offer and the
// onboarding (calibration, practice gauge, no movement meanwhile), neutral and dead zone,
// grounded steering (Hybrid vs Motion), rooftop walking, Iron Man banking / dive / climb /
// combined / hold course / stunt director / collisions, Spider-Man dive / pull-up limits /
// swing steering / no web without an anchor, cinematics suspending and easing back, helipad,
// recenter, orientation change, background and resume, touch priority, shake, revisits, and
// denied / unsupported sensors. This is a simulation: it doesn't replace a physical phone.
// Usage: node scripts/universe-motion.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const phone = { viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

/** In-page sensor simulator: a 60 Hz DeviceOrientation stream from window.__tilt. */
const SIM = () => {
  if (window.top !== window || typeof DeviceOrientationEvent === "undefined") return;
  window.__tilt = { beta: 20, gamma: 0, on: true };
  setInterval(() => {
    if (!window.__tilt.on) return;
    window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta: window.__tilt.beta, gamma: window.__tilt.gamma }));
  }, 16);
};

async function enterAsHuman(page) {
  await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: /Explore as Human/ }).click();
  await page.waitForTimeout(800);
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
        H.rt.cine.cool = 99;
        H.pad.move.x = H.pad.move.y = 0;
        H.pad.jumpHeld = H.pad.down = H.pad.up = H.pad.sprint = false;
      },
      tilt(beta, gamma = 0) {
        window.__tilt.beta = beta;
        window.__tilt.gamma = gamma;
      },
      heading: () => Math.atan2(H.rt.vel.x, H.rt.vel.z),
      dAng: (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)),
    };
  });
}

// ---------------------------------------------------------------- main session
const ctx = await browser.newContext(phone);
await ctx.addInitScript(SIM);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await enterAsHuman(page);
await page.evaluate(() => localStorage.removeItem("ku.motion.v1"));
await page.evaluate(() => window.__hero.motion.prefs.getState().reload());

const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
check(coarse, "emulated phone reports a coarse pointer (touch HUD)");

// 1. The offer, then the onboarding.
const offer = await page.getByRole("button", { name: "Enable motion" }).waitFor({ timeout: 8000 }).then(() => true, () => false);
check(offer, "touch: the motion offer appears once play has settled");
await page.screenshot({ path: `${out}/m1_offer.png` });
const start = await page.evaluate(() => window.__hero.rt.pos.clone());
await page.getByRole("button", { name: "Enable motion" }).click();
const title = await page.getByText("YOUR DEVICE IS NOW YOUR CONTROLLER").waitFor({ timeout: 4000 }).then(() => true, () => false);
await page.screenshot({ path: `${out}/m2_title.png` });
check(title, "onboarding opens with YOUR DEVICE IS NOW YOUR CONTROLLER");
await page.getByText("PILOT INTERFACE").waitFor({ timeout: 5000 }).catch(async (e) => {
  await page.screenshot({ path: `${out}/m_fail.png` });
  console.log(await page.evaluate(() => JSON.stringify({ ui: window.__hero.motion.ui.getState(), seq: window.__hero.seq.active, phase: window.__hero.game.getState().phase })));
  throw e;
});
await page.waitForTimeout(1900);
await page.screenshot({ path: `${out}/m3_init.png` });
await page.getByText("HOLD YOUR PHONE COMFORTABLY").waitFor({ timeout: 5000 }).catch(async (e) => {
  await page.screenshot({ path: `${out}/m_fail.png` });
  console.log(await page.evaluate(() => JSON.stringify({ ui: window.__hero.motion.ui.getState(), seq: window.__hero.seq.active, phase: window.__hero.game.getState().phase, text: document.querySelector('[aria-label="Motion controls setup"]')?.textContent })));
  throw e;
});
await page.screenshot({ path: `${out}/m4_calib.png` });
const online = await page.getByText("FLIGHT CONTROLS ONLINE").waitFor({ timeout: 6000 }).then(() => true, () => false);
check(online, "sensor detection, calibration, then FLIGHT CONTROLS ONLINE");
await page.getByRole("button", { name: "Start playing" }).waitFor({ timeout: 4000 });
// Practice: every direction, while the hero stays put.
for (const [b, g] of [[20, -40], [20, 40], [-15, 0], [55, 0], [20, 0]]) {
  await page.evaluate(([b, g]) => window.__t.tilt(b, g), [b, g]);
  await page.waitForTimeout(450);
  if (b === -15) await page.screenshot({ path: `${out}/m5_demo.png` });
}
const practice = await page.evaluate((s) => {
  const H = window.__hero;
  const text = document.querySelector('[aria-label="Motion controls setup"]')?.textContent ?? "";
  return { ticks: (text.match(/✓/g) || []).length, moved: H.rt.pos.distanceTo(s), hold: H.motion.motion.hold, active: H.motion.motion.active };
}, start);
check(practice.ticks >= 4 && practice.hold && !practice.active, `practice gauge ticks left/right/forward/back (${practice.ticks} ✓) with steering paused`);
check(practice.moved < 0.05, `the hero doesn't move during the onboarding (${practice.moved.toFixed(3)} m)`);
await page.getByRole("button", { name: "Start playing" }).click();
await page.waitForTimeout(400);

// 2. Neutral and dead zone.
const neutral = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.tilt(20, 0);
  const p0 = H.rt.pos.clone();
  await T.wait(1200);
  const n = { moved: H.rt.pos.distanceTo(p0), x: H.motion.motion.out.x, y: H.motion.motion.out.y };
  T.tilt(17, 3); // ~3° each way: inside the 4° dead zone
  await T.wait(600);
  const dz = { x: H.motion.motion.out.x, y: H.motion.motion.out.y };
  T.tilt(20, 0);
  return { n, dz, status: H.motion.ui.getState().status };
});
check(neutral.status === "live" && neutral.n.moved < 0.05 && neutral.n.x === 0 && neutral.n.y === 0, `neutral: no input, no movement (${neutral.n.moved.toFixed(3)} m)`);
check(neutral.dz.x === 0 && neutral.dz.y === 0, "small involuntary tilts stay inside the dead zone");

// 3. Grounded: Hybrid doesn't walk from tilt; Motion does, and steers; neutral stops him.
const ground = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const P = H.motion.prefs.getState();
  P.set({ mode: "hybrid" });
  T.tilt(-5, 0);
  await T.wait(800);
  const hybridSpeed = Math.hypot(H.rt.vel.x, H.rt.vel.z);
  P.set({ mode: "motion" });
  await T.wait(900);
  const walkSpeed = Math.hypot(H.rt.vel.x, H.rt.vel.z);
  const yaw0 = H.rt.camYaw;
  T.tilt(-5, 30);
  await T.wait(900);
  const turned = H.rt.camYaw - yaw0;
  T.tilt(20, 0);
  await T.wait(900);
  const stopped = Math.hypot(H.rt.vel.x, H.rt.vel.z);
  P.set({ mode: "hybrid" });
  return { hybridSpeed, walkSpeed, turned, stopped, joystick: !!document.querySelector(".h-36.w-36") };
});
check(ground.hybridSpeed < 0.2, `Hybrid: forward tilt alone doesn't walk him (${ground.hybridSpeed.toFixed(2)} m/s)`);
check(ground.walkSpeed > 2, `Motion: forward tilt walks (${ground.walkSpeed.toFixed(1)} m/s)`);
check(ground.turned < -0.4, `Motion: right tilt gradually steers right while moving (${ground.turned.toFixed(2)} rad)`);
check(ground.stopped < 0.3, `phone level again: he stops (${ground.stopped.toFixed(2)} m/s)`);

// 4. Rooftop: walks across the roof with tilt and only falls once he's off the edge.
const roof = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const b = H.city.buildings.filter((b) => !b.landmark && b.top > 30 && b.top < 120 && b.maxX - b.minX > 14 && b.maxZ - b.minZ > 8 && H.city.supportBelow(b.maxX + 3, (b.minZ + b.maxZ) / 2, b.top) < b.top - 20).sort((a, b) => a.top - b.top)[0];
  const z = (b.minZ + b.maxZ) / 2;
  T.place(b.minX + 3, b.top, z, 0, 0, 0, "ground");
  H.rt.camYaw = -Math.PI / 2; // forward = +x
  H.rt.camPitch = -0.2;
  H.motion.prefs.getState().set({ mode: "motion" });
  await T.wait(300);
  T.tilt(-5, 0);
  let offRoofWhileOver = false;
  let fellAfter = false;
  await T.until(12000, () => {
    const over = H.rt.pos.x < b.maxX - 0.6;
    if (over && H.rt.pos.y < b.top - 0.3) offRoofWhileOver = true;
    if (H.rt.pos.x > b.maxX + 0.2 && H.rt.pos.y < b.top - 1) fellAfter = true;
    return fellAfter;
  });
  T.tilt(20, 0);
  H.motion.prefs.getState().set({ mode: "hybrid" });
  return { offRoofWhileOver, fellAfter, width: b.maxX - b.minX };
});
check(!roof.offRoofWhileOver && roof.fellAfter, `rooftop: tilt-walks ${roof.width.toFixed(0)} m across the roof, falls only past the edge`);

// 5. Iron Man flight.
await page.evaluate(async () => {
  window.__hero.game.getState().set({ hero: "ironman" });
  await window.__t.wait(800);
});
const fly = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const r = {};
  const cruise = async () => {
    T.tilt(20, 0);
    T.place(-42, 330, 200, 0, 0, -26, "fly");
    H.rt.camYaw = 0;
    H.rt.camPitch = -0.1;
    H.rt.yaw = 0;
    await T.wait(500);
  };
  // Neutral: holds his course and speed, no stop or snap.
  await cruise();
  let h0 = T.heading();
  let y0 = H.rt.pos.y;
  // Teleport check: the speed between samples (frame hitches make single steps longer).
  let jump = 0;
  let last = H.rt.pos.clone();
  let lt = performance.now();
  const t0 = lt;
  while (performance.now() - t0 < 2000) {
    await T.wait(16);
    const now = performance.now();
    jump = Math.max(jump, H.rt.pos.distanceTo(last) / Math.max(0.001, (now - lt) / 1000));
    last.copy(H.rt.pos);
    lt = now;
  }
  r.neutral = { dh: Math.abs(T.dAng(T.heading(), h0)), dy: H.rt.pos.y - y0, hs: Math.hypot(H.rt.vel.x, H.rt.vel.z), jump };
  // Right bank: curves right (heading decreases with atan2(vx, vz) when turning clockwise from -z… measured as camera yaw).
  await cruise();
  h0 = T.heading();
  let yaw0 = H.rt.camYaw;
  T.tilt(20, 32);
  await T.wait(1500);
  r.right = { dh: T.dAng(T.heading(), h0), dyaw: H.rt.camYaw - yaw0, hs: Math.hypot(H.rt.vel.x, H.rt.vel.z) };
  T.tilt(20, 0);
  await T.wait(1200);
  const hLevel = T.heading();
  await T.wait(800);
  r.afterLevel = { dh: Math.abs(T.dAng(T.heading(), hLevel)), hs: Math.hypot(H.rt.vel.x, H.rt.vel.z) };
  // Left bank.
  await cruise();
  h0 = T.heading();
  T.tilt(20, -32);
  await T.wait(1500);
  r.left = { dh: T.dAng(T.heading(), h0) };
  // Forward: dive. Back: climb.
  await cruise();
  T.tilt(-8, 0);
  await T.wait(1200);
  r.dive = { vy: H.rt.vel.y, hs: Math.hypot(H.rt.vel.x, H.rt.vel.z) };
  await cruise();
  T.tilt(48, 0);
  await T.wait(1200);
  r.climb = { vy: H.rt.vel.y };
  // Combined: forward + right = descending right turn; back + left = ascending left turn.
  await cruise();
  h0 = T.heading();
  T.tilt(-6, 30);
  await T.wait(1300);
  r.downRight = { vy: H.rt.vel.y, dh: T.dAng(T.heading(), h0) };
  await cruise();
  h0 = T.heading();
  T.tilt(46, -30);
  await T.wait(1300);
  r.upLeft = { vy: H.rt.vel.y, dh: T.dAng(T.heading(), h0) };
  // Gentle vs strong: a slight tilt turns less.
  await cruise();
  h0 = T.heading();
  T.tilt(20, 12);
  await T.wait(1200);
  r.gentle = Math.abs(T.dAng(T.heading(), h0));
  T.tilt(20, 0);
  return r;
});
// Heading here is atan2(vx, vz): flying -z, a right turn (towards -x… i.e. clockwise seen from above) lowers the camera yaw.
check(fly.neutral.dh < 0.05 && Math.abs(fly.neutral.dy) < 2 && fly.neutral.hs > 22 && fly.neutral.jump < 60, `Iron Man, neutral: holds course and speed (Δheading ${fly.neutral.dh.toFixed(3)} rad, Δy ${fly.neutral.dy.toFixed(2)} m, ${fly.neutral.hs.toFixed(0)} m/s, peak sample speed ${fly.neutral.jump.toFixed(0)} m/s: no jumps)`);
check(fly.right.dyaw < -1 && Math.abs(fly.right.dh) > 0.8 && fly.right.hs > 20, `right tilt banks and curves the flight (camera yaw ${fly.right.dyaw.toFixed(2)}, path ${fly.right.dh.toFixed(2)} rad)`);
check(Math.sign(fly.left.dh) === -Math.sign(fly.right.dh) && Math.abs(fly.left.dh) > 0.8, `left tilt curves the other way (${fly.left.dh.toFixed(2)} rad)`);
check(fly.afterLevel.dh < 0.08 && fly.afterLevel.hs > 20, `levelled out: stabilises on the new heading and keeps going (${fly.afterLevel.hs.toFixed(0)} m/s)`);
check(fly.dive.vy < -10 && fly.dive.hs > 8, `forward tilt pitches into a dive (vy ${fly.dive.vy.toFixed(1)})`);
check(fly.climb.vy > 8, `back tilt pitches up into a climb (vy ${fly.climb.vy.toFixed(1)})`);
check(fly.downRight.vy < -5 && Math.sign(fly.downRight.dh) === Math.sign(fly.right.dh), `forward + right: a descending right turn (vy ${fly.downRight.vy.toFixed(1)})`);
check(fly.upLeft.vy > 5 && Math.sign(fly.upLeft.dh) === Math.sign(fly.left.dh), `back + left: an ascending left turn (vy ${fly.upLeft.vy.toFixed(1)})`);
check(fly.gentle < Math.abs(fly.right.dh) * 0.6, `slight tilt, gentler turn (${fly.gentle.toFixed(2)} vs ${Math.abs(fly.right.dh).toFixed(2)} rad)`);

// High-speed banking goes through the same stunt director.
const shot = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.tilt(20, 0);
  T.place(-42, 330, 200, 0, 0, -60, "fly");
  H.rt.camYaw = 0;
  H.pad.sprint = true;
  await T.wait(1500);
  H.director.always = true;
  H.director.cool = {};
  H.rt.cine.cool = 0;
  T.tilt(20, 40);
  let maxRate = 0;
  let prev = T.heading();
  let pt = performance.now();
  const got = await T.until(5000, () => {
    const now = performance.now();
    if (now - pt > 30) {
      maxRate = Math.max(maxRate, Math.abs(T.dAng(T.heading(), prev)) / ((now - pt) / 1000));
      prev = T.heading();
      pt = now;
    }
    return H.director.active === "iron-turn";
  });
  if (!got) console.log("  iron-turn refused:", JSON.stringify(H.director.refused), "active", H.director.active, "max turn rate", maxRate.toFixed(2), "hs", Math.hypot(H.rt.vel.x, H.rt.vel.z).toFixed(0));
  T.tilt(20, 0);
  H.pad.sprint = false;
  await T.until(4000, () => !H.director.active);
  H.director.always = false;
  return got;
});
check(shot, "a hard motion bank at speed triggers the director's iron-turn shot");

// Collisions: diving into a tower doesn't pass through it.
const crash = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const b = H.city.buildings.filter((b) => !b.landmark && b.top > 60).sort((a, b) => b.top - a.top)[0];
  const cz = (b.minZ + b.maxZ) / 2;
  T.tilt(20, 0);
  T.place(b.maxX + 25, b.top - 20, cz, -26, 0, 0, "fly");
  H.rt.camYaw = Math.PI / 2; // forward = -x, into the tower
  await T.wait(300);
  T.tilt(14, 0); // slight forward: a shallow dive
  let inside = false;
  const t0 = performance.now();
  while (performance.now() - t0 < 2500) {
    await T.wait(16);
    const p = H.rt.pos;
    if (p.x > b.minX + 0.5 && p.x < b.maxX - 0.5 && p.z > b.minZ + 0.5 && p.z < b.maxZ - 0.5 && p.y < b.top - 0.5) inside = true;
  }
  T.tilt(20, 0);
  return { inside, x: H.rt.pos.x, face: b.maxX };
});
check(!crash.inside, `motion flight still collides with buildings (stopped at x ${crash.x.toFixed(1)}, facade ${crash.face.toFixed(1)})`);

// Touch priority: the stick overrides tilt flight.
const prio = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.place(-42, 330, 200, 0, 0, -26, "fly");
  H.rt.camYaw = 0;
  T.tilt(-10, 0); // a dive...
  H.pad.move.y = 1; // ...but the stick is pushed forward
  await T.wait(800);
  const r = { flight: H.motion.ctl.flight, vy: H.rt.vel.y };
  H.pad.move.y = 0;
  T.tilt(20, 0);
  return r;
});
check(!prio.flight && prio.vy > -6, `Hybrid: the stick wins over the tilt where touched (vy ${prio.vy.toFixed(1)})`);

// Shake: off by default, a double shake boosts when on.
const shake = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.place(-42, 330, 200, 0, 0, -26, "fly");
  const jolt = () => window.dispatchEvent(new DeviceMotionEvent("devicemotion", { acceleration: { x: 22, y: 8, z: 4 }, interval: 16 }));
  jolt();
  await T.wait(300);
  jolt();
  await T.wait(100);
  const off = H.motion.ctl.boostT;
  H.motion.prefs.getState().set({ shake: true });
  await T.wait(2600);
  jolt();
  await T.wait(300);
  jolt();
  await T.wait(100);
  const on = H.motion.ctl.boostT;
  await T.wait(900);
  const sp = H.rt.vel.length();
  H.motion.prefs.getState().set({ shake: false });
  return { off, on, sp };
});
check(shake.off === 0, "shake gestures are off by default");
check(shake.on > 0 && shake.sp > 32, `double shake (opt-in): Iron Man's flight boost (${shake.sp.toFixed(0)} m/s)`);

// 6. Spider-Man.
await page.evaluate(async () => {
  window.__hero.game.getState().set({ hero: "spiderman" });
  await window.__t.wait(800);
});
const spider = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const r = {};
  const drop = async (beta) => {
    T.tilt(20, 0);
    T.place(-42, 300, 200, 0, 0, -18, "air");
    H.rt.camYaw = 0;
    await T.wait(250);
    T.tilt(beta, 0);
    const e0 = H.rt.vel.lengthSq() / 2 + 30 * H.rt.pos.y;
    let emax = -Infinity;
    const t0 = performance.now();
    let vyMax = -Infinity;
    while (performance.now() - t0 < 1500) {
      await T.wait(16);
      emax = Math.max(emax, H.rt.vel.lengthSq() / 2 + 30 * H.rt.pos.y);
      vyMax = Math.max(vyMax, H.rt.vel.y);
    }
    return { vy: H.rt.vel.y, y: H.rt.pos.y, e0, emax, vyMax };
  };
  r.base = await drop(20);
  r.dive = await drop(-8);
  r.pull = await drop(50);
  // Swing steering: a right tilt pushes the swing right of where it would go.
  const swing = async (gamma) => {
    let s = null;
    for (let z = 140; z > -140 && !s; z -= 4) if (H.city.supportBelow(-42, z, 200) < 0.5 && H.city.supportBelow(-42, z - 6, 200) < 0.5) s = { x: -42, z };
    T.tilt(20, 0);
    T.place(s.x, 40, s.z, 0, 0, -20, "air");
    H.rt.camYaw = 0;
    H.rt.webCool = 0;
    H.pad.jumpHeld = true;
    await T.until(1500, () => H.rt.mode === "swing");
    T.tilt(20, gamma);
    const x0 = H.rt.pos.x;
    await T.wait(900);
    const r = { mode: H.rt.mode, dx: H.rt.pos.x - x0 };
    H.pad.jumpHeld = false;
    T.tilt(20, 0);
    await T.wait(300);
    return r;
  };
  r.swingL = await swing(-34);
  r.swingR = await swing(34);
  // No anchor in range: tilting doesn't conjure one.
  T.tilt(20, 30);
  T.place(-42, 520, 200, 0, 0, -18, "air");
  H.rt.webCool = 0;
  H.pad.jumpHeld = true;
  await T.wait(500);
  r.noAnchor = { mode: H.rt.mode, fail: H.rt.webFail };
  H.pad.jumpHeld = false;
  T.tilt(20, 0);
  return r;
});
check(spider.dive.vy < spider.base.vy - 3, `Spider-Man: forward tilt dives (vy ${spider.dive.vy.toFixed(1)} vs ${spider.base.vy.toFixed(1)})`);
// Energy (speed²/2 + G·height, G = 30 in the controller) can only be redirected, not added.
check(spider.pull.vyMax > spider.base.vyMax + 1 && spider.pull.y < 300, `back tilt pulls up (peak vy ${spider.pull.vyMax.toFixed(1)} vs ${spider.base.vyMax.toFixed(1)}), and gravity still wins (y ${spider.pull.y.toFixed(1)} < 300)`);
check(spider.pull.y < 300 - 20, `pull-up can't hold altitude: a fixed budget, then gravity (dropped ${(300 - spider.pull.y).toFixed(0)} m in 1.5 s)`);
check(spider.pull.emax <= spider.pull.e0 * 1.005 + 2, `pull-up redirects speed, never adds energy (max ${spider.pull.emax.toFixed(0)} vs start ${spider.pull.e0.toFixed(0)})`);
check(spider.swingR.mode === "swing" && spider.swingL.mode === "swing" && spider.swingR.dx > spider.swingL.dx + 0.5, `swing steering follows the tilt (dx right ${spider.swingR.dx.toFixed(2)} vs left ${spider.swingL.dx.toFixed(2)})`);
check(spider.noAnchor.mode === "air" && spider.noAnchor.fail > 0, "no building in reach: no web, whatever the tilt");

// 7. Cinematics suspend steering; it eases back afterwards.
const cine = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.tilt(20, 0);
  T.place(-42, 0, 120, 0, 0, 0, "ground");
  await T.wait(400);
  H.motion.prefs.getState().set({ mode: "motion" });
  T.tilt(-8, 25); // held hard during the whole cinematic
  H.suits.chooseSuit("human");
  await T.until(2000, () => H.seq.active);
  const p0 = H.rt.pos.clone();
  await T.wait(1200);
  const during = { active: H.motion.motion.active, out: Math.abs(H.motion.motion.out.x) + Math.abs(H.motion.motion.out.y), moved: H.rt.pos.distanceTo(p0) };
  H.suits.skipSeq();
  let movedAtEnd = -1;
  await T.until(8000, () => {
    if (H.seq.active) return false;
    movedAtEnd = H.rt.pos.distanceTo(p0);
    return true;
  });
  await T.wait(80);
  const after = { gain: H.motion.motion.gain, hero: H.game.getState().hero, moved: movedAtEnd };
  await T.wait(900);
  const later = H.motion.motion.gain;
  T.tilt(20, 0);
  H.motion.prefs.getState().set({ mode: "hybrid" });
  await T.wait(600);
  return { during, after, later };
});
check(!cine.during.active && cine.during.out === 0 && cine.during.moved < 0.05, "suit cinematic: steering suspended, no drift while the suit comes off");
check(cine.after.gain < 0.5 && cine.later === 1 && cine.after.moved < 0.05, `after it: stale tilt cleared, control eases back in (gain ${cine.after.gain.toFixed(2)} → ${cine.later})`);

// 8. Helipad removal isn't disturbed by a held tilt.
const pad = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  H.game.getState().set({ hero: "ironman" });
  await T.wait(800);
  T.place(H.dock.PAD.x, H.dock.PAD.y, H.dock.PAD.z, 0, 0, 0, "ground");
  await T.wait(200);
  T.tilt(-8, 30);
  const started = await T.until(6000, () => H.seq.active && H.seq.kind === "iron-dock");
  await T.wait(1500);
  const r = { started, active: H.motion.motion.active };
  H.suits.skipSeq();
  await T.until(8000, () => !H.seq.active);
  T.tilt(20, 0);
  r.hero = H.game.getState().hero;
  r.onPad = Math.hypot(H.rt.pos.x - H.dock.PAD.x, H.rt.pos.z - H.dock.PAD.z) < H.dock.PAD.r;
  return r;
});
check(pad.started && !pad.active && pad.hero === "human" && pad.onPad, "helipad removal plays with steering suspended and ends human on the pad");

// 9. Recenter: a new grip becomes neutral.
const rec = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  T.tilt(50, 0); // holding it much more upright now
  await T.wait(600);
  return Math.abs(H.motion.motion.preview.y);
});
await page.getByRole("button", { name: "Recenter controls" }).click();
await page.waitForTimeout(1500);
const recAfter = await page.evaluate(() => Math.abs(window.__hero.motion.motion.preview.y));
check(rec > 0.5 && recAfter < 0.05, `RECENTER CONTROLS: the new grip is neutral (${rec.toFixed(2)} → ${recAfter.toFixed(2)})`);
await page.screenshot({ path: `${out}/m6_play.png` });

// 10. Background and resume.
const bg = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  H.motion.prefs.getState().set({ mode: "motion" });
  T.tilt(30, 0);
  await T.wait(800);
  const before = H.motion.motion.gain;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  window.__tilt.on = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await T.wait(300);
  const hidden = { gain: H.motion.motion.gain, out: H.motion.motion.out.y };
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  document.dispatchEvent(new Event("visibilitychange"));
  window.__tilt.on = true;
  await T.wait(100);
  const back = H.motion.motion.gain;
  await T.wait(900);
  const later = H.motion.motion.gain;
  T.tilt(50, 0);
  H.motion.prefs.getState().set({ mode: "hybrid" });
  return { before, hidden, back, later };
});
check(bg.before === 1 && bg.hidden.gain === 0 && bg.hidden.out === 0, "backgrounded: input neutralised");
check(bg.back < 0.5 && bg.later === 1, "back in the tab: control eases back in");

// 11. Orientation change: recalibrates, nothing stale.
const turn = await page.evaluate(async () => {
  const H = window.__hero;
  const n0 = H.motion.motion.recalibrations;
  window.dispatchEvent(new Event("orientationchange"));
  await window.__t.wait(50);
  const r = { recal: H.motion.motion.recalibrations - n0, calib: H.motion.motion.calib.on, out: H.motion.motion.out.x + H.motion.motion.out.y };
  await window.__t.wait(1500);
  r.done = !H.motion.motion.calib.on;
  return r;
});
check(turn.recal === 1 && turn.calib && turn.out === 0 && turn.done, "orientation change: input cleared and neutral captured again");
await page.setViewportSize({ width: 860, height: 412 });
await page.waitForTimeout(800);
const land = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  window.dispatchEvent(new Event("orientationchange"));
  T.tilt(0, 0);
  await T.wait(1500);
  const angle = H.motion.motion.angle;
  T.tilt(25, 0); // the right-hand end (device bottom in landscape-primary) dips
  await T.wait(600);
  const x = H.motion.motion.preview.x;
  T.tilt(0, 0);
  return { angle, x };
});
console.log(`  landscape: screen.orientation.angle ${land.angle}`);
if (land.angle === 90) check(land.x > 0.5, `landscape (90°): tilting the right side down steers right (${land.x.toFixed(2)})`);
else console.log("  (emulator kept angle 0 in landscape; the 90/180/270 mapping is covered by the unit tests)");
await page.screenshot({ path: `${out}/m7_landscape.png` });
await page.setViewportSize(phone.viewport);
await page.waitForTimeout(500);

// 12. Revisit: preferences kept, no live input carried over, quick resume without the tutorial.
await page.reload({ waitUntil: "domcontentloaded" });
await enterAsHuman(page);
const revisit = await page.evaluate(() => {
  const H = window.__hero;
  const p = H.motion.prefs.getState();
  return { mode: p.mode, asked: p.asked, onboarded: p.onboarded, status: H.motion.ui.getState().status, out: H.motion.motion.out.x + H.motion.motion.out.y, neutral: H.motion.motion.neutral.set };
});
check(revisit.asked && revisit.onboarded && revisit.status === "idle" && revisit.out === 0 && !revisit.neutral, "revisit: preferences kept, no stale input or calibration");
const chip = await page.getByRole("button", { name: /RESUME MOTION CONTROLS/ }).waitFor({ timeout: 6000 }).then(() => true, () => false);
check(chip, "revisit: a resume chip instead of the full offer");
if (chip) {
  await page.getByRole("button", { name: /RESUME MOTION CONTROLS/ }).click();
  await page.waitForTimeout(2000);
  const resumed = await page.evaluate(() => ({ status: window.__hero.motion.ui.getState().status, onboarding: window.__hero.motion.ui.getState().onboarding, neutral: window.__hero.motion.motion.neutral.set }));
  check(resumed.status === "live" && !resumed.onboarding && resumed.neutral, "resume: recalibrates and goes live without replaying the tutorial");
}
await ctx.close();

// ---------------------------------------------------------------- denied / unsupported
for (const kind of ["denied", "unsupported"]) {
  const c = await browser.newContext(phone);
  await c.addInitScript((kind) => {
    if (kind === "denied") window.DeviceOrientationEvent.requestPermission = () => Promise.resolve("denied");
  }, kind);
  const p = await c.newPage();
  await enterAsHuman(p);
  await p.evaluate(() => localStorage.removeItem("ku.motion.v1"));
  await p.evaluate(() => window.__hero.motion.prefs.getState().reload());
  await p.getByRole("button", { name: "Enable motion" }).click({ timeout: 8000 });
  const msg = await p.getByRole("status").filter({ hasText: kind === "denied" ? /declined/ : /aren't available/ }).waitFor({ timeout: 4000 }).then(() => true, () => false);
  const r = await p.evaluate(async () => {
    const H = window.__hero;
    const p0 = H.rt.pos.clone();
    H.pad.move.y = 1;
    await new Promise((r) => setTimeout(r, 700));
    H.pad.move.y = 0;
    return { status: H.motion.ui.getState().status, walked: H.rt.pos.distanceTo(p0), joystick: !!document.querySelector(".h-36.w-36"), phase: H.game.getState().phase };
  });
  await p.screenshot({ path: `${out}/m8_${kind}.png` });
  check(msg && r.status === kind && r.joystick && r.walked > 1 && r.phase === "play", `${kind} sensors: explained briefly, touch controls keep working (walked ${r.walked.toFixed(1)} m)`);
  await c.close();
}

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
