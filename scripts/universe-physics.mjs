// G2 world physics: every hero lands on rooftops (low, tall, Stark Tower deck), stays standing,
// walks, and falls only beyond the edge. Uses the dev hook (window.__hero).
// Usage: node scripts/universe-physics.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__fall || window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.waitForTimeout(500);

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

// Pick roofs: a low one, a tall one, and the Stark Tower deck (landmark tier 150..154).
const roofs = await page.evaluate(() => {
  const B = window.__hero.city.buildings.filter((b) => !b.hidden || b.landmark === "stark");
  const big = (b) => b.maxX - b.minX > 12 && b.maxZ - b.minZ > 10;
  const low = B.find((b) => !b.landmark && b.bottom === 0 && b.top > 12 && b.top < 30 && big(b));
  const tall = B.filter((b) => !b.landmark && b.top > 60 && b.maxX - b.minX > 8 && b.maxZ - b.minZ > 8).sort((a, b) => b.top - a.top)[0];
  const deck = window.__hero.city.buildings.find((b) => b.landmark === "stark" && b.top === 154);
  return { low, tall, deck };
});

async function dropOn(hero, roof, label, dir = "north") {
  const r = await page.evaluate(
    async ({ hero, roof, dir }) => {
      const H = window.__hero;
      H.game.getState().set({ hero });
      const cx = (roof.minX + roof.maxX) / 2;
      const cz = (roof.minZ + roof.maxZ) / 2;
      // Kamalan unsuited doesn't survive a big drop (G11), so he's dropped from a safe height.
      H.rt.pos.set(cx, roof.top + (hero === "human" ? 5 : 25), cz);
      H.rt.vel.set(0, hero === "human" ? -2 : -10, 0);
      H.rt.mode = hero === "ironman" ? "fly" : "air";
      H.rt.grounded = false;
      H.rt.camYaw = dir === "south" ? Math.PI : 0;
      H.rt.yaw = H.rt.camYaw;
      if (hero === "ironman") H.pad.down = true;
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      // Wait until down (slow-motion landings can stretch this), at most 10 s.
      for (let i = 0; i < 100 && H.rt.mode !== "ground"; i++) await wait(100);
      H.pad.down = false;
      await wait(2600); // let any landing slow motion finish
      const landed = { y: H.rt.pos.y, mode: H.rt.mode };
      // Stand still for 2 s: no sliding.
      const p0 = H.rt.pos.clone();
      await wait(2000);
      const drift = H.rt.pos.distanceTo(p0);
      // Walk north (camera faces -Z) across the roof towards the edge.
      H.pad.move.y = 1;
      const samples = [];
      for (let i = 0; i < 80; i++) {
        await wait(100);
        const inside = H.rt.pos.x >= roof.minX && H.rt.pos.x <= roof.maxX && H.rt.pos.z >= roof.minZ && H.rt.pos.z <= roof.maxZ;
        samples.push({ inside, mode: H.rt.mode, y: H.rt.pos.y });
        if (!inside && H.rt.pos.y < roof.top - 3) break;
      }
      H.pad.move.y = 0;
      return { landed, drift, samples };
    },
    { hero, roof, dir },
  );
  const onRoof = Math.abs(r.landed.y - roof.top) < 0.05 && r.landed.mode === "ground";
  check(onRoof, `${label} ${hero}: landed on the roof at y=${r.landed.y.toFixed(2)} (top ${roof.top.toFixed(2)}), mode ${r.landed.mode}`);
  check(r.drift < 0.05, `${label} ${hero}: stands still on the roof (drift ${r.drift.toFixed(3)} m)`);
  const fellEarly = r.samples.some((s) => s.inside && (s.mode !== "ground" || Math.abs(s.y - roof.top) > 0.05));
  const fellAfter = r.samples.some((s) => !s.inside && s.y < roof.top - 1);
  check(!fellEarly, `${label} ${hero}: walks across the roof without falling`);
  check(fellAfter, `${label} ${hero}: falls once past the edge`);
}

for (const hero of ["human", "spiderman", "ironman"]) {
  await dropOn(hero, roofs.low, "low roof");
  await dropOn(hero, roofs.tall, "tall roof");
}
// The deck's north side is the glass crown (a wall); its south side is open.
await dropOn("human", roofs.deck, "Stark deck", "south");
await page.evaluate(() => {
  const H = window.__hero;
  const d = H.city.buildings.find((b) => b.landmark === "stark" && b.top === 154);
  H.game.getState().set({ hero: "human" });
  H.rt.pos.set((d.minX + d.maxX) / 2, 154, (d.minZ + d.maxZ) / 2 + 6);
  H.rt.vel.set(0, 0, 0);
  H.rt.mode = "ground";
});
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/ph_stark_deck.png` });
await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
