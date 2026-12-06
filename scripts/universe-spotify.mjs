// In-game Spotify, against mocked Spotify endpoints and a fake Web Playback SDK (no real account
// is used): connect through the sign-in popup (it closes itself; the game page never navigates),
// PKCE token exchange, the visitor's playlists, search, play a song, pause, next, previous, seek,
// shuffle, repeat, queue, volume, the closed-panel mini player, a reload restoring the sign-in
// without a popup, log out, and a free account getting the Premium notice and preview mode.
// The dev server must have NEXT_PUBLIC_SPOTIFY_CLIENT_ID set (any value).
// Usage: node scripts/universe-spotify.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--autoplay-policy=no-user-gesture-required"] });
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

const calls = [];
let product = "premium";
const TRACKS = [
  { uri: "spotify:track:aaa111aaa111", id: "aaa111aaa111", name: "Night Drive", duration_ms: 201000, explicit: false, artists: [{ name: "Test Artist" }], album: { name: "Album A", images: [] } },
  { uri: "spotify:track:bbb222bbb222", id: "bbb222bbb222", name: "City Lights", duration_ms: 185000, explicit: true, artists: [{ name: "Other Artist" }], album: { name: "Album B", images: [] } },
];
const PLAYLISTS = [{ uri: "spotify:playlist:ppp111", id: "ppp111", name: "My Swing Mix", owner: { display_name: "Test Listener" }, images: [], tracks: { total: 42 } }];

// A stand-in for Spotify's Web Playback SDK: same API surface, driven by the test.
const FAKE_SDK = `
window.__fakeSp = { calls: [], player: null };
class Player {
  constructor(o) { this.o = o; this.l = {}; this.state = null; window.__fakeSp.player = this; }
  addListener(ev, cb) { (this.l[ev] ||= []).push(cb); return true; }
  emit(ev, d) { (this.l[ev] || []).forEach((cb) => cb(d)); }
  connect() { setTimeout(() => this.emit("ready", { device_id: "fake-device" }), 50); return Promise.resolve(true); }
  disconnect() { window.__fakeSp.calls.push("disconnect"); }
  activateElement() { return Promise.resolve(); }
  push(s) { this.state = s; this.emit("player_state_changed", s); }
  togglePlay() { window.__fakeSp.calls.push("toggle"); if (this.state) this.push({ ...this.state, paused: !this.state.paused }); return Promise.resolve(); }
  nextTrack() { window.__fakeSp.calls.push("next"); return Promise.resolve(); }
  previousTrack() { window.__fakeSp.calls.push("previous"); return Promise.resolve(); }
  seek(ms) { window.__fakeSp.calls.push("seek:" + ms); if (this.state) this.push({ ...this.state, position: ms }); return Promise.resolve(); }
  setVolume(v) { window.__fakeSp.calls.push("volume:" + v); return Promise.resolve(); }
}
window.Spotify = { Player };
setTimeout(() => window.onSpotifyWebPlaybackSDKReady && window.onSpotifyWebPlaybackSDKReady(), 0);
`;

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.route("https://sdk.scdn.co/spotify-player.js", (r) => r.fulfill({ contentType: "application/javascript", body: FAKE_SDK }));
await ctx.route("https://accounts.spotify.com/authorize**", (r) => {
  const u = new URL(r.request().url());
  calls.push({ auth: Object.fromEntries(u.searchParams) });
  r.fulfill({ status: 302, headers: { Location: `${u.searchParams.get("redirect_uri")}?code=test-code&state=${u.searchParams.get("state")}` } });
});
await ctx.route("https://accounts.spotify.com/api/token", (r) => {
  calls.push({ token: Object.fromEntries(new URLSearchParams(r.request().postData() ?? "")) });
  r.fulfill({ contentType: "application/json", body: JSON.stringify({ access_token: "test-access", refresh_token: "test-refresh", expires_in: 3600 }) });
});
await ctx.route("https://api.spotify.com/v1/**", (r) => {
  const req = r.request();
  const u = new URL(req.url());
  const path = u.pathname.replace("/v1", "");
  calls.push({ api: `${req.method()} ${path}${u.search}`, body: req.postData(), auth: req.headers().authorization });
  const json = (o) => r.fulfill({ contentType: "application/json", body: JSON.stringify(o) });
  if (path === "/me") return json({ display_name: "Test Listener", images: [], product });
  if (path === "/me/playlists") return json({ items: PLAYLISTS });
  if (path === "/search") return json({ tracks: { items: TRACKS }, playlists: { items: [...PLAYLISTS, null] } });
  return r.fulfill({ status: 204, body: "" });
});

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
await page.waitForTimeout(800);
const gameUrl = page.url();
const panel = page.getByRole("region", { name: "Music player" });

await page.getByRole("button", { name: /Music/ }).first().click();
check(await panel.getByRole("button", { name: "Connect Spotify" }).isVisible(), "panel offers Connect Spotify");
await page.screenshot({ path: `${out}/sp1_connect.png` });

// Connect: the popup goes through Spotify's (mocked) sign-in and closes itself.
const popupP = page.waitForEvent("popup");
await panel.getByRole("button", { name: "Connect Spotify" }).click();
const popup = await popupP;
await popup.waitForEvent("close", { timeout: 10000 }).catch(() => {});
check(popup.isClosed(), "the sign-in popup closed itself");
await page.waitForFunction(() => document.querySelector('[aria-label="Music player"]')?.textContent?.includes("Test Listener"), null, { timeout: 8000 }).catch(() => {});
const auth = calls.find((c) => c.auth)?.auth ?? {};
const token = calls.find((c) => c.token)?.token ?? {};
check(auth.code_challenge_method === "S256" && auth.response_type === "code" && /streaming/.test(auth.scope) && auth.redirect_uri.endsWith("/spotify-callback"), "authorize: PKCE (S256), streaming scope, callback redirect");
check(token.grant_type === "authorization_code" && token.code === "test-code" && token.code_verifier?.length >= 43 && !token.client_secret, "token exchange with the code verifier and no secret");
check(page.url() === gameUrl, "the game page never navigated away");
check((await panel.textContent()).includes("Test Listener's Spotify"), "signed in: the panel shows the account");
await page.waitForTimeout(800);
check(calls.some((c) => c.api === "PUT /me/player" && c.body?.includes("fake-device")), "the game tab becomes the Spotify device");
check((await panel.textContent()).includes("My Swing Mix"), "the visitor's playlists are listed");
await page.screenshot({ path: `${out}/sp2_signed_in.png` });

// Search and play.
await panel.getByRole("searchbox").fill("night");
await panel.getByRole("list", { name: "Songs" }).waitFor({ timeout: 5000 });
await page.waitForTimeout(300);
check((await panel.getByRole("list", { name: "Songs" }).textContent()).includes("Night Drive"), "search shows songs");
await page.screenshot({ path: `${out}/sp3_search.png` });
await panel.getByRole("button", { name: /^Night Drive/ }).click();
await page.waitForTimeout(300);
const playCall = calls.find((c) => c.api?.startsWith("PUT /me/player/play"));
check(playCall && playCall.api.includes("device_id=fake-device") && playCall.body.includes("aaa111aaa111") && playCall.body.includes("bbb222bbb222"), "picking a song plays it on the in-game device (with the rest of the results after it)");
// The SDK reports it playing.
await page.evaluate((t) => window.__fakeSp.player.push({ paused: false, position: 1000, duration: t.duration_ms, shuffle: false, repeat_mode: 0, track_window: { current_track: t, previous_tracks: [], next_tracks: [{}] } }), TRACKS[0]);
await page.waitForTimeout(400);
const np = page.locator('[aria-label="Now playing"]').last();
check((await np.textContent()).includes("Night Drive"), "now playing shows the song");
await np.getByRole("button", { name: "Pause" }).click();
await np.getByRole("button", { name: "Next song" }).click();
await np.getByRole("button", { name: "Previous song" }).click();
const bar = np.getByRole("slider", { name: "Seek" });
await bar.focus();
await page.evaluate(() => {
  const el = document.querySelector('input[aria-label="Seek"]');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(el, "60000");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
});
await np.getByRole("button", { name: "Shuffle" }).click();
await np.getByRole("button", { name: /Repeat/ }).click();
await panel.getByRole("button", { name: "Add City Lights to queue" }).click();
await page.waitForTimeout(400);
const sdk = await page.evaluate(() => window.__fakeSp.calls);
check(sdk.includes("toggle") && sdk.includes("next") && sdk.includes("previous"), `pause / next / previous reach the player (${sdk.join(", ")})`);
check(sdk.some((c) => c.startsWith("seek:6")), "seek reaches the player");
check(calls.some((c) => c.api === "PUT /me/player/shuffle?state=true") && calls.some((c) => c.api === "PUT /me/player/repeat?state=context"), "shuffle and repeat");
check(calls.some((c) => c.api?.startsWith("POST /me/player/queue") && c.api.includes("bbb222bbb222")), "add to queue");
check(calls.filter((c) => c.api).every((c) => c.auth === "Bearer test-access"), "every API call carries the visitor's token");
await page.screenshot({ path: `${out}/sp4_playing.png` });

// Closed panel: the mini player keeps control.
await panel.getByRole("button", { name: /Close/ }).click();
const mini = page.locator('[aria-label="Now playing"]').first();
check((await mini.textContent()).includes("Night Drive") && (await mini.getByRole("button", { name: "Next song" }).isVisible()), "closed: the mini player shows the song with controls");
await page.screenshot({ path: `${out}/sp5_mini.png` });

// Reload: signed in again without a popup.
let popups = 0;
page.on("popup", () => popups++);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__hero, null, { timeout: 240000 });
for (let i = 0; i < 120; i++) {
  if (await page.evaluate(() => window.__hero?.game.getState().suitUi === "choice")) break;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
}
await page.getByRole("button", { name: /Explore as Human/ }).click();
await page.getByRole("button", { name: /Music/ }).first().click();
await page.waitForTimeout(1500);
check((await panel.textContent()).includes("Test Listener's Spotify") && popups === 0, "after a reload: still connected, no popup");

// Log out.
await panel.getByRole("button", { name: "Log out" }).click();
check(await panel.getByRole("button", { name: "Connect Spotify" }).isVisible(), "log out: back to Connect Spotify");

// A free account: the Premium notice, search still works, mass playlist on offer.
product = "free";
const popup2P = page.waitForEvent("popup");
await panel.getByRole("button", { name: "Connect Spotify" }).click();
await (await popup2P).waitForEvent("close", { timeout: 10000 }).catch(() => {});
await page.waitForTimeout(800);
const txt = await panel.textContent();
check(/Premium/.test(txt) && (await panel.getByRole("button", { name: "Switch to the mass playlist" }).isVisible()), "free account: Premium notice and the mass playlist offered");
await page.screenshot({ path: `${out}/sp6_free.png` });

await browser.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
