# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Find in pictures what the eye misses.

uv run frames.py sheet   OUT.jpg PICTURES... [--cols 5] [--width 480]     many pictures on one page, with their names
uv run frames.py contrast OUT.png PICTURES...                             original above, five times the contrast below: stains and noise on plain walls
uv run frames.py sparkle PICTURES... [--views 5]                          pixels that flash. Give groups of --views stills between which the camera moves by about a pixel
uv run frames.py flicker PICTURES...                                      patches in a film that change and change back. Prints frame numbers to look at
"""

import argparse, os
import numpy as np
from PIL import Image, ImageDraw


def sheet(a):
    w, tiles = a.width, []
    for f in a.pictures:
        im = Image.open(f).convert("RGB")
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        ImageDraw.Draw(im).text((6, 4), os.path.splitext(os.path.basename(f))[0], fill="white", stroke_width=2, stroke_fill="black")
        tiles.append(im)
    h = max(t.height for t in tiles)
    out = Image.new("RGB", (w * min(a.cols, len(tiles)), h * -(-len(tiles) // a.cols)), "white")
    for i, t in enumerate(tiles):
        out.paste(t, (i % a.cols * w, i // a.cols * h))
    out.save(a.out)


def contrast(a):
    cols = []
    for f in a.pictures:
        im = Image.open(f).convert("RGB")
        x = np.asarray(im.resize((900, round(im.height * 900 / im.width)), Image.LANCZOS)).astype(float)
        cols.append(np.vstack([x, np.clip((x - np.median(x.reshape(-1, 3), 0)) * 5 + 128, 0, 255)]))
    Image.fromarray(np.hstack(cols).astype("uint8")).save(a.out)


def sparkle(a):
    from scipy.ndimage import maximum_filter

    n, found = a.views, []
    for v in range(0, len(a.pictures) - n + 1, n):
        g = [np.asarray(Image.open(f).convert("L"), np.float32) for f in a.pictures[v : v + n]]
        top = [maximum_filter(x, 7) for x in g]  # brightest within 3 pixels: a highlight that only moved along does not count
        hit = np.max([np.minimum(g[t] - top[t - 1], g[t] - top[t + 1]) for t in range(1, n - 1)], axis=0)
        y, x = np.unravel_index(hit.argmax(), hit.shape)
        found.append((int((hit > 30).sum()), a.pictures[v], float(hit.max()), int(x), int(y)))
    for c, f, m, x, y in sorted(found, reverse=True)[:20]:
        print(f"{c:6d} px  {f}  worst {m:.0f} at x{x} y{y}")
    print(len(found), "views, flashing pixels in total:", sum(f[0] for f in found))


def flicker(a):
    small = []
    for f in a.pictures:
        im = Image.open(f)
        im.draft("RGB", (480, 270))
        small.append(np.asarray(im.convert("RGB").resize((480, 270), Image.BOX), np.float32).reshape(27, 10, 48, 10, 3).mean((1, 3)))
    x, found = np.stack(small), []
    for g in (1, 2):  # flashes of one and of two frames
        if len(x) <= 2 * g:
            continue
        away = np.abs(x[g:-g] - (x[: -2 * g] + x[2 * g :]) / 2).mean(-1)
        stays = np.abs(x[2 * g :] - x[: -2 * g]).mean(-1)
        e = away - stays / 2  # a cut or a pan stays changed, a flash comes back
        for i in np.argsort(-e.reshape(len(e), -1).max(1))[:8]:
            y, c = np.unravel_index(e[i].argmax(), e[i].shape)
            found.append((float(e[i].max()), a.pictures[i + g], f"at {c / 48:.0%} across, {y / 27:.0%} down"))
    for s, f, where in sorted(found, reverse=True)[:8]:
        print(f"{s:5.1f}  {f}  {where}")
    print(
        "Below 1 is usually noise. Above 3: look at that frame between its neighbours. A thin dark thing passing a bright wall also scores 10 to 20, and is harmless."
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    for k in ("sheet", "contrast", "sparkle", "flicker"):
        q = s.add_parser(k)
        if k in ("sheet", "contrast"):
            q.add_argument("out")
        q.add_argument("pictures", nargs="+")
        if k == "sheet":
            q.add_argument("--cols", type=int, default=5)
            q.add_argument("--width", type=int, default=480)
        if k == "sparkle":
            q.add_argument("--views", type=int, default=5)
    a = p.parse_args()
    globals()[a.cmd](a)
