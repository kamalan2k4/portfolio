/**
 * Spotify sign-in for the in-game player: Authorization Code with PKCE, entirely in the browser
 * (no client secret). Spotify's sign-in page can't be framed, so it opens in a small popup that
 * closes itself once you've approved; the game never navigates away. Tokens are kept in this
 * browser's localStorage and refreshed silently, so it's a one-time step.
 *
 * Needs NEXT_PUBLIC_SPOTIFY_CLIENT_ID, and `<origin>/spotify-callback` registered as a redirect
 * URI on that app in the Spotify developer dashboard.
 */

export const CLIENT_ID = process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID ?? "";
export const SCOPES = ["streaming", "user-read-email", "user-read-private", "user-read-playback-state", "user-modify-playback-state", "playlist-read-private", "user-library-read"];

const TOKENS = "ku.spotify.tokens";
const VERIFIER = "ku.spotify.pkce";

export type Tokens = { access: string; refresh: string; expires: number };

export const configured = () => CLIENT_ID.length > 0;
export const redirectUri = () => `${window.location.origin}/spotify-callback`;

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(n = 64) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return b64url(bytes).slice(0, n);
}

async function challengeOf(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

export function readTokens(): Tokens | null {
  try {
    const raw = localStorage.getItem(TOKENS);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

function saveTokens(t: Tokens | null) {
  try {
    if (t) localStorage.setItem(TOKENS, JSON.stringify(t));
    else localStorage.removeItem(TOKENS);
  } catch {
    // Storage blocked: signed in for this visit only.
  }
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...body }),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const d = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  const prev = readTokens();
  const t = { access: d.access_token, refresh: d.refresh_token ?? prev?.refresh ?? "", expires: Date.now() + d.expires_in * 1000 };
  saveTokens(t);
  return t;
}

let refreshing: Promise<Tokens> | null = null;

/** A valid access token (refreshed when close to expiry), or null when signed out. */
export async function accessToken(): Promise<string | null> {
  const t = readTokens();
  if (!t) return null;
  if (t.expires > Date.now() + 60_000) return t.access;
  if (!t.refresh) return null;
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => (refreshing = null));
  try {
    return (await refreshing).access;
  } catch {
    saveTokens(null);
    return null;
  }
}

export function signOut() {
  saveTokens(null);
}

/**
 * Opens Spotify's sign-in in a popup and resolves once it's approved (the callback page posts
 * the code back and closes). Must be called from a click.
 */
export async function signIn(): Promise<void> {
  if (!configured()) throw new Error("not-configured");
  // The popup opens synchronously (inside the click) so it isn't blocked; the URL follows.
  const w = 480;
  const h = 720;
  const left = window.screenX + Math.max(0, (window.outerWidth - w) / 2);
  const top = window.screenY + Math.max(0, (window.outerHeight - h) / 2);
  const popup = window.open("about:blank", "spotify-login", `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  if (!popup) throw new Error("popup-blocked");
  const verifier = randomString(64);
  const state = randomString(16);
  sessionStorage.setItem(VERIFIER, JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: redirectUri(),
    code_challenge_method: "S256",
    code_challenge: await challengeOf(verifier),
    scope: SCOPES.join(" "),
    state,
  });
  popup.location.href = `https://accounts.spotify.com/authorize?${params}`;

  const result = await new Promise<{ code?: string; state?: string; error?: string }>((resolve) => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "spotify-auth") return;
      cleanup();
      resolve(e.data);
    };
    const poll = window.setInterval(() => {
      if (popup.closed) {
        cleanup();
        resolve({ error: "closed" });
      }
    }, 500);
    const cleanup = () => {
      window.removeEventListener("message", onMsg);
      clearInterval(poll);
    };
    window.addEventListener("message", onMsg);
  });
  if (result.error) throw new Error(result.error);
  const saved = JSON.parse(sessionStorage.getItem(VERIFIER) ?? "{}") as { verifier?: string; state?: string };
  sessionStorage.removeItem(VERIFIER);
  if (!result.code || result.state !== saved.state || !saved.verifier) throw new Error("state-mismatch");
  await tokenRequest({ grant_type: "authorization_code", code: result.code, redirect_uri: redirectUri(), code_verifier: saved.verifier });
}
