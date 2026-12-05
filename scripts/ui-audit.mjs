// UI audit across screen sizes: the gateway after the intro.
// Flags elements overlapping the ENTER button and clickable elements without a pointer cursor.
// Usage: node scripts/ui-audit.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const SIZES = [[1366, 657], [1280, 720], [1440, 900], [1920, 1080], [1024, 768], [768, 1024], [390, 844], [360, 640], [844, 390]];
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"] });
for (const [w, h] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(base + "/", { waitUntil: "networkidle" });
  const skip = page.getByRole("button", { name: /Skip intro/ });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/ui_gate_${w}x${h}.png` });
  const report = await page.evaluate(() => {
    const r = (el) => el.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const gate = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("ENTER THE UNIVERSE"));
    const issues = [];
    if (gate) {
      const g = r(gate);
      for (const el of document.querySelectorAll("main p, main h1, main nav, main footer button, main header")) {
        if (el.contains(gate) || getComputedStyle(el).opacity === "0") continue;
        const b = r(el);
        if (b.width && hit(g, b)) issues.push(`ENTER overlaps <${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 40)}"`);
      }
      if (g.bottom > innerHeight || g.top < 0) issues.push("ENTER off screen");
    }
    for (const el of document.querySelectorAll("button, a[href], [role=radio], summary")) {
      const b = r(el);
      if (b.width && getComputedStyle(el).cursor !== "pointer" && !el.disabled) issues.push(`no pointer: ${el.tagName} "${el.textContent.trim().slice(0, 30)}"`);
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) issues.push(`horizontal overflow ${document.documentElement.scrollWidth}`);
    return issues;
  });
  console.log(`${w}x${h} gate:`, report.length ? report.join(" | ") : "ok");
  await ctx.close();
}
await browser.close();
