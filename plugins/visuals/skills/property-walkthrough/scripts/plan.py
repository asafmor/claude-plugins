# /// script
# requires-python = ">=3.10"
# dependencies = ["pymupdf", "pillow", "numpy"]
# ///
"""Look at plans and brochures.

uv run plan.py pages  FILE.pdf OUTDIR [--width 1600]        every page as a picture, plus all text in one file
uv run plan.py images FILE.pdf OUTDIR [--min 250]           embedded pictures at their own size (swatches, renders)
uv run plan.py crop   FILE.pdf PAGE X0 Y0 X1 Y1 OUT.png [--width 2000]     part of a page; corners as fractions 0..1
uv run plan.py rects  FILE.pdf PAGE [--scale PT_PER_METRE] [--origin X,Y] [--min 3]
                                                            a drawn (vector) plan: its filled shapes, lines and texts with exact corners
uv run plan.py overlay FILE.pdf PAGE X0 Y0 PT_PER_METRE TOP.png PX_PER_METRE OUT.png
                                                            the plan in magenta over app.plan(); X0 Y0 is the point of the page under the
                                                            picture's upper left corner. Every wall, door and window must coincide
uv run plan.py runs   PICTURE.png [--every 40] [--dark 95] [--min 10] [--scale PX_PER_METRE] [--origin X,Y]
                                                            where walls start and end along rows and columns
"""

import argparse, os, sys


def pages(a):
    import pymupdf

    os.makedirs(a.out, exist_ok=True)
    d = pymupdf.open(a.file)
    with open(f"{a.out}/text.txt", "w", encoding="utf-8") as t:
        for i, p in enumerate(d, 1):
            z = a.width / p.rect.width
            p.get_pixmap(matrix=pymupdf.Matrix(z, z)).save(f"{a.out}/p{i:03d}.png")
            t.write(f"\n===== page {i}\n{p.get_text()}")
    print(len(d), "pages in", a.out)


def images(a):
    import pymupdf

    os.makedirs(a.out, exist_ok=True)
    d, seen = pymupdf.open(a.file), set()
    for i, p in enumerate(d, 1):
        for im in p.get_images(full=True):
            if im[0] in seen or min(im[2], im[3]) < a.min:
                continue
            seen.add(im[0])
            pm = pymupdf.Pixmap(d, im[0])
            if pm.colorspace is None or pm.colorspace.n > 3:  # CMYK from print files
                pm = pymupdf.Pixmap(pymupdf.csRGB, pm) if pm.colorspace else pm
            name = f"{a.out}/p{i:03d}_x{im[0]}_{im[2]}x{im[3]}.png"
            pm.save(name)
            print(name)


def crop(a):
    import pymupdf

    p = pymupdf.open(a.file)[a.page - 1]
    r = p.rect
    c = pymupdf.Rect(r.width * a.x0, r.height * a.y0, r.width * a.x1, r.height * a.y1)
    z = a.width / c.width
    p.get_pixmap(matrix=pymupdf.Matrix(z, z), clip=c).save(a.out)
    print(a.out, "| vector drawings on this page:", len(p.get_drawings()), "(many: try rects, it is exact)")


def rects(a):
    import pymupdf

    p = pymupdf.open(a.file)[a.page - 1]
    ox, oy = (float(v) for v in a.origin.split(","))
    at = lambda b: "  ".join(f"{(v - o) / a.scale:9.3f}" for v, o in zip(b, (ox, oy, ox, oy)))
    hexa = lambda c: "-" if c is None else "#" + "".join(f"{round(v * 255):02x}" for v in c)
    print("       x0         y0         x1         y1   fill / line")
    for d in p.get_drawings():
        r = d["rect"]
        if max(r.width, r.height) >= a.min:
            print(at(r), " ", hexa(d["fill"]), hexa(d["color"]))
    for b in p.get_text("dict")["blocks"]:
        for q in b.get("lines", []):
            print(at(q["bbox"]), " ", "".join(s["text"] for s in q["spans"]))


def overlay(a):
    import numpy as np, pymupdf
    from PIL import Image

    im = np.asarray(Image.open(a.top).convert("RGB")).astype(float)
    h, w = im.shape[:2]
    z = a.px / a.scale
    m = pymupdf.Matrix(z, z)
    q = Image.new("RGB", (w, h), "white")  # the picture may reach over the edge of the page
    pm = pymupdf.open(a.file)[a.page - 1].get_pixmap(matrix=m)
    q.paste(Image.frombytes("RGB", (pm.width, pm.height), pm.samples), (round(-a.x0 * z), round(-a.y0 * z)))
    ink = np.asarray(q).min(2) < 200
    im[ink] = im[ink] * 0.45 + np.array([255, 0, 160]) * 0.55
    Image.fromarray(im.clip(0, 255).astype("uint8")).save(a.out)
    print(a.out)


def find_runs(dark, least):
    """[(start, end)] of the dark stretches in one row or column"""
    import numpy as np

    d = np.diff(np.concatenate([[0], dark.astype(int), [0]]))
    return [(int(s), int(e)) for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0]) if e - s >= least]


def runs(a):
    import numpy as np
    from PIL import Image

    im = np.asarray(Image.open(a.file).convert("RGB")).astype(int)
    dark = (im.max(2) < a.dark) & (im.max(2) - im.min(2) < 14)  # dark and grey: furniture and text in colour drop out
    h, w = dark.shape
    ox, oy = (float(v) for v in a.origin.split(","))
    show = lambda r, o: "  ".join(f"{(s - o) / a.scale:.3f}..{(e - o) / a.scale:.3f}" if a.scale != 1 else f"{s}..{e}" for s, e in r)
    print(f"picture {w} x {h}" + (f", in metres from pixel {ox:g},{oy:g}" if a.scale != 1 else ", in pixels"))
    for y in range(a.every // 2, h, a.every):
        if r := find_runs(dark[y], a.min):
            print("row", y, " ", show(r, ox))
    for x in range(a.every // 2, w, a.every):
        if r := find_runs(dark[:, x], a.min):
            print("col", x, " ", show(r, oy))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("pages")
    q.add_argument("file")
    q.add_argument("out")
    q.add_argument("--width", type=int, default=1600)
    q = s.add_parser("images")
    q.add_argument("file")
    q.add_argument("out")
    q.add_argument("--min", type=int, default=250)
    q = s.add_parser("crop")
    q.add_argument("file")
    q.add_argument("page", type=int)
    for k in ("x0", "y0", "x1", "y1"):
        q.add_argument(k, type=float)
    q.add_argument("out")
    q.add_argument("--width", type=int, default=2000)
    q = s.add_parser("rects")
    q.add_argument("file")
    q.add_argument("page", type=int)
    q.add_argument("--scale", type=float, default=1)
    q.add_argument("--origin", default="0,0")
    q.add_argument("--min", type=float, default=3)
    q = s.add_parser("overlay")
    q.add_argument("file")
    q.add_argument("page", type=int)
    for k in ("x0", "y0", "scale"):
        q.add_argument(k, type=float)
    q.add_argument("top")
    q.add_argument("px", type=float)
    q.add_argument("out")
    q = s.add_parser("runs")
    q.add_argument("file")
    q.add_argument("--every", type=int, default=40)
    q.add_argument("--dark", type=int, default=95)
    q.add_argument("--min", type=int, default=10)
    q.add_argument("--scale", type=float, default=1)
    q.add_argument("--origin", default="0,0")
    a = p.parse_args()
    globals()[a.cmd](a)
