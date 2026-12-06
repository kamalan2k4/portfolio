"""Bakes a front-facing portrait onto the human hero's head texture (Ready Player Me avatar,
public/models/kamalan.glb): every texel of the head's skin texture is traced back to its point on
the head mesh (bind pose), and that point is projected into the photo through matched landmarks
(eyes, brows, nose base, mouth, chin), so the photo's features land on the mesh's features. The
photo is feathered into the rest of the head, the avatar's painted beard is cleared outside it,
and all the skin is recoloured to the photo's tone (head texture and body colour).

Usage: python scripts/face/bake_face.py <portrait.jpg> [out.jpg]
Writes public/models/kamalan-face.jpg and prints the body skin colour for the loader.
The portrait itself is not kept in the repo; the landmark numbers below are for it.
"""

import io
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

GLB = "public/models/kamalan.glb"
photo_path = sys.argv[1]
out_path = sys.argv[2] if len(sys.argv) > 2 else "public/models/kamalan-face.jpg"

# Landmarks in the portrait (pixels) and on the head mesh (metres, bind pose).
PHOTO = {
    "eye_l": (265.0, 253.3),  # the subject's right eye, on the viewer's left
    "eye_r": (345.0, 254.0),
    "brow_y": 230.0,
    "hair_y": 183.0,
    "nose_base_y": 296.7,
    "mouth_y": 327.0,
    "chin_y": 390.0,
}
MESH = {"eye_x": 0.0308, "eye_y": 1.7253, "brow_y": 1.745, "hair_y": 1.781, "nose_base_y": 1.6735, "mouth_y": 1.655, "chin_y": 1.610}
# Face region in the portrait: an oval round the face, feathered.
OVAL = {"cx": 302.0, "cy": 298.0, "rx": 84.0, "ry": 112.0, "feather": 18.0}
# Where to sample skin tone in the portrait (cheeks and forehead, away from beard and eyes).
SKIN_SAMPLES = [(330, 288, 8), (272, 288, 8), (305, 205, 8)]
# The skin tone used everywhere (a light wheatish tone, a little fairer than the photo's warm
# studio light). The photo contributes its features, not its colour or lighting.
TARGET_SKIN = np.array([0.85, 0.63, 0.49])


def read_glb():
    b = open(GLB, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20 : 20 + n])
    return b, j, 20 + n + 8


def accessor(b, j, base, i):
    a = j["accessors"][i]
    bv = j["bufferViews"][a["bufferView"]]
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a["componentType"]]
    off = base + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    size = np.dtype(dt).itemsize * comps
    stride = bv.get("byteStride") or size
    if stride != size:
        # Interleaved vertex data: take this attribute's bytes out of each vertex.
        raw = np.frombuffer(b, dtype=np.uint8, count=stride * (a["count"] - 1) + size, offset=off)
        rows = np.lib.stride_tricks.as_strided(raw, shape=(a["count"], size), strides=(stride, 1))
        return rows.copy().view(dt).reshape(a["count"], comps).astype(np.float64)
    return np.frombuffer(b, dtype=dt, count=a["count"] * comps, offset=off).reshape(a["count"], comps).astype(np.float64)


def image(b, j, base, i):
    bv = j["bufferViews"][j["images"][i]["bufferView"]]
    o = base + bv.get("byteOffset", 0)
    return Image.open(io.BytesIO(b[o : o + bv["byteLength"]])).convert("RGB")


def main():
    b, j, base = read_glb()
    mesh = next(m for m in j["meshes"] if m["name"] == "Wolf3D_Head")
    prim = mesh["primitives"][0]
    P = accessor(b, j, base, prim["attributes"]["POSITION"])
    N = accessor(b, j, base, prim["attributes"]["NORMAL"])
    UV = accessor(b, j, base, prim["attributes"]["TEXCOORD_0"])
    I = accessor(b, j, base, prim["indices"]).astype(np.int64).reshape(-1, 3)
    mat = j["materials"][prim["material"]]
    src = j["textures"][mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    tex = np.asarray(image(b, j, base, src), dtype=np.float64) / 255.0
    H, W = tex.shape[:2]

    # 1. Rasterise the head in UV space: each texel's 3D position and normal (cached: slow).
    import os

    cache = os.environ.get("FACE_CACHE")
    if cache and os.path.exists(cache):
        z = np.load(cache)
        pos, nor = z["pos"], z["nor"]
        I = I[:0]
    else:
        pos = np.full((H, W, 3), np.nan)
        nor = np.zeros((H, W, 3))
    for tri in I:
        uv = UV[tri] * [W, H]
        x0, y0 = np.floor(uv.min(0)).astype(int)
        x1, y1 = np.ceil(uv.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = uv
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        w0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        w1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -0.01) & (w1 >= -0.01) & (w2 >= -0.01)
        if not inside.any():
            continue
        wv = np.stack([w0, w1, w2], -1)[inside]
        yy, xx = (ys[inside] - 0.5).astype(int), (xs[inside] - 0.5).astype(int)
        pos[yy, xx] = wv @ P[tri]
        nor[yy, xx] = wv @ N[tri]
    if cache and not os.path.exists(cache):
        np.savez(cache, pos=pos, nor=nor)
    has = ~np.isnan(pos[..., 0])

    # 2. Mesh point -> portrait pixel.
    ex = (PHOTO["eye_l"][0] + PHOTO["eye_r"][0]) / 2
    sx = (PHOTO["eye_r"][0] - PHOTO["eye_l"][0]) / (2 * MESH["eye_x"])
    eye_py = (PHOTO["eye_l"][1] + PHOTO["eye_r"][1]) / 2
    ys_mesh = [MESH["chin_y"], MESH["mouth_y"], MESH["nose_base_y"], MESH["eye_y"], MESH["brow_y"], MESH["hair_y"]]
    ys_photo = [PHOTO["chin_y"], PHOTO["mouth_y"], PHOTO["nose_base_y"], eye_py, PHOTO["brow_y"], PHOTO["hair_y"]]

    def to_py(y):
        out = np.interp(y, ys_mesh, ys_photo)
        lo = y < ys_mesh[0]
        hi = y > ys_mesh[-1]
        s_lo = (ys_photo[1] - ys_photo[0]) / (ys_mesh[1] - ys_mesh[0])
        s_hi = (ys_photo[-1] - ys_photo[-2]) / (ys_mesh[-1] - ys_mesh[-2])
        out[lo] = ys_photo[0] + (y[lo] - ys_mesh[0]) * s_lo
        out[hi] = ys_photo[-1] + (y[hi] - ys_mesh[-1]) * s_hi
        return out

    photo = Image.open(photo_path).convert("RGB")
    ph = np.asarray(photo, dtype=np.float64) / 255.0
    # Keep the features, drop the photo's lighting and colour cast: divide by a broad local
    # average of the skin (background excluded) and multiply by the target tone.
    skin_m = ((ph.mean(-1) < 0.86) | ((ph.max(-1) - ph.min(-1)) > 0.1)).astype(np.float64)

    def blur(a, r):
        im = Image.fromarray((np.clip(a, 0, 1) * 65535).astype(np.uint16)) if a.ndim == 2 else None
        if im is not None:
            return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), dtype=np.float64) / 255.0
        return np.stack([blur(a[..., c], r) for c in range(a.shape[-1])], -1)

    local = blur(ph * skin_m[..., None], 14) / np.maximum(1e-3, blur(skin_m, 14))[..., None]
    # Brightness detail only (a little of the photo's colour for lips and eyes), softened.
    lum = lambda a: a @ np.array([0.3, 0.55, 0.15])
    r_l = np.clip(lum(ph) / np.maximum(0.05, lum(local)), 0.15, 1.35) ** 0.85
    r_c = np.clip(ph / np.maximum(0.05, local), 0.15, 1.5) / np.maximum(0.05, np.clip(lum(ph) / np.maximum(0.05, lum(local)), 0.15, 1.5))[..., None]
    ph = np.clip(TARGET_SKIN * r_l[..., None] * (0.8 + 0.2 * r_c), 0, 1)
    PH, PW = ph.shape[:2]
    px = np.where(has, ex + pos[..., 0] * sx, -1)
    py = np.where(has, to_py(np.nan_to_num(pos[..., 1])), -1)

    def sample(img, x, y):
        x = np.clip(x, 0, img.shape[1] - 1.001)
        y = np.clip(y, 0, img.shape[0] - 1.001)
        x0 = np.floor(x).astype(int)
        y0 = np.floor(y).astype(int)
        fx = (x - x0)[..., None]
        fy = (y - y0)[..., None]
        a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
        c = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
        return a * (1 - fy) + c * fy

    proj = sample(ph, px, py)

    # 3. Blend weight: inside the face oval, facing forward, on the front of the head.
    d = np.sqrt(((px - OVAL["cx"]) / OVAL["rx"]) ** 2 + ((py - OVAL["cy"]) / OVAL["ry"]) ** 2)
    r_px = (d - 1) * min(OVAL["rx"], OVAL["ry"])
    w_oval = np.clip(1 - (r_px + OVAL["feather"]) / OVAL["feather"], 0, 1)
    nz = nor[..., 2] / np.maximum(1e-6, np.linalg.norm(nor, axis=-1))
    w_front = np.clip((nz - 0.15) / 0.35, 0, 1)
    # Never take the photo's white background.
    bright = proj.mean(-1)
    sat = proj.max(-1) - proj.min(-1)
    w_bg = np.clip(1 - (bright - 0.82) / 0.08, 0, 1) * np.clip(sat / 0.08, 0, 1)
    w_bg = np.maximum(w_bg, (bright < 0.82).astype(float))
    vv = np.arange(H)[:, None] / H + np.zeros((1, W))
    w_island = (vv < 0.7).astype(float)
    w_z = np.clip((np.nan_to_num(pos[..., 2]) - 0.06) / 0.03, 0, 1)
    w = np.where(has, w_oval * w_front * w_bg * w_island * w_z, 0.0)
    if os.environ.get("FACE_DEBUG"):
        for nm, a in (("has", has.astype(float)), ("oval", w_oval), ("front", w_front), ("bg", w_bg), ("w", w)):
            print(nm, "mean over head", float(np.mean(a[has])) if has.any() else 0)
        print("px range", np.nanmin(px[has]), np.nanmax(px[has]), "py range", np.nanmin(py[has]), np.nanmax(py[has]))
    wimg = Image.fromarray((w * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(8))
    w = np.asarray(wimg, dtype=np.float64)[..., None] / 255.0

    # 4. Skin tone: recolour the avatar's skin to the portrait's.
    def mean_patch(img, x, y, r):
        return img[int(y - r) : int(y + r), int(x - r) : int(x + r)].reshape(-1, 3).mean(0)

    skin_photo = TARGET_SKIN
    # The avatar's own skin: texels on the cheeks (bright, not beard/hair).
    lum = tex.mean(-1)
    cheek = has & (lum > np.percentile(lum[has], 60)) & (nz > 0.3)
    skin_avatar = tex[cheek].mean(0)
    # Same hue all over the head: the avatar's shading, in the target tone.
    lum_t = tex @ np.array([0.3, 0.55, 0.15])
    l_skin = skin_avatar @ np.array([0.3, 0.55, 0.15])
    base = np.clip(skin_photo * np.clip(lum_t / l_skin, 0, 1.3)[..., None], 0, 1)
    # Clear the avatar's painted beard and stubble (dark texels below the eyes) to plain skin.
    lower = np.zeros((H, W), bool)
    lower[has] = pos[has][:, 1] < MESH["eye_y"] - 0.025
    rel = base.mean(-1) / skin_photo.mean()
    beard = lower & (rel < 0.9)
    soft = Image.fromarray((beard * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(5))
    k = np.asarray(soft, dtype=np.float64)[..., None] / 255.0
    base = base * (1 - k) + skin_photo * k * 0.97


    out = base * (1 - w) + proj * w
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(out_path, quality=92)
    print("wrote", out_path)
    print("skin", "#%02x%02x%02x" % tuple(int(c * 255) for c in skin_photo))


if __name__ == "__main__":
    main()
