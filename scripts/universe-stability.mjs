// G1 stability: the same gateway sequence on every visit, the fall waits for its assets, and
// reduced motion is announced (with a way to the full cinematics).
// Usage: node scripts/universe-stability.mjs <baseUrl> <outDir>
import { chromium, devices } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const args = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
const browser = await chromium.launch({ channel: "chrome", args });
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

// 1. Visits 1 and 2 (same profile): ENTER appears at the same time.
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 657 } });
  const page = await ctx.newPage();
  const timeToEnter = async () => {
    const t0 = Date.now();
    await page.getByRole("button", { name: /Enter the universe/i }).waitFor({ state: "visible", timeout: 30000 });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll("button")].find((x) => /ENTER THE UNIVERSE/.test(x.textContent || ""));
      return b && getComputedStyle(b.parentElement.parentElement).opacity === "1" && !b.parentElement.parentElement.className.includes("pointer-events-none");
    }, null, { timeout: 30000 });
    return (Date.now() - t0) / 1000;
  };
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  const a = await timeToEnter();
  await page.reload({ waitUntil: "domcontentloaded" });
  const b = await timeToEnter();
  console.log(`ENTER after: visit 1 ${a.toFixed(1)} s, visit 2 ${b.toFixed(1)} s`);
  check(a > 8 && b > 8 && Math.abs(a - b) < 2.5, "gateway runs the full sequence on repeat visits");
  await ctx.close();
}

// 2. Slow model: the fall's clock must not start before the falling hero is loaded.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  let released = 0;
  await page.route(/models\/kamalan\.glb/, async (r) => {
    await new Promise((res) => setTimeout(res, 6000));
    released = Date.now();
    await r.continue();
  });
  await page.goto(base + "/#explore", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const early = await page.evaluate(() => window.__fall.t);
  await page.screenshot({ path: `${out}/st_fall_waiting.png` });
  await page.waitForFunction(() => window.__fall.t > 1, null, { timeout: 60000 });
  const startedAfterRelease = released > 0;
  check(early === 0, `fall clock waits for the hero model (t=${early.toFixed(2)} while loading)`);
  check(startedAfterRelease, "fall starts once the model arrives");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/st_fall_running.png` });
  await ctx.close();
}

// 3. Reduced motion (OS setting): the gateway says so and offers the full cinematics.
{
  const ctx = await browser.newContext({ ...devices["Pixel 7"], reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  const note = page.getByText(/Reduced motion is on/);
  await note.waitFor({ timeout: 20000 }).catch(() => {});
  check(await note.isVisible(), "reduced-motion notice is shown");
  await page.screenshot({ path: `${out}/st_reduced_notice.png` });
  await page.getByRole("button", { name: /Play the full cinematics/ }).click();
  await page.waitForTimeout(800);
  check(!(await note.isVisible().catch(() => false)), "full cinematics can be switched back on");
  await ctx.close();
}

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
