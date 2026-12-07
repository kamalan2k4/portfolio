# Trailers

1080p30 H.264 MP4s:

| File | What | Length |
| --- | --- | --- |
| `ironman.mp4` | Iron Man, Mark 85 | about a minute, scored |
| `spiderman.mp4` | Spider-Man, nanotech suit | about a minute, scored |
| `kamalan.mp4` | Kamalan, no suit | about a minute, scored |
| `stark-tower.mp4` | Iron Man: a cinematic journey to Stark Tower | about 35 s, silent, no text |
| `spider-man-emotional.mp4` | Spider-Man, unmasked: an emotional cinematic trailer | about 59 s, silent, no text |

They're for promotion and submissions. They aren't part of the site: `.vercelignore` keeps them out of deployments, and nothing in `public/` links to them.

Every shot is real gameplay recorded from the running game, frame by frame, on a virtual clock. The camera, timing and some poses are scripted for the cut. The score is synthesised by `scripts/trailer/score.py`, with no samples or licensed music.

To re-record, start the dev server (`npm run dev -- -p 3200`), then run:

```
node scripts/trailer/record.mjs http://localhost:3200 <ironman|spiderman|human> <framesDir> [fromShot] [toShot]
python scripts/trailer/encode.py <ffmpeg> <framesDir> docs/trailers/<name>.mp4
```

A partial re-record (`fromShot`/`toShot`) fast-forwards the earlier shots so the state matches. The encoder swaps in its cues automatically.

## Stark Tower (`stark-tower.mp4`)

This one is directed by the game itself: `src/game/trailer/starkTrailer.ts` is an in-game trailer director. It plays from the street-level sighting, through the chase, the city run, the climb up the tower and the helipad landing, into the game's own docking sequence. It ends with Kamalan walking down to the armour bay. The flight is one spline (`starkPath.ts`), checked clear of every building.

- Play it in a dev build: open the game with `?trailer=stark`, or use the debug panel's button (`?debug=1`), or run `__hero.trailer.play()`. Escape ends it, and the game is put back as it was.
- Record it, then encode it with no audio:

```
node scripts/trailer/record-stark.mjs http://localhost:3200 <framesDir>
python scripts/trailer/encode.py <ffmpeg> <framesDir> docs/trailers/stark-tower.mp4 --silent
```

`--every N --size WxH` on the recorder makes a quick low-resolution preview.

## Spider-Man, emotional (`spider-man-emotional.mp4`)

Also directed by the game: `src/game/trailer/spiderTrailer.ts`. Kamalan sits unmasked on a ledge at blue hour, then runs, jumps and swings down an avenue. After a last release he lets go and falls away, and it cuts to black. It plays silent, with no text, end card or logos.

- Play it in a dev build: open the game with `?trailer=spider`, or use the debug panel's button, or run `__hero.spiderTrailer.play()`. Escape ends it.
- Record it with motion blur (two sub-frames per frame), blend the sub-frames, then encode with no audio:

```
node scripts/trailer/record-spider.mjs http://localhost:3200 <framesDir> --blur 2
python scripts/trailer/blend.py <framesDir>
python scripts/trailer/encode.py <ffmpeg> <framesDir> docs/trailers/spider-man-emotional.mp4 --silent
```

`--every N --size WxH` makes a quick preview, and `--from S --to S` captures only part of it.
