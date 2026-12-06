"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Preview mode (no Spotify sign-in): type a song, pick it, and it plays while you explore.
 * Used when the Spotify app isn't configured, or the visitor chooses it (or has no Premium).
 * Search runs through /api/spotify/search; playback uses Spotify's embed (iFrame API), which
 * stays mounted off-screen when the panel closes, so the music keeps playing.
 * Signed in to Spotify in this browser → full tracks; otherwise Spotify's 30-second previews.
 */

const KEY = "kcs-spotify";
/** Spotify's "Today's Top Hits": what the player shows before anything is picked. */
const DEFAULT_URI = "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M";

type Track = { id: string; name: string; artists: string; album: string; explicit: boolean; image: string | null };
type Controller = {
  loadUri: (uri: string) => void;
  play: () => void;
  togglePlay: () => void;
  pause: () => void;
  addListener: (ev: string, cb: (e: { data: { isPaused?: boolean; isBuffering?: boolean } }) => void) => void;
  destroy: () => void;
};
type IFrameAPI = { createController: (el: HTMLElement, opts: { uri: string; width: string; height: number }, cb: (c: Controller) => void) => void };
declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameAPI) => void;
    __spotifyApi?: IFrameAPI;
  }
}

/** open.spotify.com/{type}/{id} (with or without /intl-xx/) or spotify:{type}:{id}. */
export function parseSpotify(input: string): { type: string; id: string } | null {
  const s = input.trim();
  const url = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|track|artist|episode|show)\/([A-Za-z0-9]{10,})/);
  if (url) return { type: url[1], id: url[2] };
  const uri = s.match(/^spotify:(playlist|album|track|artist|episode|show):([A-Za-z0-9]{10,})$/);
  return uri ? { type: uri[1], id: uri[2] } : null;
}

function loadApi(): Promise<IFrameAPI> {
  if (window.__spotifyApi) return Promise.resolve(window.__spotifyApi);
  return new Promise((resolve) => {
    const prev = window.onSpotifyIframeApiReady;
    window.onSpotifyIframeApiReady = (api) => {
      window.__spotifyApi = api;
      prev?.(api);
      resolve(api);
    };
    if (!document.querySelector("script[data-spotify-iframe-api]")) {
      const s = document.createElement("script");
      s.src = "https://open.spotify.com/embed/iframe-api/v1";
      s.async = true;
      s.dataset.spotifyIframeApi = "";
      document.body.appendChild(s);
    }
  });
}

type Saved = { uri: string; title: string };
function readSaved(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    if (raw.startsWith("{")) return JSON.parse(raw) as Saved;
    // Older format: a bare Spotify link.
    const p = parseSpotify(raw);
    return p ? { uri: `spotify:${p.type}:${p.id}`, title: "Your pick" } : null;
  } catch {
    return null;
  }
}

export function PreviewPlayer({ visible, onConnect }: { visible: boolean; onConnect?: () => void }) {
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [hint, setHint] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "empty" | "unavailable" | "error">("idle");
  const [now, setNow] = useState<Saved | null>(null);
  const [paused, setPaused] = useState(true);
  /** A song was picked and we're waiting for it to actually play before closing the panel. */
  const [awaiting, setAwaitingState] = useState<"no" | "starting" | "tap">("no");
  const awaitingRef = useRef<"no" | "starting" | "tap">("no");
  const setAwaiting = (v: "no" | "starting" | "tap") => {
    awaitingRef.current = v;
    setAwaitingState(v);
  };
  const tapTimer = useRef(0);
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controller | null>(null);
  const pending = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(id);
  }, []);

  // Create the embed once, the first time the panel opens.
  useEffect(() => {
    if (!started || ctl.current || !host.current) return;
    let cancelled = false;
    const saved = readSaved();
    loadApi().then((api) => {
      if (cancelled || !host.current) return;
      const el = document.createElement("div");
      host.current.appendChild(el);
      // A song picked before the embed existed goes straight in.
      const first = pending.current ?? saved?.uri ?? DEFAULT_URI;
      api.createController(el, { uri: first, width: "100%", height: 152 }, (c) => {
        ctl.current = c;
        // Picked while the embed was being built: switch to it.
        if (pending.current && pending.current !== first) c.loadUri(pending.current);
        // Spotify reports playback only once something is really playing (or stops).
        c.addListener("playback_update", (e) => {
          if (typeof e.data.isPaused !== "boolean") return;
          setPaused(e.data.isPaused);
          if (!e.data.isPaused && !e.data.isBuffering) {
            // It's playing: the picker's job is done.
            clearTimeout(tapTimer.current);
            if (awaitingRef.current !== "no") setOpen(false);
            awaitingRef.current = "no";
            setAwaitingState("no");
          }
        });
        c.addListener("ready", () => {
          if (!pending.current) return;
          pending.current = null;
          c.play();
        });
      });
      if (saved && !pending.current) setNow(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [started]);

  useEffect(() => () => ctl.current?.destroy(), []);

  // Debounced search as you type.
  const timer = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const search = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    abort.current?.abort();
    const q = value.trim();
    // A pasted Spotify link plays straight away.
    const link = parseSpotify(q);
    if (link) {
      playRef.current?.({ uri: `spotify:${link.type}:${link.id}`, title: "Your link" });
      return;
    }
    if (q.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const ac = new AbortController();
    abort.current = ac;
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(q)}`, { signal: ac.signal });
        if (res.status === 503) return setStatus("unavailable");
        if (!res.ok) return setStatus("error");
        const d = (await res.json()) as { tracks: Track[] };
        setResults(d.tracks);
        setStatus(d.tracks.length ? "idle" : "empty");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setStatus("error");
      }
    }, 300);
  };

  const play = useCallback((pick: Saved) => {
    setNow(pick);
    try {
      localStorage.setItem(KEY, JSON.stringify(pick));
    } catch {
      // Storage blocked: it plays for this visit only.
    }
    pending.current = pick.uri;
    const c = ctl.current;
    if (c) {
      c.loadUri(pick.uri);
      // Some embeds don't fire "ready" again after loadUri; ask to play anyway.
      window.setTimeout(() => {
        if (pending.current === pick.uri) {
          pending.current = null;
          c.play();
        }
      }, 900);
    }
    clearTimeout(timer.current);
    abort.current?.abort();
    setQuery("");
    setResults([]);
    setStatus("idle");
    // Close as soon as it plays. If the browser blocks starting audio from here (some do
    // until you've pressed play inside Spotify's player once), ask for one tap on ▶.
    setAwaiting("starting");
    clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      if (awaitingRef.current === "starting") setAwaiting("tap");
    }, 2200);
  }, []);

  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  }, [play]);

  // The trailer plays silent: it asks the music to stop.
  useEffect(() => {
    const quiet = () => ctl.current?.pause();
    window.addEventListener("ku:silence", quiet);
    return () => window.removeEventListener("ku:silence", quiet);
  }, []);

  const toggle = () => {
    setStarted(true);
    setOpen((o) => !o);
    setAwaiting("no");
    setHint(false);
  };

  useEffect(() => {
    if (open) window.setTimeout(() => input.current?.focus(), 50);
  }, [open]);

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const link = parseSpotify(query);
    if (link) play({ uri: `spotify:${link.type}:${link.id}`, title: "Your link" });
    else if (results[0]) play({ uri: `spotify:track:${results[0].id}`, title: `${results[0].name} · ${results[0].artists}` });
  };

  const show = visible && open;
  return (
    <div className={`pointer-events-none absolute top-[4.1rem] right-3 flex flex-col items-end gap-2 sm:top-[4.6rem] sm:right-6 ${visible ? "" : "invisible"}`}>
      <div className="pointer-events-auto flex items-center gap-2">
        {now && !open && (
          <div className="flex max-w-[13rem] items-center gap-1.5 rounded-full border border-white/10 bg-black/55 py-1 pr-3 pl-1 text-xs backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                const c = ctl.current;
                if (!c) return;
                c.togglePlay();
                // If nothing happens (audio blocked), open the player so one tap on ▶ starts it.
                if (paused) {
                  setAwaiting("starting");
                  clearTimeout(tapTimer.current);
                  tapTimer.current = window.setTimeout(() => {
                    if (awaitingRef.current !== "starting") return;
                    setOpen(true);
                    setAwaiting("tap");
                  }, 1500);
                }
              }}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/90 text-black"
              aria-label={paused ? "Play music" : "Pause music"}
            >
              {paused ? "▶" : "❚❚"}
            </button>
            <span className="truncate text-white/85" title={now.title}>
              {now.title}
            </span>
          </div>
        )}
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls="music-panel" className="btn btn-ghost min-h-10 gap-2 bg-black/50 px-3 text-sm backdrop-blur-md" title="Play your own music">
          <span aria-hidden>♪</span>
          <span className="hidden sm:inline">Music</span>
          <span className="sr-only sm:hidden">Music</span>
        </button>
      </div>

      {hint && !open && !now && (
        <p role="status" className="max-w-[15rem] rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-left text-xs text-white/85 backdrop-blur-md">
          🎧 Enjoy the city with your favourite music. Tap <b>Music</b> and type a song.
        </p>
      )}

      {started && (
        <section
          id="music-panel"
          aria-label="Music player"
          className={`w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-black/85 p-3 text-left shadow-2xl backdrop-blur-md ${show ? "pointer-events-auto" : "pointer-events-none fixed -left-[9999px]"}`}
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Your soundtrack</p>
            <button type="button" onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close (music keeps playing)">
              ×
            </button>
          </div>

          <form onSubmit={submitLink} role="search">
            <label className="sr-only" htmlFor="song-search">
              Paste a Spotify link or search for a song
            </label>
            <input
              ref={input}
              id="song-search"
              type="search"
              autoComplete="off"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") setOpen(false);
              }}
              placeholder="Paste a Spotify link, or type a song…"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 outline-none focus:border-white/40"
            />
          </form>

          {(results.length > 0 || status !== "idle") && (
            <ul className="mt-2 max-h-[min(16rem,40vh)] overflow-y-auto overscroll-contain" aria-label="Songs" aria-busy={status === "loading"}>
              {results.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => play({ uri: `spotify:track:${t.id}`, title: `${t.name} · ${t.artists}` })}
                    className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-white/10 focus-visible:bg-white/10"
                  >
                    {t.image ? (
                      // Tiny remote album covers; next/image would need Spotify's CDN whitelisted for no gain.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.image} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded" loading="lazy" />
                    ) : (
                      <span className="h-10 w-10 shrink-0 rounded bg-white/10" />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-white">
                        {t.name}
                        {t.explicit && <span className="ml-1.5 rounded bg-white/20 px-1 text-[10px] text-white/80">E</span>}
                      </span>
                      <span className="block truncate text-xs text-white/55">{t.artists}</span>
                    </span>
                  </button>
                </li>
              ))}
              {status === "loading" && results.length === 0 && <li className="px-2 py-3 text-xs text-white/50">Searching…</li>}
              {status === "empty" && <li className="px-2 py-3 text-xs text-white/50">No songs found. Try another name.</li>}
              {status === "unavailable" && <li className="px-2 py-3 text-xs text-amber">Song search isn&apos;t switched on. Paste a Spotify song, album or playlist link (Share → Copy link in Spotify).</li>}
              {status === "error" && <li className="px-2 py-3 text-xs text-amber">Search failed. Try again in a moment.</li>}
            </ul>
          )}

          {awaiting === "tap" && (
            <p role="status" className="mt-3 rounded-lg bg-aqua/15 px-3 py-2 text-xs text-white">
              Tap <b>▶</b> on the player below to start. This panel closes by itself and the music keeps playing.
            </p>
          )}
          {awaiting === "starting" && <p className="mt-3 text-xs text-white/55">Starting your song…</p>}
          <p className="mt-3 mb-1.5 text-[11px] tracking-wide text-white/45 uppercase">Now playing</p>
          {/* The Spotify embed lives here; React never renders children into it. */}
          <div ref={host} className={`min-h-[152px] overflow-hidden rounded-xl [&_iframe]:rounded-xl ${awaiting === "tap" ? "ring-2 ring-aqua" : ""}`} />
          <p className="mt-1.5 text-[11px] text-white/45">Preview mode: Spotify&apos;s own player, so its buttons may open Spotify. Signed in to Spotify in this browser? Full songs. Otherwise 30-second previews.</p>
          {onConnect && (
            <button type="button" onClick={onConnect} className="mt-2 w-full rounded-xl bg-[#1ed760] px-3 py-2 text-sm font-bold text-black hover:brightness-110">
              Connect your Spotify instead
            </button>
          )}
        </section>
      )}
    </div>
  );
}
