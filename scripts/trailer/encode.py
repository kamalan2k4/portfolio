"""Encodes a recorded take: JPEG frames + the synthesised score -> H.264 1080p MP4.

Usage: python scripts/trailer/encode.py <ffmpeg> <framesDir> <out.mp4> [--silent]
Runs score.py on <framesDir>/cues.json first, unless --silent (no score, no audio track: the
Stark Tower trailer from record-stark.mjs).
"""

import os
import subprocess
import sys

here = os.path.dirname(os.path.abspath(__file__))
ff, frames, out = sys.argv[1:4]
silent = "--silent" in sys.argv[4:]
wav = os.path.join(frames, "score.wav")


def repair_dropouts():
    """A capture now and then comes back partly black (the canvas mid-present). Any frame with a
    big black region its neighbours don't have is replaced by the previous frame."""
    from PIL import Image, ImageStat

    names = sorted(n for n in os.listdir(frames) if n.startswith("f") and n.endswith(".jpg"))

    def dark(n):
        im = Image.open(os.path.join(frames, n)).convert("L").resize((64, 36))
        # Mean of each vertical third, inside the scope bars.
        w = im.width // 3
        return [ImageStat.Stat(im.crop((i * w, 6, (i + 1) * w, 30))).mean[0] for i in range(3)]

    lv = [dark(n) for n in names]
    fixed = 0
    for i in range(1, len(names) - 1):
        for part in range(3):
            if lv[i][part] < 2.5 and lv[i - 1][part] > 12 and lv[i + 1][part] > 12:
                Image.open(os.path.join(frames, names[i - 1])).save(os.path.join(frames, names[i]), quality=92)
                lv[i] = lv[i - 1]
                fixed += 1
                break
    print("repaired dropouts:", fixed)


repair_dropouts()


def merged_cues():
    """cues.json from the full take, with the hits of any later partial re-records
    (cues-<from>-<to>.json) swapped in for their shots."""
    import json
    import re

    base = json.load(open(os.path.join(frames, "cues.json"), encoding="utf8"))
    starts, at = [], 0.0
    for s in base["plan"]:
        starts.append(at)
        at += s["dur"]
    starts.append(at)
    for n in sorted(os.listdir(frames)):
        m = re.fullmatch(r"cues-(\d+)-(\d+)\.json", n)
        if not m:
            continue
        a, b = int(m.group(1)), int(m.group(2))
        lo, hi = starts[a], starts[b + 1]
        part = json.load(open(os.path.join(frames, n), encoding="utf8"))
        base["cues"] = [c for c in base["cues"] if not (lo <= c["at"] < hi)] + [c for c in part["cues"] if lo <= c["at"] < hi]
    base["cues"].sort(key=lambda c: c["at"])
    out = os.path.join(frames, "cues-merged.json")
    json.dump(base, open(out, "w", encoding="utf8"))
    return out


audio_in = []
audio_out = ["-an"]
if not silent:
    subprocess.run([sys.executable, os.path.join(here, "score.py"), merged_cues(), wav], check=True)
    audio_in = ["-i", wav]
    audio_out = ["-c:a", "aac", "-b:a", "192k", "-shortest"]
subprocess.run(
    [
        ff, "-hide_banner", "-loglevel", "error", "-y",
        "-framerate", "30", "-i", os.path.join(frames, "f%05d.jpg"),
        *audio_in,
        "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-maxrate", "5M", "-bufsize", "10M", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-movflags", "+faststart",
        *audio_out,
        out,
    ],
    check=True,
)
print(out, os.path.getsize(out) // 1024, "KB")
