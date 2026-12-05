// Gets a play-test into the city's hero select: opens /#explore, skips the fall and the
// landing, then opens the select screen (the story entry starts as the human, without it).
export async function enterToSelect(page) {
  const base = new URL(page.url()).origin;
  await page.goto(base + "/#explore", { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__fall, null, { timeout: 120000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__hero && window.__hero.game.getState().phase === "landing", null, { timeout: 180000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__hero.game.getState().phase === "play", null, { timeout: 30000 });
  await page.evaluate(() => window.__hero.game.getState().setPhase("select"));
}
