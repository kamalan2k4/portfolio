# Trailers

Three 1080p30 H.264 MP4s (about a minute each), one per way of playing:

| File | Hero |
| --- | --- |
| `ironman.mp4` | Iron Man, Mark 85 |
| `spiderman.mp4` | Spider-Man, nanotech suit |
| `kamalan.mp4` | Kamalan, no suit |

They're for promotion and submissions. They aren't part of the site: `.vercelignore` keeps them out of deployments, and nothing in `public/` links to them.

Every shot is real gameplay recorded from the running game, frame by frame, on a virtual clock. The camera, timing and some poses are scripted for the cut. The score is synthesised by `scripts/trailer/score.py`, with no samples or licensed music.

To re-record, start the dev server (`npm run dev -- -p 3200`), then run:

```
node scripts/trailer/record.mjs http://localhost:3200 <ironman|spiderman|human> <framesDir> [fromShot] [toShot]
python scripts/trailer/encode.py <ffmpeg> <framesDir> docs/trailers/<name>.mp4
```

A partial re-record (`fromShot`/`toShot`) fast-forwards the earlier shots so the state matches. The encoder swaps in its cues automatically.
