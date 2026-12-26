# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pillow-heif", "numpy", "scipy", "opencv-python-headless"]
# ///
"""Pictures for checking by eye. An agent can read these; nothing here changes a cutout.

    uv run look.py sheet a.png b.png c.png --to s.jpg              # cutouts side by side on a strong background (--crop x0,y0,x1,y1 zooms every one; --bg split = half dark, half light)
    uv run look.py grid photo.jpg --crop .4,.3,.6,.5 --to g.jpg    # part of the photo under a grid of positions, for repair.py and cut.py --point. Give a cutout instead of the photo to find a flaw on it: the positions are still those in the photo
    uv run look.py overlay cutouts --to check/                     # every photo with what was kept in colour and what was dropped in blue: shows lost hands and hats
"""
import argparse, json, pathlib
import cv2, numpy as np
from PIL import Image, ImageDraw
import cutlib as L

four = lambda s: [float(v) for v in s.split(",")]


def part(im, c): return im.crop((round(c[0] * im.width), round(c[1] * im.height), round(c[2] * im.width), round(c[3] * im.height))) if c else im


def sheet(files, to, crop, bg, cols, h):
    ims = []
    for f in files:
        im = part(Image.open(f).convert("RGBA"), crop); k = h / im.height; k = min(k, 1.4 * h / im.width); im = im.convert("RGBa").resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert("RGBA"); b = Image.new("RGBA", im.size, "#101418" if bg == "split" else bg)
        if bg == "split": b.paste("#f4f4f4", (0, 0, im.width // 2, im.height))
        b.alpha_composite(im); ims.append((f"{f.parent.name}/{f.name}", b.convert("RGB")))
    w = max(i.width for _, i in ims) + 8; cols = min(cols, len(ims)); S = Image.new("RGB", (cols * w, -(-len(ims) // cols) * (h + 26)), "white"); D = ImageDraw.Draw(S)
    for n, (t, i) in enumerate(ims): x, y = n % cols * w, n // cols * (h + 26); D.text((x + 2, y + 3), t, fill="black", font_size=14); S.paste(i, (x, y + 22))
    S.save(to, quality=90)


def grid(photo, to, crop, turn, lines=10):
    meta = photo.with_name("info.json"); c = crop or [0, 0, 1, 1]
    if meta.exists():    # a cutout: show it on pink, but still write positions in the photo, which is what repair.py wants
        i = json.loads(meta.read_text("utf-8")); a = next(a for a in i["assets"] if a["file"] == photo.name); im = Image.new("RGBA", i["photo_size"], "#e0218a"); im.alpha_composite(Image.open(photo), tuple(a["position_in_photo"])); im = im.convert("RGB")
        (x, y), (w, h), (W, H) = a["position_in_photo"], a["size"], i["photo_size"]; c = crop or [max(0, x / W - .01), max(0, y / H - .01), min(1, (x + w) / W + .01), min(1, (y + h) / H + .01)]
    else: im = L.load_photo(photo, turn)
    v = part(im, c); k = 1600 / max(v.size); v = v.resize((round(v.width * k), round(v.height * k)), Image.LANCZOS); D = ImageDraw.Draw(v)
    for axis, (a, b, n) in enumerate(((c[0], c[2], v.width), (c[1], c[3], v.height))):
        for i in range(lines):
            p = i * n / lines; D.line((p, 0, p, v.height) if axis == 0 else (0, p, v.width, p), fill="#ffe600" if i % 2 else "#ff3030"); D.text((p + 3, 2) if axis == 0 else (3, p + 2 + 18 * (i == 0)), f"{a + i * (b - a) / lines:.4f}".rstrip("0"), fill="white", stroke_width=2, stroke_fill="black", font_size=15)
    v.save(to, quality=92)


def overlay(root, to, only):
    to.mkdir(parents=True, exist_ok=True); done = []; [f.unlink() for f in to.glob("[0-9][0-9].jpg")]; size = 760 if sum(not only or any(s in f.parent.name for s in only) for f in root.glob("*/info.json")) > 2 else 1200
    for f in sorted(root.glob("*/info.json")):
        i = json.loads(f.read_text("utf-8")); d = f.parent.name
        if (only and not any(s in d for s in only)) or not i["assets"]: continue
        if not (im := L.open_photo(i, f.parent)): print(f"{d}: the photo is gone or has changed, skipped"); continue
        W, H = im.size; k = size / max(W, H); w, h = round(W * k), round(H * k); g = np.array(im.resize((w, h), Image.LANCZOS)).astype("f4"); U = np.zeros((h, w), "f4")
        for a in i["assets"]:
            al = Image.open(f.parent / a["file"]).getchannel("A"); x, y = a["position_in_photo"]; c = Image.new("L", (w, h)); c.paste(al.resize((max(1, round(al.width * k)), max(1, round(al.height * k))), Image.BOX), (round(x * k), round(y * k))); U = np.maximum(U, np.array(c) / 255.)
        v = (g * U[..., None] + (g * .45 + np.array([20, 60, 130])) * (1 - U[..., None])).clip(0, 255).astype("u1").copy(); edges, _ = cv2.findContours((U > .5).astype("u1"), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE); cv2.drawContours(v, edges, -1, (0, 255, 0), 1)
        q = Image.new("RGB", (size, size + 22), "white"); q.paste(Image.fromarray(v), (0, 22)); ImageDraw.Draw(q).text((3, 3), d, fill="black", font_size=14); done.append(q)
    for n in range(0, len(done), 6):
        t = done[n:n+6]; S = Image.new("RGB", (min(3, len(t)) * (size + 10), -(-len(t) // 3) * (size + 32)), "white"); [S.paste(q, (j % 3 * (size + 10), j // 3 * (size + 32))) for j, q in enumerate(t)]; S.save(to / f"{n // 6 + 1:02}.jpg", quality=88)
    print(f"{len(done)} photos on {-(-len(done) // 6)} pages in {to}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); s = ap.add_subparsers(dest="do", required=True)
    a = s.add_parser("sheet"); a.add_argument("files", nargs="+", type=pathlib.Path); a.add_argument("--to", type=pathlib.Path, default="sheet.jpg"); a.add_argument("--crop", type=four); a.add_argument("--bg", default="#e0218a"); a.add_argument("--cols", type=int, default=4); a.add_argument("--height", type=int, default=560)
    a = s.add_parser("grid"); a.add_argument("photo", type=pathlib.Path); a.add_argument("--crop", type=four); a.add_argument("--to", type=pathlib.Path, default="grid.jpg"); a.add_argument("--rotate", type=float, default=0)
    a = s.add_parser("overlay"); a.add_argument("cutouts", type=pathlib.Path); a.add_argument("--to", type=pathlib.Path, default="check"); a.add_argument("--only", nargs="*", default=[])
    o = ap.parse_args()
    if o.do == "sheet": sheet(o.files, o.to, o.crop, o.bg, o.cols, o.height); print(o.to)
    elif o.do == "grid": grid(o.photo, o.to, o.crop, o.rotate); print(o.to)
    else: overlay(o.cutouts, o.to, o.only)
