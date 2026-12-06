"use client";

import { useEffect, useRef, useState } from "react";
import { configured } from "@/lib/spotify/auth";
import { connect, cycleRepeat, livePosition, myPlaylists, next, play, previous, queue, restore, search, seek, setShuffle, setVolume, signOut, type SpPlaylist, type SpTrack, toggle, useSpotify } from "@/lib/spotify/player";
import { MassPlayer } from "./MassPlayer";

/**
 * The in-game music player. With the Spotify app configured, visitors connect their own
 * Spotify (a one-time sign-in in a small popup that closes itself) and everything happens in
 * this panel: search, their playlists, play, pause, next, previous, seek, volume, shuffle,
 * repeat and queue, with the music playing in this tab (Spotify's Web Playback SDK). Without
 * the app, or by choice, it's the curated mass & swag playlist (YouTube embed, no sign-in).
 */
export function MusicPlayer({ visible }: { visible: boolean }) {
  const [preview, setPreview] = useState(false);
  if (!configured() || preview) return <MassPlayer visible={visible} onSpotify={configured() ? () => setPreview(false) : undefined} />;
  return <SpotifyPlayer visible={visible} onPreview={() => setPreview(true)} />;
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Cover({ src, size = 40 }: { src: string | null; size?: number }) {
  return src ? (
    // Small remote album art; next/image would need Spotify's CDN whitelisted for no gain.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded object-cover" style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <span className="shrink-0 rounded bg-white/10" style={{ width: size, height: size }} />
  );
}

const iconBtn = "grid h-9 w-9 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-35";

function SpotifyPlayer({ visible, onPreview }: { visible: boolean; onPreview: () => void }) {
  const sp = useSpotify();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"songs" | "playlists">("songs");
  const [found, setFound] = useState<{ tracks: SpTrack[]; playlists: SpPlaylist[] } | null>(null);
  const [lists, setLists] = useState<SpPlaylist[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const seq = useRef(0);

  useEffect(() => {
    const id = window.setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(id);
  }, []);
  // A previous sign-in comes back on its own (no popup).
  useEffect(() => {
    void restore();
  }, []);
  const signedIn = sp.status === "ready" || sp.status === "premium-required";
  useEffect(() => {
    if (open && signedIn && !lists) myPlaylists().then(setLists, () => setLists([]));
  }, [open, signedIn, lists]);
  useEffect(() => {
    if (open && signedIn) window.setTimeout(() => input.current?.focus(), 50);
  }, [open, signedIn]);

  const onSearch = (v: string) => {
    setQuery(v);
    clearTimeout(timer.current);
    const q = v.trim();
    if (q.length < 2) {
      setFound(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    const id = ++seq.current;
    timer.current = window.setTimeout(async () => {
      try {
        const r = await search(q);
        if (id === seq.current) setFound(r);
      } catch {
        if (id === seq.current) setNote("Search failed. Try again in a moment.");
      } finally {
        if (id === seq.current) setBusy(false);
      }
    }, 280);
  };

  const start = async (opts: Parameters<typeof play>[0]) => {
    setNote("");
    if (sp.status === "premium-required") {
      setNote("Spotify only lets Premium accounts play inside other apps. Switch to the mass playlist below to listen.");
      return;
    }
    try {
      await play(opts);
    } catch (e) {
      setNote((e as Error).message === "no-device" ? "The player is still starting. Try again in a second." : "Spotify couldn't start that. Try again.");
    }
  };

  const show = visible && open;
  const t = sp.track;
  return (
    <div className={`pointer-events-none absolute top-[4.1rem] right-3 flex flex-col items-end gap-2 sm:top-[4.6rem] sm:right-6 ${visible ? "" : "invisible"}`}>
      <div className="pointer-events-auto flex items-center gap-2">
        {t && !open && (
          <div className="flex max-w-[16rem] items-center gap-1 rounded-full border border-white/10 bg-black/60 py-1 pr-1 pl-1 text-xs backdrop-blur-md" aria-label="Now playing">
            <Cover src={t.image} size={28} />
            <span className="mx-1 min-w-0 flex-1 truncate text-white/85" title={`${t.name} · ${t.artists}`}>
              {t.name}
            </span>
            <button type="button" className="grid h-7 w-7 place-items-center rounded-full text-white/80 hover:bg-white/10" onClick={() => void previous()} aria-label="Previous song">
              ⏮
            </button>
            <button type="button" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/90 text-black" onClick={() => void toggle()} aria-label={sp.paused ? "Play" : "Pause"}>
              {sp.paused ? "▶" : "❚❚"}
            </button>
            <button type="button" className="grid h-7 w-7 place-items-center rounded-full text-white/80 hover:bg-white/10" onClick={() => void next()} aria-label="Next song">
              ⏭
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            setOpen((o) => !o);
            setHint(false);
          }}
          aria-expanded={open}
          aria-controls="music-panel"
          className="btn btn-ghost min-h-10 gap-2 bg-black/50 px-3 text-sm backdrop-blur-md"
          title="Your Spotify"
        >
          <span aria-hidden>♪</span>
          <span className="hidden sm:inline">Music</span>
          <span className="sr-only sm:hidden">Music</span>
        </button>
      </div>

      {hint && !open && !t && (
        <p role="status" className="max-w-[15rem] rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-left text-xs text-white/85 backdrop-blur-md">
          🎧 Explore with your own Spotify. Tap <b>Music</b>.
        </p>
      )}

      <section
        id="music-panel"
        aria-label="Music player"
        className={`w-[min(23rem,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-black/85 p-3 text-left shadow-2xl backdrop-blur-md ${show ? "pointer-events-auto" : "hidden"}`}
        onKeyDown={(e) => {
          // Typing and using the controls never drives the hero.
          e.stopPropagation();
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#1ed760]" aria-hidden />
            {sp.user ? <span className="truncate">{sp.user.name}&apos;s Spotify</span> : "Your Spotify"}
          </p>
          <div className="flex items-center gap-1">
            {sp.user && (
              <button type="button" onClick={signOut} className="rounded-full px-2 py-1 text-[11px] text-white/60 hover:bg-white/10 hover:text-white">
                Log out
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close (music keeps playing)">
              ×
            </button>
          </div>
        </div>

        {!signedIn ? (
          <div className="space-y-3 py-1">
            <p className="text-sm text-white/80">Play your own songs and playlists while you explore. Search, skip, seek: it all happens right here.</p>
            <button type="button" disabled={sp.status === "connecting"} onClick={() => void connect()} className="w-full rounded-xl bg-[#1ed760] px-3 py-2.5 text-sm font-bold text-black hover:brightness-110 disabled:opacity-60">
              {sp.status === "connecting" ? "Connecting…" : "Connect Spotify"}
            </button>
            <p className="text-[11px] leading-relaxed text-white/50">Spotify asks you to sign in once, in a small window that closes by itself. The game stays open. Playing inside the game needs Spotify Premium (Spotify&apos;s rule).</p>
            {(sp.message || note) && (
              <p role="status" className="rounded-lg bg-amber/15 px-3 py-2 text-xs text-amber">
                {sp.message || note}
              </p>
            )}
            <button type="button" onClick={onPreview} className="w-full rounded-xl border border-white/15 px-3 py-2 text-xs text-white/75 hover:bg-white/10">
              Listen without signing in (mass playlist)
            </button>
          </div>
        ) : (
          <>
            <form role="search" onSubmit={(e) => e.preventDefault()}>
              <label className="sr-only" htmlFor="sp-search">
                Search Spotify
              </label>
              <input
                ref={input}
                id="sp-search"
                type="search"
                autoComplete="off"
                value={query}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="What do you want to play?"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 outline-none focus:border-white/40"
              />
            </form>

            {found ? (
              <>
                <div role="tablist" aria-label="Results" className="mt-2 flex gap-1 text-xs">
                  {(["songs", "playlists"] as const).map((k) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-full px-3 py-1 capitalize ${tab === k ? "bg-white text-black" : "bg-white/10 text-white/80 hover:bg-white/15"}`}>
                      {k}
                    </button>
                  ))}
                </div>
                <ul className="mt-2 max-h-[min(15rem,34vh)] overflow-y-auto overscroll-contain" aria-label={tab === "songs" ? "Songs" : "Playlists"} aria-busy={busy}>
                  {tab === "songs" &&
                    found.tracks.map((tr, i) => (
                      <li key={tr.id} className="group flex items-center gap-1 rounded-lg hover:bg-white/10">
                        <button type="button" onClick={() => void start({ uris: found.tracks.slice(i).map((x) => x.uri) })} className="flex min-w-0 flex-1 items-center gap-3 p-1.5 text-left">
                          <Cover src={tr.image} />
                          <span className="min-w-0">
                            <span className={`block truncate text-sm ${t?.id === tr.id ? "text-[#1ed760]" : "text-white"}`}>
                              {tr.name}
                              {tr.explicit && <span className="ml-1.5 rounded bg-white/20 px-1 text-[10px] text-white/80">E</span>}
                            </span>
                            <span className="block truncate text-xs text-white/55">{tr.artists}</span>
                          </span>
                          <span className="ml-auto pl-2 text-[11px] text-white/45 tabular-nums">{fmt(tr.durationMs)}</span>
                        </button>
                        <button type="button" onClick={() => void queue(tr.uri).then(() => setNote(`Added to queue: ${tr.name}`), () => setNote("Couldn't add to the queue."))} className="mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/15 hover:text-white" aria-label={`Add ${tr.name} to queue`} title="Add to queue">
                          +
                        </button>
                      </li>
                    ))}
                  {tab === "playlists" &&
                    found.playlists.map((pl) => (
                      <li key={pl.id}>
                        <PlaylistRow pl={pl} onPlay={() => void start({ context: pl.uri })} />
                      </li>
                    ))}
                  {!busy && tab === "songs" && found.tracks.length === 0 && <li className="px-2 py-3 text-xs text-white/50">No songs found.</li>}
                  {!busy && tab === "playlists" && found.playlists.length === 0 && <li className="px-2 py-3 text-xs text-white/50">No playlists found.</li>}
                </ul>
              </>
            ) : busy ? (
              <p className="mt-2 px-2 py-3 text-xs text-white/50">Searching…</p>
            ) : (
              <>
                <p className="mt-3 mb-1 text-[11px] tracking-wide text-white/45 uppercase">Your playlists</p>
                <ul className="max-h-[min(13rem,30vh)] overflow-y-auto overscroll-contain" aria-label="Your playlists">
                  {lists === null && <li className="px-2 py-2 text-xs text-white/50">Loading…</li>}
                  {lists?.length === 0 && <li className="px-2 py-2 text-xs text-white/50">No playlists yet. Search for anything above.</li>}
                  {lists?.map((pl) => (
                    <li key={pl.id}>
                      <PlaylistRow pl={pl} onPlay={() => void start({ context: pl.uri })} />
                    </li>
                  ))}
                </ul>
              </>
            )}

            {(note || sp.message) && (
              <p role="status" className="mt-2 rounded-lg bg-white/10 px-3 py-2 text-xs text-white/85">
                {note || sp.message}
              </p>
            )}
            {sp.status === "premium-required" && (
              <button type="button" onClick={onPreview} className="mt-2 w-full rounded-xl border border-white/15 px-3 py-2 text-xs text-white/80 hover:bg-white/10">
                Switch to the mass playlist
              </button>
            )}

            <NowPlaying />
          </>
        )}
      </section>
    </div>
  );
}

function PlaylistRow({ pl, onPlay }: { pl: SpPlaylist; onPlay: () => void }) {
  return (
    <button type="button" onClick={onPlay} className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-white/10">
      <Cover src={pl.image} />
      <span className="min-w-0">
        <span className="block truncate text-sm text-white">{pl.name}</span>
        <span className="block truncate text-xs text-white/55">
          {pl.owner}
          {pl.tracks ? ` · ${pl.tracks} songs` : ""}
        </span>
      </span>
    </button>
  );
}

/** Now playing: cover, title, a seekable progress bar and the transport. */
function NowPlaying() {
  const sp = useSpotify();
  const bar = useRef<HTMLInputElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const pos = livePosition();
      if (bar.current && !dragging.current) bar.current.value = String(pos);
      if (time.current) time.current.textContent = fmt(dragging.current && bar.current ? Number(bar.current.value) : pos);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const t = sp.track;
  return (
    <div className="mt-3 rounded-xl bg-white/5 p-2.5" aria-label="Now playing">
      <div className="flex items-center gap-3">
        <Cover src={t?.image ?? null} size={48} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{t ? t.name : sp.status === "ready" ? "Pick a song or playlist" : "Starting the player…"}</p>
          <p className="truncate text-xs text-white/55">{t ? t.artists : "Plays right here, in the game"}</p>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[10px] text-white/50 tabular-nums">
        <span ref={time} className="w-8 text-right">
          0:00
        </span>
        <input
          ref={bar}
          type="range"
          min={0}
          max={Math.max(1, sp.duration)}
          step={500}
          defaultValue={0}
          disabled={!t}
          aria-label="Seek"
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={() => (dragging.current = false)}
          onChange={(e) => {
            if (!dragging.current) void seek(Number(e.target.value));
          }}
          onPointerCancel={() => (dragging.current = false)}
          onMouseUp={(e) => void seek(Number((e.target as HTMLInputElement).value))}
          onTouchEnd={(e) => void seek(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => void seek(Number((e.target as HTMLInputElement).value))}
          className="h-1 flex-1 accent-[#1ed760]"
        />
        <span className="w-8">{fmt(sp.duration)}</span>
      </div>
      <div className="mt-1 flex items-center justify-between">
        <button type="button" className={`${iconBtn} ${sp.shuffle ? "text-[#1ed760]" : ""}`} onClick={() => void setShuffle(!sp.shuffle)} disabled={!t} aria-pressed={sp.shuffle} aria-label="Shuffle" title="Shuffle">
          ⤮
        </button>
        <button type="button" className={iconBtn} onClick={() => void previous()} disabled={!t} aria-label="Previous song">
          ⏮
        </button>
        <button type="button" className="grid h-10 w-10 place-items-center rounded-full bg-white text-black disabled:opacity-40" onClick={() => void toggle()} disabled={!t} aria-label={sp.paused ? "Play" : "Pause"}>
          {sp.paused ? "▶" : "❚❚"}
        </button>
        <button type="button" className={iconBtn} onClick={() => void next()} disabled={!t} aria-label="Next song">
          ⏭
        </button>
        <button type="button" className={`${iconBtn} ${sp.repeat ? "text-[#1ed760]" : ""}`} onClick={() => void cycleRepeat()} disabled={!t} aria-label={`Repeat: ${["off", "all", "one"][sp.repeat]}`} title={`Repeat: ${["off", "all", "one"][sp.repeat]}`}>
          {sp.repeat === 2 ? "🔂" : "🔁"}
        </button>
      </div>
      <label className="mt-1 flex items-center gap-2 text-[11px] text-white/50">
        <span aria-hidden>🔈</span>
        <span className="sr-only">Volume</span>
        <input type="range" min={0} max={1} step={0.01} value={sp.volume} onChange={(e) => void setVolume(Number(e.target.value))} className="h-1 flex-1 accent-white" />
      </label>
    </div>
  );
}
