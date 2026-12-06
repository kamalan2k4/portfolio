// G7 Stark Tower helipad: Iron Man lands on the pad → countdown (jump cancels, no re-offer
// until he leaves) → the gantry rises, nine arms take the armour off unit by unit as he walks
// through, the pieces fly into chamber 03, the registry reads "stored", and Kamalan stands on
// the pad, playable. Screenshots of each camera beat go to <outDir>.
// Usage: node scripts/universe-helipad.mjs <baseUrl> <outDir>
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
await page.evaluate(() => window.__hero.game.getState().set({ hero: "ironman" }));
await page.waitForTimeout(2500);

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
    /** Hover above the pad and come down onto it (hold Down). */
    async landOnPad(dx = 0, dz = 0) {
      const P = H.dock.PAD;
      H.rt.cine.cool = 99;
      H.rt.pos.set(P.x + dx, P.y + 12, P.z + dz);
      H.rt.vel.set(0, 0, 0);
      H.rt.mode = "fly";
      H.rt.grounded = false;
      H.pad.down = true;
      const ok = await this.until(8000, () => H.rt.mode === "ground");
      H.pad.down = false;
      return ok;
    },
  };
});

// 1. Landing on the pad offers the docking; taking off cancels it.
const cancel = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const landed = await T.landOnPad(1, 1);
  const y = H.rt.pos.y;
  const counting = await T.until(3000, () => H.game.getState().dockIn > 0);
  const prompt = document.querySelector('[role="status"]')?.textContent ?? "";
  H.pad.taps.jump++; // take off
  await T.wait(300);
  const flying = H.rt.mode === "fly";
  const afterTakeoff = { dockIn: H.game.getState().dockIn, seq: H.seq.active };
  // Land again without leaving the pad: no re-offer.
  await T.landOnPad(-1, 0);
  const reoffered = await T.until(3500, () => H.game.getState().dockIn > 0 || H.seq.active);
  return { landed, y, counting, prompt, flying, afterTakeoff, reoffered, P: H.dock.PAD };
});
check(cancel.landed && Math.abs(cancel.y - cancel.P.y) < 0.05, `lands on the helipad (y ${cancel.y.toFixed(2)})`);
check(cancel.counting && /armour removal in \d/.test(cancel.prompt), `countdown offered ("${cancel.prompt}")`);
check(cancel.flying && cancel.afterTakeoff.dockIn === 0 && !cancel.afterTakeoff.seq, "taking off cancels it");
check(!cancel.reoffered, "no repeat while he stays on the pad");

// 2. Leave the pad, come back: the docking runs.
const shots = [
  [2.6, "g7_1_establishing"],
  [4.5, "g7_2_side_gantry"],
  [5.6, "g7_3_helmet_locks"],
  [6.7, "g7_4_arms_side"],
  [7.6, "g7_5_chest"],
  [9.4, "g7_6_orbit"],
  [11.4, "g7_7_reveal"],
  [13.6, "g7_8_final"],
];
const start = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  const P = H.dock.PAD;
  H.rt.pos.set(P.x + 20, P.y + 10, P.z + 20);
  H.rt.mode = "fly";
  await T.wait(500);
  await T.landOnPad(1.5, -1);
  const started = await T.until(5000, () => H.seq.active && H.seq.kind === "iron-dock");
  await T.wait(200); // its first step swaps in Kamalan under the armour
  return { started, hero: H.game.getState().hero, armour: H.game.getState().armour, landedAt: H.rt.pos.toArray() };
});
check(start.started, "the docking sequence starts after the countdown");
check(start.hero === "human" && start.armour === "returning", `the armour now covers Kamalan, registry "returning" (${start.hero}, ${start.armour})`);

const samples = [];
for (const [at, name] of shots) {
  const s = await page.evaluate(async (at) => {
    const H = window.__hero;
    await window.__t.until(30000, () => !H.seq.active || H.seq.t >= at);
    return { t: H.seq.t, released: H.game.getState().seqLocked, pos: H.rt.pos.toArray(), active: H.seq.active, beat: H.game.getState().seqBeat };
  }, at);
  samples.push(s);
  await page.screenshot({ path: `${out}/${name}.png` });
}
const finalState = await page.evaluate(async () => {
  const H = window.__hero;
  const T = window.__t;
  await T.until(20000, () => !H.seq.active);
  await T.wait(600);
  const P = H.dock.PAD;
  const pos = H.rt.pos.clone();
  const g = H.game.getState();
  const r = { hero: g.hero, armour: g.armour, mode: H.rt.mode, cinematic: g.cinematic, seq: g.seq, scale: H.rt.timeScale, onPad: Math.hypot(pos.x - P.x, pos.z - P.z) < P.r && Math.abs(pos.y - P.y) < 0.05, pos: pos.toArray() };
  // Playable: walk a few steps.
  H.pad.move.y = 1;
  await T.wait(800);
  H.pad.move.y = 0;
  r.walked = H.rt.pos.distanceTo(pos);
  // Iron Man again on the same pad: no immediate re-offer.
  H.game.getState().set({ hero: "ironman" });
  r.reoffered = await T.until(3500, () => H.game.getState().dockIn > 0 || H.seq.active);
  return r;
});
const releasedOrder = samples.map((s) => s.released);
check(samples.every((s, i) => i === 0 || s.released >= samples[i - 1].released) && samples[samples.length - 1].released === 9, `units released in order over the walk (${releasedOrder.join(" → ")})`);
check(samples[1].released === 0 && samples[2].released >= 1 && samples[5].released >= 6, "helmet first, then arms and torso, legs and boots last");
check(finalState.hero === "human" && finalState.armour === "stored", `final: Kamalan, Mark 85 stored (${finalState.armour})`);
check(finalState.onPad, `final: he's still on the helipad (${finalState.pos.map((n) => n.toFixed(1)).join(", ")})`);
check(finalState.mode === "ground" && !finalState.cinematic && finalState.seq === null && finalState.scale > 0.95, "final: gameplay restored (normal camera and time)");
check(finalState.walked > 1, `final: playable (walked ${finalState.walked.toFixed(1)} m)`);
check(!finalState.reoffered, "no re-trigger while he remains on the pad");

// The bay after: the suit standing in chamber 03.
await page.evaluate(async () => {
  const H = window.__hero;
  H.game.getState().set({ hero: "human" });
  await window.__t.wait(500);
});
await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
