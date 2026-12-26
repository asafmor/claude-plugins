# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy", "opencv-python-headless", "pymatting"]
# ///
"""Finish cutouts: light, contrast, colour, sharpness, edges, paper border, outline, shadow, size. Plain arithmetic, no AI, no graphics card. Always writes a new file.

    uv run adjust.py cutouts/beach/anna.png --light 12               # -> anna_light.png (and anna_light_paper.png)
    uv run adjust.py a.png b.png --match ref.png                     # bring faces to the lightness of the face in ref.png
    uv run adjust.py anna.png --dark 10 --contrast .2 --as evening   # -> anna_evening.png
    uv run adjust.py mug.png --shadow --square 1600 --background '#ffffff' --to shop/mug.jpg
    uv run adjust.py cutouts --dark-faces                            # changes nothing: lists faces that are dark, for a person to judge

--light, --dark and --match look at the middle of the picture. For a whole person, give the head with --key: --key anna_head.png
"""
import argparse, json, pathlib
import cv2, numpy as np
from PIL import Image
import cutlib as L

SHARP = {"light": [(1.4, .5)], "medium": [(1.5, .5), (4, .5)], "strong": [(1.6, .7), (5, .8)]}


def edge(x, by, soft):
    """by > 0 trims that many pixels off the edge (a leftover rim), by < 0 widens it. soft blurs it."""
    a = x[..., 3].astype("f4")
    if by: k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * int(np.ceil(abs(by))) + 1,) * 2); b = (cv2.erode if by > 0 else cv2.dilate)(a, k); t = abs(by) / np.ceil(abs(by)); a = a * (1 - t) + b * t
    if soft: a = np.minimum(a, cv2.GaussianBlur(a, (0, 0), soft)) if by >= 0 else cv2.GaussianBlur(a, (0, 0), soft)
    return np.dstack([x[..., :3], a.clip(0, 255).round().astype("u1")])


def over(top, under):
    """Two RGBA pictures of one size, top on under."""
    a, b = top[..., 3:] / 255., under[..., 3:] / 255.; o = a + b * (1 - a)
    return np.dstack([(top[..., :3] * a + under[..., :3] * b * (1 - a)) / np.maximum(o, 1e-6), o * 255]).clip(0, 255).round().astype("u1")


def pad(x, n): return cv2.copyMakeBorder(x, n, n, n, n, cv2.BORDER_CONSTANT)


def ring(x, width, color):
    """A clean, even outline, like a sticker."""
    x = pad(x, int(np.ceil(width)) + 2); d = L.dist(x[..., 3] > 127); x[d > width, 3] = 0; return over(x, np.dstack([np.full(x.shape[:2] + (3,), color, "u1"), ((width - d + .5).clip(0, 1) * 255).astype("u1")]))


def shadow(x, kind, strength=.35):
    """drop = floating a little above the page, ground = standing on a floor. Painted, so it only suits flat backgrounds."""
    s = max(x.shape[:2]); x = pad(x, int(.09 * s)); a = x[..., 3].astype("f4") / 255; H, W = a.shape; ys, xs = np.where(a > .5)
    if kind == "drop": d = cv2.GaussianBlur(cv2.warpAffine(a, np.float32([[1, 0, .012 * s], [0, 1, .02 * s]]), (W, H)), (0, 0), .018 * s) * strength
    else:    # dark where the lowest part touches, fading quickly
        foot = a[int(ys.max() - .06 * np.ptp(ys)):ys.max() + 1].max(0); d = np.zeros_like(a); y = ys.max(); t = max(2, int(.02 * s)); d[max(0, y - t):min(H, y + t)] = foot; d = np.maximum(cv2.GaussianBlur(d, (0, 0), sigmaX=.02 * s, sigmaY=.011 * s) * strength * 1.8, 0)
    return over(x, np.dstack([np.zeros_like(x[..., :3]), (d * 255).clip(0, 255).round().astype("u1")]))


def fit(im, size=None, square=None, margin=.06):
    """size = longest side. square = centred on a square canvas with a margin."""
    if square:
        b = im.getchannel("A").point(lambda v: 255 * (v > 5)).getbbox() or (0, 0, *im.size); im = im.crop(b); n = round(square * (1 - 2 * margin)); k = n / max(im.size); im = resize(im, k); c = Image.new("RGBA", (square, square)); c.paste(im, ((square - im.width) // 2, (square - im.height) // 2)); return c
    return resize(im, size / max(im.size)) if size else im


def scale(x, o, w):
    """How much fit() will shrink the picture, so that an outline of w pixels is w pixels wide in the finished file."""
    ys, xs = np.where(x[..., 3] > 5); n = max(np.ptp(ys), np.ptp(xs)) + 1
    return max(.01, (round(o.square * (1 - 2 * o.margin)) - 2 * w) / n if o.square else (o.size - 2 * w - 4) / max(x.shape[:2]) if o.size else 1)


def resize(im, k):    # with premultiplied colour, so no dark rim appears
    return im.convert("RGBa").resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert("RGBA")


def dark_faces(root, below=45):
    """Heads by lightness, darkest first, next to the same person's usual lightness. A low number alone means nothing: skin differs, so compare a face with the same face elsewhere."""
    rows = []
    for f in root.glob("*/info.json"):
        for a in json.loads(f.read_text("utf-8"))["assets"]:
            if a["kind"] == "head" and (t := L.tone_of(np.array(Image.open(f.parent / a["file"])))): rows.append((t[0], a["people"][0], f"{f.parent.name}/{a['file']}"))
    usual = {w: float(np.median([l for l, p, _ in rows if p == w])) for _, w, _ in rows}; count = {w: sum(p == w for _, p, _ in rows) for w in usual}
    for l, w, f in sorted(rows):
        known = count[w] > 2 and not (w[0] == "p" and w[1:].isdigit())
        if l < usual[w] - 8 if known else l < below: print(f"{l:5.0f}  {f}" + (f"   {w} is usually {usual[w]:.0f}: --light {usual[w] - l:.0f}" if known else "   no other photos to compare with: look at it"))


if __name__ == "__main__":
    colour = lambda s: tuple(int(s.lstrip("#")[i:i+2], 16) for i in (0, 2, 4)); ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); A = ap.add_argument
    A("files", nargs="+", type=pathlib.Path); A("--as", dest="suffix", help="word added to the file name; default: light, dark, sharp, or edit"); A("--to", type=pathlib.Path, help="exact output file (one input only); png, webp or jpg")
    A("--light", type=float, default=0, help="lightness steps, 5 to 25"); A("--dark", type=float, default=0); A("--match", type=pathlib.Path); A("--key", type=pathlib.Path, help="picture whose middle is measured, usually the _head file")
    A("--contrast", type=float, default=0, help="-.4 to .5"); A("--saturation", type=float, default=0, help="-1 (black and white) to .5"); A("--warmth", type=float, default=0, help="-15 to 15"); A("--sharpen", help="light, medium, strong, or radius:strength,...")
    A("--trim-edge", type=float, default=0, help="pixels to take off the edge; negative widens"); A("--soft-edge", type=float, default=0); A("--outline", help="width or width,#colour; pixels in the finished file"); A("--paper", help="only a paper version: width in percent of the size, or width,#colour"); A("--no-paper", action="store_true", help="skip the automatic paper version"); A("--shadow", nargs="?", const="drop", choices=["drop", "ground"])
    A("--size", type=int, help="longest side in pixels"); A("--square", type=int); A("--margin", type=float, default=.06); A("--quality", type=int, default=92, help="for webp and jpg"); A("--flip", action="store_true", help="mirror; never where text or a wedding ring's hand shows"); A("--background", help="#colour or a picture"); A("--dark-faces", action="store_true")
    o = ap.parse_args()
    if o.dark_faces: [dark_faces(f) for f in o.files]; raise SystemExit
    if o.to and len(o.files) > 1: ap.error("--to takes one input")
    for f in [*o.files, *filter(None, (o.key, o.match))]:
        if not f.is_file(): ap.error(f"there is no file {f}")
    for f in o.files:
        im = Image.open(f)
        if im.mode != "RGBA": ap.error(f"{f} has no transparency: cut it first")
        x = np.array(im); key = L.tone_of(np.array(Image.open(o.key).convert("RGBA")) if o.key else x)
        if o.light or o.dark or o.match:
            if not key: ap.error(f"{f}: nothing solid in the middle to measure; use --key")
            goal = key[0] + o.light - o.dark
            if o.match:
                ref = L.tone_of(np.array(Image.open(o.match).convert("RGBA")))
                if not ref: ap.error(f"{o.match}: nothing solid in the middle to measure")
                goal = ref[0]
            x = L.relight(x, key[0], min(max(goal, 5), 92))
        if o.contrast: x = L.contrast(x, o.contrast)
        if o.saturation or o.warmth: x = L.colour(x, o.saturation, o.warmth)
        if o.sharpen: x = L.sharpen(x, SHARP.get(o.sharpen) or [tuple(map(float, s.split(":"))) for s in o.sharpen.split(",")])
        if o.trim_edge or o.soft_edge: x = edge(x, o.trim_edge, o.soft_edge)
        if o.flip: x = x[:, ::-1].copy()
        tone_only = not (o.outline or o.paper or o.shadow or o.size or o.square or o.background or o.flip)
        if o.paper: w, _, c = o.paper.partition(","); x = L.paper(x, 0, float(w) / 100, colour(c) if c else L.PAPER_COLOR)
        if o.outline: w, _, c = o.outline.partition(","); x = ring(x, float(w) / scale(x, o, float(w)), colour(c or "#ffffff"))
        if o.shadow: x = shadow(x, o.shadow)
        out = fit(Image.fromarray(x), o.size, o.square, o.margin)
        if o.background:
            bg = Image.new("RGBA", out.size, o.background) if o.background.startswith("#") else Image.open(o.background).convert("RGBA").resize(out.size, Image.LANCZOS); bg.alpha_composite(out); out = bg
        name = o.suffix or ("light" if o.light else "dark" if o.dark else "matched" if o.match else "sharp" if o.sharpen else "edit"); dst = o.to or f.with_name(f"{f.stem}_{name}.png")
        if dst.resolve() == f.resolve(): ap.error("this would overwrite the original")
        dst.parent.mkdir(parents=True, exist_ok=True); flat = dst.suffix.lower() in {".jpg", ".jpeg"}
        if flat and not o.background: ap.error("a jpg cannot be transparent: add --background or use png or webp")
        (out.convert("RGB") if flat else out).save(dst, quality=o.quality); files = {name: dst.name}
        if tone_only and not o.no_paper and not o.to: p = dst.with_name(dst.stem + "_paper.png"); Image.fromarray(L.paper(x)).save(p); files[name + "_paper"] = p.name
        meta = f.with_name("info.json")    # tell the catalogue about it
        if meta.exists() and not o.to:
            info = json.loads(meta.read_text("utf-8"))
            for a in info["assets"]:
                if a["file"] == f.name: a.setdefault("versions", {}).update(files); L.write_info(f.parent, info)
        print(dst, f"{out.width}x{out.height}, {dst.stat().st_size / 1024:.0f} KB" + (f", key lightness {key[0]:.0f} -> {t[0]:.0f}" if key and (o.light or o.dark or o.match) and (t := L.tone_of(L.relight(np.array(Image.open(o.key).convert('RGBA')), key[0], min(max(goal, 5), 92)) if o.key else x)) else ""))
