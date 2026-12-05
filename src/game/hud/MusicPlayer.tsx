"use client";

import { useEffect, useState } from "react";

/**
 * Bring your own soundtrack: a Spotify player inside the game. It plays a default playlist,
 * or any Spotify playlist, album, track or artist link the visitor pastes (remembered on
 * this device). Visitors signed in to Spotify in this browser get full tracks; everyone
 * else gets Spotify's 30-second previews. The panel hides without unmounting, so the
 * music keeps playing while you explore.
 */

const KEY = "kcs-spotify";
/** Spotify's "Today's Top Hits". Swap for your own playlist id any time. */
const DEFAULT = { type: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" };

type Source = { type: string; id: string };

/** open.spotify.com/{type}/{id} (with or without /intl-xx/) or spotify:{type}:{id}. */
export function parseSpotify(input: string): Source | null {
  const s = input.trim();
  const url = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|track|artist|episode|show)\/([A-Za-z0-9]{10,})/);
  if (url) return { type: url[1], id: url[2] };
  const uri = s.match(/^spotify:(playlist|album|track|artist|episode|show):([A-Za-z0-9]{10,})$/);
  return uri ? { type: uri[1], id: uri[2] } : null;
}

function readSource(): Source {
  try {
    const raw = localStorage.getItem(KEY);
    return (raw && parseSpotify(raw)) || DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function MusicPlayer({ visible }: { visible: boolean }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState<Source>(DEFAULT);
  const [link, setLink] = useState("");
  const [error, setError] = useState(false);
  const [hint, setHint] = useState(true);

  useEffect(() => {
    const id = window.setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(id);
  }, []);

  const toggle = () => {
    if (!loaded) {
      setSource(readSource());
      setLoaded(true);
    }
    setOpen((o) => !o);
    setHint(false);
  };

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const s = parseSpotify(link);
    setError(!s);
    if (!s) return;
    setSource(s);
    setLink("");
    try {
      localStorage.setItem(KEY, `https://open.spotify.com/${s.type}/${s.id}`);
    } catch {
      // Storage blocked: it plays for this visit only.
    }
  };

  const show = visible && open;
  return (
    <div className={`pointer-events-none absolute top-[4.1rem] right-3 flex flex-col items-end gap-2 sm:top-[4.6rem] sm:right-6 ${visible ? "" : "invisible"}`}>
      <button type="button" onClick={toggle} aria-expanded={open} aria-controls="music-panel" className="pointer-events-auto btn btn-ghost min-h-10 gap-2 bg-black/50 px-3 text-sm backdrop-blur-md" title="Play your own music">
        <span aria-hidden>♪</span>
        <span className="hidden sm:inline">Music</span>
        <span className="sr-only sm:hidden">Music</span>
      </button>

      {hint && !open && (
        <p role="status" className="max-w-[15rem] rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-left text-xs text-white/85 backdrop-blur-md sm:right-6">
          🎧 Enjoy the city with your favourite music. Tap <b>Music</b> to play Spotify.
        </p>
      )}

      {loaded && (
        <section id="music-panel" aria-label="Music player" className={`pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl ${show ? "" : "pointer-events-none fixed -left-[9999px]"} border border-white/10 bg-black/80 p-3 text-left shadow-2xl backdrop-blur-md`}>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Your soundtrack</p>
            <button type="button" onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" aria-label="Hide the music player (keeps playing)">
              ×
            </button>
          </div>
          <iframe
            key={`${source.type}/${source.id}`}
            title="Spotify player"
            src={`https://open.spotify.com/embed/${source.type}/${source.id}?utm_source=generator&theme=0`}
            width="100%"
            height="152"
            loading="lazy"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            className="rounded-xl border-0 bg-transparent"
          />
          <form onSubmit={apply} className="mt-2 flex gap-2">
            <label className="sr-only" htmlFor="spotify-link">
              Spotify link
            </label>
            <input
              id="spotify-link"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setError(false);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Paste a Spotify playlist or song link"
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40 outline-none focus:border-white/40"
            />
            <button type="submit" className="btn btn-primary min-h-0 px-3 py-1.5 text-xs">
              Play
            </button>
          </form>
          <p className={`mt-1.5 text-[11px] ${error ? "text-amber" : "text-white/45"}`}>{error ? "That doesn't look like a Spotify link." : "Signed in to Spotify in this browser? You get full tracks; otherwise 30-second previews."}</p>
        </section>
      )}
    </div>
  );
}
