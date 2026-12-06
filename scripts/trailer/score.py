"""Synthesises a trailer score from cues.json (written by record.mjs): no samples, all numpy.

A mass-entry style cut: a drone under the title cards, a riser into the drop, a kuthu-style
drum pattern (heavy low drums, snaps, a fast frame-drum roll) through the action, a brass stab
and a big low hit on every cue the recorder marked (slam, impact, boom, blast, reveal), and a
harmonic-minor lead that comes in when the hero meets the poster. The drums cut out for a
breath before each poster reveal and come back on the hit.

Usage: python scripts/trailer/score.py <cues.json> <out.wav>
"""

import json
import sys
import wave

import numpy as np

SR = 48000
BPM = 132.0
BEAT = 60.0 / BPM
rng = np.random.default_rng(7)


def t_(n):
    return np.arange(n) / SR


def env(n, a=0.005, d=0.2, curve=4.0):
    t = t_(n)
    e = np.minimum(1.0, t / max(a, 1e-4)) * np.exp(-curve * np.maximum(0.0, t - a) / max(d, 1e-4))
    return e


def lowpass(x, cut):
    # One-pole low-pass, good enough for shaping noise.
    a = np.exp(-2 * np.pi * cut / SR)
    from scipy.signal import lfilter

    return lfilter([1 - a], [1, -a], x)


def bandpass(x, lo, hi):
    from scipy.signal import butter, sosfilt

    sos = butter(2, [lo, hi], btype="band", fs=SR, output="sos")
    return sosfilt(sos, x)


def noise(n):
    return rng.standard_normal(n)


# ------------------------------------------------------------------ instruments
def kick(dur=0.45, f0=110, f1=42, amp=1.0):
    n = int(dur * SR)
    t = t_(n)
    f = f1 + (f0 - f1) * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return amp * np.sin(ph) * env(n, 0.002, dur * 0.5, 5) + 0.25 * amp * lowpass(noise(n), 900) * env(n, 0.001, 0.02, 6)


def thavil(dur=0.3, f0=190, amp=0.8):
    # A bright, tight barrel drum: a pitched body plus a slap.
    n = int(dur * SR)
    t = t_(n)
    f = f0 * (1 + 0.6 * np.exp(-t * 40))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.001, 0.09, 5)
    slap = bandpass(noise(n), 1500, 6000) * env(n, 0.0005, 0.03, 6)
    return amp * (0.8 * body + 0.5 * slap)


def snap(dur=0.18, amp=0.5):
    n = int(dur * SR)
    return amp * bandpass(noise(n), 1800, 9000) * env(n, 0.0005, 0.05, 6)


def frame_drum(dur=0.12, amp=0.25):
    n = int(dur * SR)
    return amp * bandpass(noise(n), 600, 3500) * env(n, 0.0005, 0.04, 6)


def boom(dur=2.6, amp=1.2):
    n = int(dur * SR)
    t = t_(n)
    f = 28 + 70 * np.exp(-t * 6)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.003, dur * 0.45, 3)
    crack = lowpass(noise(n), 2500) * env(n, 0.001, 0.25, 5)
    return amp * (sub + 0.45 * crack)


def whoosh(dur=0.9, amp=0.5, up=True):
    n = int(dur * SR)
    t = t_(n) / dur
    x = noise(n)
    # A sweep: cross-fade a low band into a high band.
    k = t if up else 1 - t
    out = bandpass(x, 200, 900) * (1 - k) + bandpass(x, 1500, 7000) * k
    shape = np.sin(np.pi * np.clip(t, 0, 1)) ** 1.5
    return amp * out * shape


def riser(dur=2.0, amp=0.45):
    n = int(dur * SR)
    t = t_(n)
    f = 180 * 2 ** (3.2 * t / dur)
    tone = np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * 0.25 + np.sin(2 * np.pi * np.cumsum(f * 1.5) / SR) * 0.3
    nz = bandpass(noise(n), 800, 12000) * 0.5
    shape = (t / dur) ** 2.2
    return amp * (tone + nz) * shape


def saw(f, n, detune=0.0):
    t = t_(n)
    out = np.zeros(n)
    for d in (-detune, 0.0, detune):
        ph = (t * f * (1 + d)) % 1.0
        out += 2 * ph - 1
    return out / 3


def brass(freqs, dur=0.7, amp=0.55):
    n = int(dur * SR)
    x = sum(saw(f, n, 0.004) for f in freqs) / len(freqs)
    x = lowpass(x, 2400)
    return amp * x * env(n, 0.012, dur * 0.4, 3)


def chime(dur=2.2, f=1318.5, amp=0.25):
    n = int(dur * SR)
    t = t_(n)
    x = sum(np.sin(2 * np.pi * f * r * t) * np.exp(-t * (2.2 + 2 * i)) / (i + 1) for i, r in enumerate((1, 2.76, 5.4, 8.93)))
    return amp * x


def lead_note(f, dur, amp=0.32):
    # A nadaswaram-ish reed: a bright saw through a formant, with a vibrato that blooms.
    n = int(dur * SR)
    t = t_(n)
    vib = 1 + 0.012 * np.sin(2 * np.pi * 5.8 * t) * np.minimum(1, t / 0.25)
    ph = np.cumsum(f * vib) / SR
    x = (2 * (ph % 1.0) - 1) * 0.6 + np.sin(2 * np.pi * ph * 2) * 0.25
    x = bandpass(x, 500, 4200)
    e = np.minimum(1, t / 0.03) * np.minimum(1, (dur - t) / 0.06).clip(0, 1)
    return amp * x * e


def drone(dur, root=73.42, amp=0.2):
    n = int(dur * SR)
    t = t_(n)
    x = np.zeros(n)
    for f, a in ((root, 1), (root * 1.5, 0.6), (root * 2, 0.7), (root * 3, 0.25), (root * 4, 0.18)):
        x += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * (0.8 + 0.2 * np.sin(2 * np.pi * rng.uniform(0.1, 0.3) * t))
    return amp * x / 2.7


# ------------------------------------------------------------------ score
D = 146.83
SCALE = [D * 2 ** (s / 12) for s in (0, 2, 3, 5, 7, 8, 11, 12, 14, 15)]  # harmonic minor from D
# A heroic hook (scale degrees, beats).
HOOK = [(4, 0.5), (4, 0.5), (5, 0.5), (4, 0.5), (3, 1), (2, 0.5), (3, 0.5), (4, 2), (7, 0.5), (6, 0.5), (5, 0.5), (4, 0.5), (3, 1), (1, 0.5), (2, 0.5), (0, 2)]


def main(cues_path, out_path):
    c = json.load(open(cues_path, encoding="utf8"))
    fps = c["fps"]
    total = c["frames"] / fps + 2.5
    N = int(total * SR)
    mix = np.zeros(N)

    def put(x, at, gain=1.0):
        i = int(at * SR)
        if i >= N or i + len(x) <= 0:
            return
        j = min(N, i + len(x))
        if i < 0:
            x = x[-i:]
            i = 0
        mix[i:j] += gain * x[: j - i]

    # Shot timeline.
    shots = []
    at = 0.0
    for s in c["plan"]:
        shots.append((s["name"], at, at + s["dur"]))
        at += s["dur"]
    start = {n: a for n, a, _ in shots}

    def shot_at(t):
        for n, a, b in shots:
            if a <= t < b:
                return n
        return "end-card"

    # Drone under everything, swelling at the end.
    put(drone(total), 0, 1.0)

    # Riser into the drop: the fall starts the beat at "ENTER".
    beat_from = start.get("the-fall", 3.2) + 1.2
    put(riser(beat_from - 0.2), 0.2, 0.7)
    beat_to = start.get("end-card", total) + 0.05

    # Breath before each poster reveal: drums out for a beat and a half before the reveal hit.
    reveals = [q["at"] for q in c["cues"] if q.get("hit") == "reveal"]

    def quiet(t):
        return any(r - BEAT * 1.6 < t < r for r in reveals)

    # Kuthu: 16th grid, 12/8-ish swing on the frame drum.
    step = BEAT / 4
    t = beat_from
    k = 0
    while t < beat_to:
        name = shot_at(t)
        soft = name.startswith("perch") or name in ("selector", "choice")
        mass = name.startswith("poster")
        pos = k % 16
        if not quiet(t):
            if mass:
                # Half-time thunder under the poster moment.
                if pos in (0, 8):
                    put(kick(0.7, 90, 34, 1.0), t)
                    put(thavil(0.4, 120, 0.6), t)
                if pos == 12:
                    put(snap(0.3, 0.6), t)
            elif soft:
                if pos in (0, 10):
                    put(kick(0.4, 100, 45, 0.55), t)
                if pos in (4, 12):
                    put(snap(0.15, 0.25), t)
                if pos % 2 == 0:
                    put(frame_drum(0.08, 0.08), t)
            else:
                if pos in (0, 3, 6, 10):
                    put(kick(0.45, 115, 42, 0.95), t)
                if pos in (4, 12):
                    put(snap(0.2, 0.55), t)
                    put(thavil(0.28, 210, 0.45), t)
                if pos in (7, 9, 14, 15):
                    put(thavil(0.2, 260 if pos > 12 else 180, 0.35), t)
                put(frame_drum(0.07, 0.11 if pos % 4 == 2 else 0.06), t + (0.012 if pos % 2 else 0))
        t += step
        k += 1

    # The hook on the poster beats: from each reveal to the end of the poster shots.
    for n, a, b in shots:
        if n.startswith("poster") and n.endswith(("gaze", "like", "this")):
            tt = a + 0.1
            for deg, beats in HOOK:
                if tt > b + 1.5:
                    break
                d = beats * BEAT
                put(lead_note(SCALE[deg] * 2, d * 0.96), tt)
                tt += d

    # Hits.
    for q in c["cues"]:
        h = q.get("hit")
        a = q["at"]
        if h is None:
            continue
        if h == "slam":
            put(boom(1.6, 0.9), a)
            put(brass([D, D * 1.5, D * 2], 0.6, 0.5), a)
        elif h in ("impact", "boom"):
            put(boom(2.8, 1.3), a)
            put(snap(0.25, 0.7), a)
            put(brass([D / 2, D * 0.75, D], 1.0, 0.45), a)
        elif h == "blast":
            put(boom(1.4, 0.8), a)
            put(whoosh(0.5, 0.35, up=False), a)
        elif h == "whoosh":
            put(whoosh(0.9, 0.55), a - 0.35)
        elif h == "chime":
            put(chime(), a)
        elif h == "reveal":
            put(boom(3.2, 1.4), a)
            put(brass([D, D * 1.189, D * 1.5, D * 2], 1.6, 0.6), a)
            put(chime(2.6, 1760, 0.2), a)

    # End card: three stabs and a held chord.
    ec = start.get("end-card")
    if ec is not None:
        for i, f in enumerate((D, D * 1.189, D * 1.5)):
            put(brass([f, f * 1.5, f * 2], 0.35, 0.55), ec + 0.4 + i * BEAT * 0.5)
            put(kick(0.6, 100, 38, 1.0), ec + 0.4 + i * BEAT * 0.5)
        put(boom(4.0, 1.4), ec + 0.4 + 3 * BEAT * 0.5)
        put(brass([D / 2, D, D * 1.5, D * 2], 3.5, 0.5), ec + 0.4 + 3 * BEAT * 0.5)

    # Master: gentle saturation, normalise, fade the tail.
    mix = np.tanh(mix * 0.9)
    mix /= max(1e-6, np.abs(mix).max()) / 0.8
    fade = int(1.5 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)
    # A touch of width: a short delay on one side.
    d = int(0.011 * SR)
    left = mix
    right = np.concatenate([np.zeros(d), mix[:-d]]) * 0.92 + mix * 0.08
    st = np.stack([left, right], axis=1)
    pcm = (st * 32767).astype(np.int16)
    with wave.open(out_path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"{out_path}: {total:.1f} s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
