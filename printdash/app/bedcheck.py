"""«Learn the empty bed»: a camera picture of the empty print bed is kept per printer. While the plate is
marked busy after a print, the current picture is compared with it; when they match again, someone cleared
the plate and 3D-PrintDash marks it free by itself. Everything stays local (Pillow, small grey pictures).

Files: /data/bed/<printer id>.png (reference) and <printer id>.json (noise level, time)."""
from __future__ import annotations

import io
import json
import os
import time

from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

from .config import DATA_DIR

DIR = os.path.join(DATA_DIR, "bed")
SIZE = (128, 72)         # small: ignores noise; the moving timestamp of some cameras is only a few pixels
PIXEL_DIFF = 40          # a pixel counts as changed above this brightness difference (0–255)
MIN_BRIGHT = 25          # darker pictures (light off) are not compared
EMPTY_HITS = 2           # this many matching checks in a row before the plate counts as free


def _gray(jpeg: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(jpeg)).convert("L").resize(SIZE, Image.BILINEAR)
    return img


def _norm(img: Image.Image) -> Image.Image:
    # same brightness and contrast for both pictures (light a bit brighter or darker), less sensor noise
    return ImageOps.autocontrast(img, cutoff=2).filter(ImageFilter.BoxBlur(1))


def _diff(a: Image.Image, b: Image.Image) -> float:
    """Share of changed pixels in percent: a part on the plate changes a patch of the picture clearly,
    while noise and small light changes stay below PIXEL_DIFF."""
    d = ImageChops.difference(_norm(a), _norm(b)).point(lambda v: 255 if v > PIXEL_DIFF else 0)
    return 100.0 * ImageStat.Stat(d).mean[0] / 255.0


def _paths(pid: str) -> tuple[str, str]:
    safe = "".join(c for c in pid if c.isalnum() or c in "-_") or "x"
    return os.path.join(DIR, f"{safe}.png"), os.path.join(DIR, f"{safe}.json")


def learned(pid: str) -> dict | None:
    png, meta = _paths(pid)
    if not os.path.exists(png):
        return None
    try:
        with open(meta, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {"at": os.path.getmtime(png), "noise": 0.5}


def learn(pid: str, jpegs: list[bytes]) -> dict:
    """Keep the first picture as reference; the others tell how much the camera changes by itself."""
    imgs = [_gray(j) for j in jpegs if j]
    if not imgs:
        raise ValueError("no picture")
    if ImageStat.Stat(imgs[0]).mean[0] < MIN_BRIGHT:
        raise ValueError("dark")
    noise = max((_diff(imgs[0], x) for x in imgs[1:]), default=0.5)
    os.makedirs(DIR, exist_ok=True)
    png, meta = _paths(pid)
    imgs[0].save(png)
    info = {"at": time.time(), "noise": round(noise, 2)}
    with open(meta, "w", encoding="utf-8") as fh:
        json.dump(info, fh)
    return info


def forget(pid: str) -> None:
    for path in _paths(pid):
        try:
            os.remove(path)
        except OSError:
            pass


def threshold(info: dict) -> float:
    """Allowed share of changed pixels (%): camera noise seen while learning, but at most 5 %."""
    return round(min(max(float(info.get("noise") or 0.5) * 2 + 0.5, 1.0), 4.0), 2)


def compare(pid: str, jpeg: bytes) -> dict | None:
    """{"score", "limit", "empty"} or None (not learned, picture too dark)."""
    info = learned(pid)
    if not info or not jpeg:
        return None
    png, _ = _paths(pid)
    ref = Image.open(png).convert("L")
    cur = _gray(jpeg)
    if ImageStat.Stat(cur).mean[0] < MIN_BRIGHT:
        return None
    score = _diff(ref, cur)
    limit = threshold(info)
    return {"score": round(score, 2), "limit": round(limit, 2), "empty": score <= limit}
