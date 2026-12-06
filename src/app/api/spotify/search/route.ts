import { createRateLimiter } from "@/lib/rate-limit";

/**
 * Spotify track search for the in-game music player. Uses the Client Credentials flow
 * (app-only token, no visitor login) with SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET.
 * Returns a small, safe subset: id, name, artists, album art.
 */

const limiter = createRateLimiter({ limit: 40, windowMs: 60 * 1000 });
let token: { value: string; expires: number } | null = null;

async function getToken(id: string, secret: string) {
  if (token && token.expires > Date.now() + 30_000) return token.value;
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const d = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: d.access_token, expires: Date.now() + d.expires_in * 1000 };
  return token.value;
}

type SpotifyTrack = {
  id: string;
  name: string;
  explicit: boolean;
  artists: { name: string }[];
  album: { name: string; images: { url: string; width: number }[] };
};

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  if (q.length < 2) return Response.json({ tracks: [] });

  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return Response.json({ error: "search-unavailable" }, { status: 503 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!limiter(ip, Date.now()).ok) return Response.json({ error: "slow-down" }, { status: 429 });

  try {
    const run = async () =>
      fetch(`https://api.spotify.com/v1/search?type=track&limit=8&q=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${await getToken(id, secret)}` },
        cache: "no-store",
      });
    let res = await run();
    if (res.status === 401) {
      token = null;
      res = await run();
    }
    if (!res.ok) return Response.json({ error: "spotify-error" }, { status: 502 });
    const d = (await res.json()) as { tracks: { items: SpotifyTrack[] } };
    const tracks = d.tracks.items.map((t) => ({
      id: t.id,
      name: t.name,
      explicit: t.explicit,
      artists: t.artists.map((a) => a.name).join(", "),
      album: t.album.name,
      // The smallest cover that is still sharp at 48 px.
      image: [...t.album.images].sort((a, b) => a.width - b.width).find((i) => i.width >= 64)?.url ?? t.album.images[0]?.url ?? null,
    }));
    return Response.json({ tracks }, { headers: { "Cache-Control": "public, s-maxage=300" } });
  } catch {
    return Response.json({ error: "spotify-error" }, { status: 502 });
  }
}
