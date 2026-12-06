import { create } from "zustand";
import { accessToken, configured, readTokens, signIn, signOut as clearTokens } from "./auth";

/**
 * The visitor's own Spotify, inside the game: their account, search, their playlists, and a
 * Web Playback SDK device ("Kamalan's Universe") that plays in this tab with full control:
 * play/pause, next/previous, seek, volume, shuffle, repeat and queue. Spotify's rules: SDK
 * playback needs a Premium account, and while the app is in Spotify's development mode only
 * users added to it in the developer dashboard can sign in.
 */

export type SpTrack = { uri: string; id: string; name: string; artists: string; album: string; image: string | null; durationMs: number; explicit: boolean };
export type SpPlaylist = { uri: string; id: string; name: string; owner: string; image: string | null; tracks: number };

type Status = "unconfigured" | "signed-out" | "connecting" | "ready" | "premium-required" | "not-registered" | "error";

type SdkState = {
  paused: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat_mode: 0 | 1 | 2;
  track_window: {
    current_track: { uri: string; id: string; name: string; duration_ms: number; artists: { name: string }[]; album: { name: string; images: { url: string }[] } } | null;
    previous_tracks: unknown[];
    next_tracks: unknown[];
  };
  disallows?: Record<string, boolean>;
};
type SdkPlayer = {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (ev: string, cb: (d: never) => void) => void;
  togglePlay: () => Promise<void>;
  nextTrack: () => Promise<void>;
  previousTrack: () => Promise<void>;
  seek: (ms: number) => Promise<void>;
  setVolume: (v: number) => Promise<void>;
  activateElement: () => Promise<void>;
};
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume: number }) => SdkPlayer };
  }
}

type State = {
  status: Status;
  message: string;
  user: { name: string; image: string | null; product: string } | null;
  deviceId: string | null;
  track: SpTrack | null;
  paused: boolean;
  position: number;
  /** performance.now() when `position` was reported (the bar interpolates from it). */
  positionAt: number;
  duration: number;
  shuffle: boolean;
  repeat: 0 | 1 | 2;
  canNext: boolean;
  canPrev: boolean;
  volume: number;
};

export const useSpotify = create<State>()(() => ({
  status: configured() ? "signed-out" : "unconfigured",
  message: "",
  user: null,
  deviceId: null,
  track: null,
  paused: true,
  position: 0,
  positionAt: 0,
  duration: 0,
  shuffle: false,
  repeat: 0,
  canNext: false,
  canPrev: false,
  volume: 0.6,
}));
const set = (s: Partial<State>) => useSpotify.setState(s);

let player: SdkPlayer | null = null;

const API = "https://api.spotify.com/v1";

class SpotifyError extends Error {
  constructor(
    public status: number,
    public reason: string,
  ) {
    super(reason);
  }
}

/** A Web API call with the visitor's token; a 401 refreshes once. */
async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T | null> {
  const token = await accessToken();
  if (!token) {
    set({ status: "signed-out" });
    throw new SpotifyError(401, "signed-out");
  }
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  if (res.status === 401 && retry) {
    const t = readTokens();
    if (t) localStorage.setItem("ku.spotify.tokens", JSON.stringify({ ...t, expires: 0 }));
    return api(path, init, false);
  }
  if (res.status === 204 || res.status === 202) return null;
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { error?: { message?: string; reason?: string } } & T) : null;
  if (!res.ok) {
    const reason = body?.error?.reason ?? body?.error?.message ?? `HTTP ${res.status}`;
    // Development-mode apps refuse anyone not on the dashboard's user list.
    if (res.status === 403 && /not registered|developer dashboard/i.test(String(body?.error?.message ?? text))) {
      set({ status: "not-registered", message: "This Spotify account isn't on the app's allowed-users list yet (Spotify development mode)." });
    }
    throw new SpotifyError(res.status, reason);
  }
  return body as T;
}

type RawTrack = { uri: string; id: string; name: string; duration_ms: number; explicit: boolean; artists: { name: string }[]; album: { name: string; images: { url: string; width?: number }[] } };
const toTrack = (t: RawTrack): SpTrack => ({
  uri: t.uri,
  id: t.id,
  name: t.name,
  artists: t.artists.map((a) => a.name).join(", "),
  album: t.album?.name ?? "",
  image: t.album?.images?.at(-1)?.url ?? t.album?.images?.[0]?.url ?? null,
  durationMs: t.duration_ms,
  explicit: t.explicit,
});
type RawPlaylist = { uri: string; id: string; name: string; owner: { display_name?: string }; images: { url: string }[] | null; tracks?: { total: number }; items?: { total: number } };
const toPlaylist = (p: RawPlaylist): SpPlaylist => ({ uri: p.uri, id: p.id, name: p.name, owner: p.owner?.display_name ?? "", image: p.images?.at(-1)?.url ?? null, tracks: p.tracks?.total ?? p.items?.total ?? 0 });

function loadSdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    if (!document.querySelector("script[data-spotify-sdk]")) {
      const s = document.createElement("script");
      s.src = "https://sdk.scdn.co/spotify-player.js";
      s.async = true;
      s.dataset.spotifySdk = "";
      s.onerror = () => reject(new Error("sdk-load"));
      document.body.appendChild(s);
    }
  });
}

function onState(s: SdkState | null) {
  if (!s) return;
  const c = s.track_window.current_track;
  set({
    track: c
      ? { uri: c.uri, id: c.id, name: c.name, artists: c.artists.map((a) => a.name).join(", "), album: c.album.name, image: c.album.images.at(-1)?.url ?? c.album.images[0]?.url ?? null, durationMs: c.duration_ms, explicit: false }
      : null,
    paused: s.paused,
    position: s.position,
    positionAt: performance.now(),
    duration: s.duration,
    shuffle: s.shuffle,
    repeat: s.repeat_mode,
    canNext: s.track_window.next_tracks.length > 0 || !s.disallows?.skipping_next,
    canPrev: true,
  });
}

/** Starts the in-tab player device (Premium) after sign-in. */
async function startDevice() {
  await loadSdk();
  if (player) return;
  const p = new window.Spotify!.Player({
    name: "Kamalan's Universe",
    getOAuthToken: (cb) => void accessToken().then((t) => t && cb(t)),
    volume: useSpotify.getState().volume,
  });
  player = p;
  p.addListener("ready", (({ device_id }: { device_id: string }) => {
    set({ deviceId: device_id, status: "ready", message: "" });
    // Make this tab the active device (without interrupting anything until a song is picked).
    void api(`/me/player`, { method: "PUT", body: JSON.stringify({ device_ids: [device_id], play: false }) }).catch(() => {});
  }) as never);
  p.addListener("not_ready", (() => set({ deviceId: null })) as never);
  p.addListener("player_state_changed", onState as never);
  p.addListener("account_error", (() => set({ status: "premium-required", message: "Playing inside the game needs Spotify Premium (Spotify's rule for its web player)." })) as never);
  p.addListener("authentication_error", (({ message }: { message: string }) => set({ status: "error", message: `Spotify sign-in expired: ${message}. Connect again.` })) as never);
  p.addListener("initialization_error", (({ message }: { message: string }) => set({ status: "error", message: `This browser can't run Spotify's player (${message}).` })) as never);
  p.addListener("playback_error", (({ message }: { message: string }) => set({ message: `Playback error: ${message}` })) as never);
  await p.connect();
}

/** Restores a previous sign-in (no popup) when the player first opens. */
export async function restore() {
  if (!configured() || !readTokens() || player) return;
  await boot();
}

async function boot() {
  set({ status: "connecting", message: "" });
  try {
    const me = await api<{ display_name: string; images: { url: string }[]; product: string }>("/me");
    if (!me) return;
    set({ user: { name: me.display_name, image: me.images?.[0]?.url ?? null, product: me.product } });
    if (me.product !== "premium") {
      set({ status: "premium-required", message: "Playing inside the game needs Spotify Premium (Spotify's rule for its web player). Search still works." });
      return;
    }
    await startDevice();
  } catch (e) {
    const s = useSpotify.getState().status;
    if (s === "connecting") set({ status: e instanceof SpotifyError && e.status === 401 ? "signed-out" : "error", message: e instanceof SpotifyError && e.status === 401 ? "" : "Couldn't reach Spotify. Try again." });
  }
}

/** Sign in (popup) and start the player. Call from a click. */
export async function connect() {
  try {
    set({ status: "connecting", message: "" });
    await signIn();
    await boot();
  } catch (e) {
    const m = (e as Error).message;
    set({ status: "signed-out", message: m === "popup-blocked" ? "Your browser blocked the Spotify sign-in window. Allow pop-ups for this site and try again." : m === "closed" || m === "access_denied" ? "" : "Spotify sign-in didn't finish. Try again." });
  }
}

export function signOut() {
  player?.disconnect();
  player = null;
  clearTokens();
  set({ status: configured() ? "signed-out" : "unconfigured", user: null, deviceId: null, track: null, paused: true, message: "" });
}

export async function search(q: string): Promise<{ tracks: SpTrack[]; playlists: SpPlaylist[] }> {
  const d = await api<{ tracks?: { items: RawTrack[] }; playlists?: { items: (RawPlaylist | null)[] } }>(`/search?type=track,playlist&limit=12&q=${encodeURIComponent(q)}`);
  return { tracks: (d?.tracks?.items ?? []).filter(Boolean).map(toTrack), playlists: (d?.playlists?.items ?? []).filter((p): p is RawPlaylist => Boolean(p)).map(toPlaylist) };
}

export async function myPlaylists(): Promise<SpPlaylist[]> {
  const d = await api<{ items: RawPlaylist[] }>(`/me/playlists?limit=30`);
  return (d?.items ?? []).map(toPlaylist);
}

/** Plays tracks (optionally as a list starting at one) or a playlist/album on this tab's device. */
export async function play(opts: { uris?: string[]; context?: string; offset?: string }) {
  const { deviceId } = useSpotify.getState();
  if (!deviceId) throw new Error("no-device");
  // Browsers need a user gesture to start audio; this is called from one.
  await player?.activateElement().catch(() => {});
  const body: Record<string, unknown> = {};
  if (opts.context) body.context_uri = opts.context;
  if (opts.uris) body.uris = opts.uris;
  if (opts.offset) body.offset = { uri: opts.offset };
  await api(`/me/player/play?device_id=${deviceId}`, { method: "PUT", body: JSON.stringify(body) });
}

export const toggle = () => player?.togglePlay();
export const next = () => player?.nextTrack();
export const previous = () => player?.previousTrack();
export function seek(ms: number) {
  set({ position: ms, positionAt: performance.now() });
  return player?.seek(Math.max(0, Math.round(ms)));
}
export function setVolume(v: number) {
  set({ volume: v });
  return player?.setVolume(v);
}
export async function queue(uri: string) {
  const { deviceId } = useSpotify.getState();
  await api(`/me/player/queue?uri=${encodeURIComponent(uri)}${deviceId ? `&device_id=${deviceId}` : ""}`, { method: "POST" });
}
export async function setShuffle(on: boolean) {
  set({ shuffle: on });
  await api(`/me/player/shuffle?state=${on}`, { method: "PUT" });
}
export async function cycleRepeat() {
  const r = ((useSpotify.getState().repeat + 1) % 3) as 0 | 1 | 2;
  set({ repeat: r });
  await api(`/me/player/repeat?state=${["off", "context", "track"][r]}`, { method: "PUT" });
}

/** Current position, interpolated between the SDK's reports while playing. */
export function livePosition() {
  const s = useSpotify.getState();
  if (s.paused) return s.position;
  return Math.min(s.duration, s.position + (performance.now() - s.positionAt));
}
