"""Averages record-spider.mjs --blur sub-frames (fNNNNN_k.png) into motion-blurred JPEG frames
(fNNNNN.jpg) that encode.py takes. Deletes the sub-frames it has blended.
Usage: python scripts/trailer/blend.py <dir>
"""
import re
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image

d = Path(sys.argv[1])
groups = defaultdict(list)
for p in d.glob("f*_*.png"):
    m = re.fullmatch(r"(f\d+)_(\d+)\.png", p.name)
    if m:
        groups[m.group(1)].append(p)
for name, parts in sorted(groups.items()):
    acc = None
    for p in parts:
        a = np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)
        acc = a if acc is None else acc + a
    Image.fromarray(np.clip(acc / len(parts) + 0.5, 0, 255).astype(np.uint8)).save(d / f"{name}.jpg", quality=93)
    for p in parts:
        p.unlink()
print(f"{len(groups)} frames blended")
