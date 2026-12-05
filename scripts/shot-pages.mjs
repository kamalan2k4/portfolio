// Full-page screenshots of site pages. Usage: node scripts/shot-pages.mjs <baseUrl> <outDir> <path...>
import { chromium } from "@playwright/test";
const [base, out, ...paths] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  for (const p of paths) {
    await page.goto(`${base}/${p}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const name = `${tag}_${p.replace(/\W+/g, "_") || "home"}`;
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log("shot", name, await page.evaluate(() => document.body.scrollHeight));
  }
}
await browser.close();
