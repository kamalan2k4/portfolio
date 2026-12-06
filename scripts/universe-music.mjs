// Music player: type a song, pick a result; the panel closes once the song is playing and the
// music keeps going. Where the browser blocks starting audio from the page, the panel asks for
// one tap on Spotify's ▶ instead. Results are mocked unless "live" is passed (needs Spotify keys).
// Then pasting a Spotify link plays it straight away.
// Usage: node scripts/universe-music.mjs <baseUrl> <outDir> [live] [autoplay]
import { chromium } from "@playwright/test";
const [base, out, ...flags] = process.argv.slice(2);
const live = flags.includes("live");
const args = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
if (flags.includes("autoplay")) args.push("--autoplay-policy=no-user-gesture-required");
const browser = await chromium.launch({ channel: "chrome", args });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 657 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
if (!live) {
  await page.route("**/api/spotify/search**", (r) =>
    r.fulfill({ json: { tracks: [{ id: "4uLU6hMCjMI75M1A2tKUQC", name: "Never Gonna Give You Up", artists: "Rick Astley", album: "Whenever You Need Somebody", explicit: false, image: null }] } }),
  );
}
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
  window.__last = null;
  window.addEventListener("message", (e) => {
    if (String(e.origin).includes("spotify") && e.data?.type === "playback_update") window.__last = e.data.payload;
  });
});
await page.getByRole("button", { name: /Music/ }).first().click();
await page.waitForTimeout(500);
await page.keyboard.type(live ? "blinding lights" : "never gonna", { delay: 40 });
await page.waitForSelector("#music-panel ul button", { timeout: 15000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/mu_results.png` });
const first = page.locator("#music-panel ul button").first();
console.log("picking:", (await first.innerText()).replace(/\n/g, " · "));
await first.click();
await page.waitForTimeout(5000);
const panelOpen = await page.locator("#music-panel").evaluate((el) => !el.className.includes("-left-[9999px]"));
const tap = await page.getByText(/Tap ▶ on the player/).isVisible().catch(() => false);
console.log("panel open:", panelOpen, "| tap prompt:", tap);
console.log("chip:", await page.locator("button[aria-label='Pause music'], button[aria-label='Play music']").first().getAttribute("aria-label").catch(() => "none"));
await page.screenshot({ path: `${out}/mu_after_pick${flags.includes("autoplay") ? "_autoplay" : ""}.png` });
await page.waitForTimeout(8000);
const last = await page.evaluate(() => window.__last);
console.log("8 s after closing:", last ? `isPaused=${last.isPaused} position=${(last.position / 1000).toFixed(1)}s` : "no playback");

// Paste a Spotify link: it loads into the player at once (no Enter, no search needed).
await page.getByRole("button", { name: /Music/ }).first().click();
await page.waitForTimeout(500);
await page.locator("#song-search").fill("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc");
await page.waitForTimeout(4000);
const src = await page.locator("#music-panel iframe").first().getAttribute("src");
console.log(/37i9dQZF1DXcBWIGoYBM5M/.test(src ?? "") ? "PASS pasted link plays" : `FAIL pasted link: ${src}`);
await page.screenshot({ path: `${out}/mu_pasted.png` });
await browser.close();
