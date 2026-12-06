"use client";

import { useEffect, useState } from "react";

/**
 * Where Spotify's sign-in popup lands: hands the authorisation code back to the game window
 * (same origin only) and closes itself. Never shown in the main window.
 */
export default function SpotifyCallback() {
  const [msg, setMsg] = useState("Connecting your Spotify…");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const data = { type: "spotify-auth", code: q.get("code") ?? undefined, state: q.get("state") ?? undefined, error: q.get("error") ?? undefined };
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(data, window.location.origin);
      window.close();
      // Some browsers refuse to close it; say what to do.
      window.setTimeout(() => setMsg(data.error ? "Spotify sign-in was cancelled. You can close this window." : "Connected. You can close this window and go back to the city."), 400);
    } else window.setTimeout(() => setMsg("Open the music player in the game to connect Spotify."), 0);
  }, []);
  return (
    <main className="grid min-h-dvh place-items-center bg-black p-6 text-center text-white">
      <p className="text-sm text-white/80">{msg}</p>
    </main>
  );
}
