"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LANGS, type Lang, MASS_TRACKS } from "./massTracks";

/**
 * The in-game music player: a curated list of mass and swag tracks (Tamil, Telugu, Kannada,
 * songs and BGMs), full length for every visitor, no sign-in. Playback is YouTube's official
 * embed (IFrame API, privacy-enhanced host) with our own controls: play / pause, previous /
 * next, back / forward 10 s, a seek bar, shuffle, and it moves on by itself when a track ends.
 *
 * YouTube requires the player to stay visible (at least 200 × 200) while it plays, so with the
 * list folded away the panel shrinks to the video and the controls, and closing it pauses.
 */

type YTPlayer = {
  loadVideoById: (id: string) => void;
  cueVideoById: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (s: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      host?: string;
      width: string;
      height: string;
      videoId: string;
      playerVars: Record<string, number | string>;
      events: { onReady?: () => void; onStateChange?: (e: { data: number }) => void; onError?: (e: { data: number }) => void };
    },
  ) => YTPlayer;
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const KEY = "ku.mass.v1";
const PLAYING = 1;
const ENDED = 0;
const BUFFERING = 3;

function loadYT(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    if (!document.querySelector("script[data-yt-iframe-api]")) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.dataset.ytIframeApi = "";
      document.body.appendChild(s);
    }
  });
}

const fmt = (s: number) => {
  const t = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function savedIndex() {
  try {
    const i = Number(localStorage.getItem(KEY));
    return Number.isInteger(i) && i >= 0 && i < MASS_TRACKS.length ? i : 0;
  } catch {
    return 0;
  }
}

const iconBtn = "grid h-9 w-9 place-items-center rounded-full text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-35";

export function MassPlayer({ visible, onSpotify }: { visible: boolean; onSpotify?: () => void }) {
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [list, setList] = useState(true);
  const [hint, setHint] = useState(true);
  const [index, setIndex] = useState(0);
  const [lang, setLang] = useState<Lang>("Tamil");
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [note, setNote] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const indexRef = useRef(0);
  const shuffleRef = useRef(false);
  /** A pick made before the player was ready: play it as soon as it is. */
  const pending = useRef<number | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const i = savedIndex();
      indexRef.current = i;
      setIndex(i);
      setLang(MASS_TRACKS[i].lang);
    }, 0);
    const h = window.setTimeout(() => setHint(false), 9000);
    return () => {
      clearTimeout(id);
      clearTimeout(h);
    };
  }, []);

  const play = useCallback((i: number) => {
    const n = MASS_TRACKS.length;
    const k = ((i % n) + n) % n;
    indexRef.current = k;
    setIndex(k);
    setLang(MASS_TRACKS[k].lang);
    setPos(0);
    setDur(0);
    setNote("");
    try {
      localStorage.setItem(KEY, String(k));
    } catch {
      // Storage blocked: fine, it just won't remember.
    }
    if (player.current && ready.current) player.current.loadVideoById(MASS_TRACKS[k].id);
    else pending.current = k;
  }, []);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (shuffleRef.current && dir === 1) {
        let k = indexRef.current;
        while (MASS_TRACKS.length > 1 && k === indexRef.current) k = Math.floor(Math.random() * MASS_TRACKS.length);
        play(k);
      } else play(indexRef.current + dir);
    },
    [play],
  );
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  // Build the player the first time the panel opens.
  useEffect(() => {
    if (!started || player.current || !host.current) return;
    let cancelled = false;
    loadYT().then((YT) => {
      if (cancelled || !host.current) return;
      const el = document.createElement("div");
      host.current.appendChild(el);
      const first = pending.current ?? indexRef.current;
      player.current = new YT.Player(el, {
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        videoId: MASS_TRACKS[first].id,
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, origin: window.location.origin },
        events: {
          onReady: () => {
            ready.current = true;
            if (pending.current !== null) {
              const k = pending.current;
              pending.current = null;
              player.current?.loadVideoById(MASS_TRACKS[k].id);
            }
          },
          onStateChange: (e) => {
            setPlaying(e.data === PLAYING);
            setBuffering(e.data === BUFFERING);
            if (e.data === PLAYING) setNote("");
            if (e.data === ENDED) stepRef.current(1);
          },
          // 100 removed, 101/150 embedding turned off by the owner: say so and move on.
          onError: (e) => {
            setNote(e.data === 100 || e.data === 101 || e.data === 150 ? "That one isn't available right now. Playing the next track." : "Couldn't play that track. Playing the next one.");
            window.setTimeout(() => stepRef.current(1), 1200);
          },
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [started]);

  useEffect(
    () => () => {
      player.current?.destroy();
      player.current = null;
    },
    [],
  );

  // The trailer plays silent: it asks the music to stop.
  useEffect(() => {
    const quiet = () => player.current?.pauseVideo();
    window.addEventListener("ku:silence", quiet);
    return () => window.removeEventListener("ku:silence", quiet);
  }, []);

  // Progress while the panel is up.
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      const p = player.current;
      if (!p || !ready.current || dragging.current) return;
      setPos(p.getCurrentTime() || 0);
      setDur(p.getDuration() || 0);
    }, 250);
    return () => clearInterval(id);
  }, [open]);

  const toggleOpen = () => {
    setStarted(true);
    setHint(false);
    setOpen((o) => {
      // The video has to be on screen while it plays: closing the panel pauses.
      if (o) player.current?.pauseVideo();
      return !o;
    });
  };
  const togglePlay = () => {
    const p = player.current;
    if (!p || !ready.current) return play(indexRef.current);
    if (playing) p.pauseVideo();
    else if (p.getPlayerState() === -1 || p.getPlayerState() === 5) p.loadVideoById(MASS_TRACKS[indexRef.current].id);
    else p.playVideo();
  };
  const jump = (s: number) => {
    const p = player.current;
    if (!p || !ready.current) return;
    const t = Math.max(0, Math.min((p.getDuration() || 0) - 1, (p.getCurrentTime() || 0) + s));
    p.seekTo(t, true);
    setPos(t);
  };
  const toggleShuffle = () => {
    shuffleRef.current = !shuffleRef.current;
    setShuffle(shuffleRef.current);
  };

  const now = MASS_TRACKS[index];
  const show = open;
  return (
    <div className={`pointer-events-none absolute top-[4.1rem] right-3 flex flex-col items-end gap-2 sm:top-[4.6rem] sm:right-6 ${visible || open ? "" : "invisible"}`}>
      <div className="pointer-events-auto flex items-center gap-2">
        <button type="button" onClick={toggleOpen} aria-expanded={open} aria-controls="music-panel" className="btn btn-ghost min-h-10 gap-2 bg-black/50 px-3 text-sm backdrop-blur-md" title="Mass & swag playlist">
          <span aria-hidden>♪</span>
          <span className="hidden sm:inline">{open ? "Close music" : "Music"}</span>
          <span className="sr-only sm:hidden">Music</span>
        </button>
      </div>

      {hint && !open && (
        <p role="status" className="max-w-[16rem] rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-left text-xs text-white/85 backdrop-blur-md">
          🔥 Mass BGMs and swag songs from Tamil, Telugu and Kannada cinema. Tap <b>Music</b>.
        </p>
      )}

      {started && (
        <section
          id="music-panel"
          aria-label="Music player"
          onKeyDown={(e) => e.stopPropagation()}
          className={`w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-black/85 p-3 text-left shadow-2xl backdrop-blur-md ${show ? "pointer-events-auto" : "hidden"}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">
              Mass &amp; Swag <span className="font-normal text-white/50">· South</span>
            </p>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setList((v) => !v)} aria-expanded={list} className="rounded-full px-2.5 py-1 text-xs text-white/75 hover:bg-white/10 hover:text-white">
                {list ? "Hide list" : "Playlist"}
              </button>
              <button type="button" onClick={toggleOpen} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close (pauses the music)">
                ×
              </button>
            </div>
          </div>

          {/* YouTube's player lives here (React never renders into it). It must stay visible. */}
          <div ref={host} className="relative h-[200px] w-full overflow-hidden rounded-xl bg-black [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:h-full [&_iframe]:w-full" />

          <div className="mt-2 min-w-0">
            <p className="truncate text-sm font-semibold text-white" title={now.title}>
              {now.title}
              {now.bgm && <span className="ml-1.5 rounded bg-amber/25 px-1 align-middle text-[10px] text-amber">BGM</span>}
            </p>
            <p className="truncate text-xs text-white/55">
              {now.film} · {now.lang}
            </p>
          </div>

          <div className="mt-2 flex items-center gap-2 text-[11px] text-white/55 tabular-nums">
            <span className="w-9 text-right">{fmt(pos)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(dur))}
              step={1}
              value={Math.min(Math.floor(pos), Math.max(1, Math.floor(dur)))}
              disabled={!dur}
              aria-label="Seek"
              onPointerDown={() => (dragging.current = true)}
              onChange={(e) => setPos(Number(e.target.value))}
              onPointerUp={(e) => {
                dragging.current = false;
                player.current?.seekTo(Number((e.target as HTMLInputElement).value), true);
              }}
              onKeyUp={(e) => player.current?.seekTo(Number((e.target as HTMLInputElement).value), true)}
              className="h-1 flex-1 cursor-pointer accent-white disabled:opacity-40"
            />
            <span className="w-9">{fmt(dur)}</span>
          </div>

          <div className="mt-1 flex items-center justify-between">
            <button type="button" onClick={toggleShuffle} aria-pressed={shuffle} className={`${iconBtn} text-xs ${shuffle ? "text-aqua" : ""}`} aria-label="Shuffle" title="Shuffle">
              ⤮
            </button>
            <button type="button" onClick={() => step(-1)} className={iconBtn} aria-label="Previous track" title="Previous">
              ⏮
            </button>
            <button type="button" onClick={() => jump(-10)} className={`${iconBtn} text-[11px] font-semibold`} aria-label="Back 10 seconds" title="Back 10 s">
              −10
            </button>
            <button type="button" onClick={togglePlay} className="grid h-11 w-11 place-items-center rounded-full bg-white text-black hover:brightness-90" aria-label={playing ? "Pause" : "Play"}>
              {playing ? "❚❚" : buffering ? "…" : "▶"}
            </button>
            <button type="button" onClick={() => jump(10)} className={`${iconBtn} text-[11px] font-semibold`} aria-label="Forward 10 seconds" title="Forward 10 s">
              +10
            </button>
            <button type="button" onClick={() => step(1)} className={iconBtn} aria-label="Next track" title="Next">
              ⏭
            </button>
            <span className="w-9" />
          </div>
          {note && (
            <p role="status" className="mt-1 text-xs text-amber">
              {note}
            </p>
          )}

          {list && (
            <div className="mt-2 border-t border-white/10 pt-2">
              <div role="tablist" aria-label="Language" className="mb-1.5 flex gap-1">
                {LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="tab"
                    aria-selected={lang === l}
                    onClick={() => setLang(l)}
                    className={`rounded-full px-3 py-1 text-xs ${lang === l ? "bg-white text-black" : "text-white/70 hover:bg-white/10"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <ol className="max-h-[min(14rem,32vh)] overflow-y-auto overscroll-contain" aria-label={`${lang} tracks`}>
                {MASS_TRACKS.map((t, i) =>
                  t.lang !== lang ? null : (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => {
                          play(i);
                          setList(false);
                        }}
                        aria-current={i === index ? "true" : undefined}
                        className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-white/10 focus-visible:bg-white/10 ${i === index ? "bg-white/10" : ""}`}
                      >
                        <span className={`w-4 shrink-0 text-center text-xs ${i === index ? "text-aqua" : "text-white/40"}`}>{i === index && playing ? "♪" : MASS_TRACKS.filter((x) => x.lang === t.lang).indexOf(t) + 1}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-white">
                            {t.title}
                            {t.bgm && <span className="ml-1.5 rounded bg-amber/25 px-1 text-[10px] text-amber">BGM</span>}
                          </span>
                          <span className="block truncate text-xs text-white/50">{t.film}</span>
                        </span>
                      </button>
                    </li>
                  ),
                )}
              </ol>
            </div>
          )}

          <p className="mt-2 text-[10px] leading-snug text-white/40">Official uploads, played through YouTube. Closing the player pauses the music.</p>
          {onSpotify && (
            <button type="button" onClick={onSpotify} className="mt-2 w-full rounded-xl bg-[#1ed760] px-3 py-2 text-sm font-bold text-black hover:brightness-110">
              Use your Spotify instead
            </button>
          )}
        </section>
      )}
    </div>
  );
}
