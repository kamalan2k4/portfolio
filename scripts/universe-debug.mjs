// G9 developer diagnostics: hidden by default, `?debug=1` on a development build opens the
// panel with live state (character, surface, physics step, web, cinematic, camera owner, time
// scale, assets, transformation, armour, versions, frame rate) and the scene overlays.
// Pass --prod to check that a production build never shows it, even with ?debug=1.
// Usage: node scripts/universe-debug.mjs <baseUrl> <outDir> [--prod]
import { chromium } from "@playwright/test";
const [base, out, flag] = process.argv.slice(2);
const prod = flag === "--prod";
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

async function enter(url) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: /Explore as Human/ }).click();
  await page.waitForTimeout(1200);
  return page;
}
const panelText = (page) => page.evaluate(() => document.querySelector('[aria-label="Developer diagnostics"] pre')?.textContent ?? "");
const field = (text, name) => (text.split("\n").find((l) => l.startsWith(name)) ?? "").slice(15).trim();

// Without the flag: nothing.
const plain = await enter(base + "/#explore");
check((await plain.locator('[aria-label="Developer diagnostics"]').count()) === 0, "no ?debug=1: no diagnostics panel");
await plain.context().close();

const page = await enter(base + "/?debug=1#explore");
const shown = (await page.locator('[aria-label="Developer diagnostics"]').count()) > 0;
if (prod) {
  check(!shown, "production build: ?debug=1 shows nothing (development-only)");
} else {
  check(shown, "development build with ?debug=1: the panel opens");
  await page.waitForTimeout(1200);
  let t = await panelText(page);
  const pos = await page.evaluate(() => window.__hero.rt.pos.toArray());
  const p = field(t, "position").split(",").map(Number);
  check(field(t, "character") === "human" && field(t, "state").startsWith("ground") && field(t, "grounded") === "true", `character / state / grounded (${field(t, "character")}, ${field(t, "state")}, ${field(t, "grounded")})`);
  check(Math.hypot(p[0] - pos[0], p[2] - pos[2]) < 0.5, `position mirrors the runtime (${field(t, "position")})`);
  check(/street|building|structure|helipad/.test(field(t, "surface")), `ground surface identified (${field(t, "surface")})`);
  check(/8\.33 ms fixed · \d+ sub-steps/.test(field(t, "physics step")), `physics step (${field(t, "physics step")})`);
  check(field(t, "camera owner") === "chase camera" && field(t, "time scale").startsWith("1.0"), `camera owner and time scale (${field(t, "camera owner")}, ${field(t, "time scale")})`);
  check(/^\d+\.\d+\.\d+\+[0-9a-f]{7}$/.test(field(t, "app version")), `app version (${field(t, "app version")})`);
  check(/kamalan\.glb .*MB/.test(field(t, "asset version")), `asset versions from the server (${field(t, "asset version").slice(0, 90)}…)`);
  check(Number(field(t, "frame rate").split(" ")[0]) > 0, `frame rate (${field(t, "frame rate")})`);
  check(/ready|procedural/.test(field(t, "assets")), `asset loading status (${field(t, "assets")})`);
  check(field(t, "armour").length > 0 && field(t, "transform") === "none", `armour registry and transformation (${field(t, "armour")}, ${field(t, "transform")})`);

  // Overlays on.
  await page.evaluate(() => {
    for (const k of Object.keys(window.__hero.diag.show)) window.__hero.diag.show[k] = true;
  });
  for (const box of await page.locator('[aria-label="Developer diagnostics"] input[type=checkbox]').all()) if (!(await box.isChecked())) await box.check();

  // Spider-Man swinging: web anchor, length, tension, and the recorded web search.
  const swing = await page.evaluate(async () => {
    const H = window.__hero;
    H.game.getState().set({ hero: "spiderman" });
    await new Promise((r) => setTimeout(r, 800));
    let s = null;
    for (let z = 140; z > -140 && !s; z -= 4) if (H.city.supportBelow(-42, z, 200) < 0.5 && H.city.supportBelow(-42, z - 6, 200) < 0.5) s = z;
    H.rt.pos.set(-42, 40, s);
    H.rt.vel.set(0, 0, -20);
    H.rt.mode = "air";
    H.rt.grounded = false;
    H.rt.cine.cool = 99;
    H.rt.camYaw = 0;
    H.rt.webCool = 0;
    H.pad.jumpHeld = true;
    const t0 = performance.now();
    while (performance.now() - t0 < 2000 && H.rt.mode !== "swing") await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 450));
    return { mode: H.rt.mode, rays: H.diag.rays.length, ok: H.diag.rays.filter((r) => r.ok).length, hits: H.diag.hits.length };
  });
  t = await panelText(page);
  await page.screenshot({ path: `${out}/d1_swing_overlays.png` });
  await page.evaluate(() => (window.__hero.pad.jumpHeld = false));
  check(swing.mode === "swing" && /\d/.test(field(t, "web anchor")) && /m \(now/.test(field(t, "web length")) && /taut|slack/.test(field(t, "web tension")), `web anchor / length / tension (${field(t, "web length")}, ${field(t, "web tension")})`);
  check(swing.rays > 10 && swing.ok > 0 && swing.hits === swing.ok, `web search recorded for the overlay (${swing.rays} rays, ${swing.ok} valid facade hits)`);

  // Docking: cinematic, phase, camera owner, armour flight paths.
  await page.evaluate(async () => {
    const H = window.__hero;
    H.game.getState().set({ hero: "ironman" });
    await new Promise((r) => setTimeout(r, 900));
    H.rt.pos.set(H.dock.PAD.x, H.dock.PAD.y, H.dock.PAD.z);
    H.rt.vel.set(0, 0, 0);
    H.rt.mode = "ground";
    H.rt.grounded = true;
    H.rt.landing = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 6000 && !(H.seq.active && H.seq.kind === "iron-dock")) await new Promise((r) => setTimeout(r, 20));
    while (performance.now() - t0 < 20000 && H.seq.t < 12) await new Promise((r) => setTimeout(r, 50));
  });
  t = await panelText(page);
  const trails = await page.evaluate(() => [...window.__hero.diag.trails.values()].filter((p) => p.length > 5).length);
  await page.screenshot({ path: `${out}/d2_dock_paths.png` });
  check(/iron-dock t \d/.test(field(t, "cinematic")) && /beat \d .*(walk-through|transport)/.test(field(t, "cine phase")), `cinematic and phase (${field(t, "cinematic")}, ${field(t, "cine phase")})`);
  check(field(t, "camera owner") === "suit cinematic (iron-dock)" && field(t, "armour") === "returning", `camera owner and armour state during docking (${field(t, "camera owner")}, ${field(t, "armour")})`);
  check(trails >= 6, `armour flight paths recorded (${trails} pieces with trails)`);
  await page.evaluate(() => window.__hero.suits.skipSeq());
}
await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
