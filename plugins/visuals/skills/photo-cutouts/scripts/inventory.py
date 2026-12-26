# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pillow-heif", "numpy", "opencv-python-headless", "scipy", "pyyaml"]
# ///
"""First look at a pile of photos: what is there, what is double, what is too small or soft. Reads only; never renames, moves or deletes.

    uv run inventory.py photos/ [more folders] --to work/

Writes work/inventory.json (path, sha256, size, date and where it came from, sharpness, copies), work/index-draft.yaml (a start for index.yaml)
and work/pages/*.jpg, numbered thumbnails for a quick look at everything.
"""
import argparse, collections, hashlib, json, pathlib, re
import cv2, numpy as np, yaml
from PIL import Image, ImageDraw
import cutlib as L


def when(path, exif):
    """(date, source). A camera date beats a date in the name; the file's own date is worthless after copying, so it is not used."""
    for k, tag in ((36867, "camera"), (36868, "scanned or saved"), (306, "last edited")):
        s = str(exif.get_ifd(0x8769).get(k) or exif.get(k) or ""); m = re.match(r"(\d{4})\D(\d\d)\D(\d\d)", s)
        if m and "1900" <= m[1] and m[1] != "0000": return "-".join(m.groups()), tag
    m = re.search(r"(?<!\d)((?:19|20)\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)", path.stem) or re.search(r"(?<!\d)((?:19|20)\d\d)(?!\d)", path.stem)
    return ("-".join(m.groups()), "file name") if m else (None, None)


def fingerprint(im):
    """Stays the same after resizing or saving again: 256 yes/no answers about neighbouring brightness."""
    g = np.array(im.convert("L").resize((17, 16), Image.LANCZOS)).astype("i2"); return (g[:, 1:] > g[:, :-1]).ravel()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("folders", nargs="+", type=pathlib.Path); ap.add_argument("--to", type=pathlib.Path, default="work"); o = ap.parse_args(); rows, prints, small, bad = [], [], [], []
    for p in sorted(p for f in o.folders for p in f.rglob("*") if p.suffix.lower() in L.PHOTO_TYPES):
        try:
            if p.suffix.lower() in {".heic", ".heif"}: import pillow_heif; pillow_heif.register_heif_opener()
            exif = Image.open(p).getexif(); im = L.load_photo(p)
        except Exception as e: bad.append(f"{p}: {type(e).__name__}"); continue
        date, source = when(p, exif); g = np.array(im.convert("L")); k = 1000 / max(g.shape); g = cv2.resize(g, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else g; t = im.copy(); t.thumbnail((270, 230))
        rows.append(dict(path=str(p), sha256=hashlib.sha256(p.read_bytes()).hexdigest(), size=list(im.size), date=date, date_from=source, sharpness=round(float(np.percentile([cv2.Laplacian(b, cv2.CV_64F).var() for r in np.array_split(g, 6) for b in np.array_split(r, 6, 1)], 90))), copy_of=None, similar_to=[])); prints.append(fingerprint(im)); small.append(t)
    order = sorted(range(len(rows)), key=lambda i: (-np.prod(rows[i]["size"]), bool(re.search(r"\(\d+\)$|[-_ ]copy|^copy", pathlib.Path(rows[i]["path"]).stem, re.I)), len(rows[i]["path"]))); best = []
    for i in order:    # the biggest version is the one to keep
        for j in best:
            d = int((prints[i] != prints[j]).sum())
            if rows[i]["sha256"] == rows[j]["sha256"] or d <= 12: rows[i]["copy_of"] = rows[j]["path"]; rows[i]["exact"] = rows[i]["sha256"] == rows[j]["sha256"]; break
            if d <= 50: rows[i]["similar_to"].append(rows[j]["path"])
        else: best.append(i)
    (o.to / "pages").mkdir(parents=True, exist_ok=True); (o.to / "inventory.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), "utf-8")
    keep = [r for r in rows if not r["copy_of"]]; draft = [dict(file=pathlib.Path(r["path"]).name, date=r["date"], date_from=r["date_from"], event=None, place=None, people=[]) for r in keep]
    (o.to / "index-draft.yaml").write_text(yaml.safe_dump(draft, allow_unicode=True, sort_keys=False), "utf-8")
    for n in range(0, len(rows), 24):
        S = Image.new("RGB", (6 * 280, 4 * 275), "white"); D = ImageDraw.Draw(S)
        for j, r in enumerate(rows[n:n+24]): x, y = j % 6 * 280, j // 6 * 275; S.paste(small[n+j], (x + 4, y + 40)); D.text((x + 4, y + 2), f"{n+j+1}  {pathlib.Path(r['path']).name[:30]}", fill="black", font_size=14); D.text((x + 4, y + 20), f"{r['size'][0]}x{r['size'][1]}  {r['date'] or ''}" + ("  COPY" if r["copy_of"] else ""), fill="#a3122a" if r["copy_of"] else "#46515b", font_size=13)
        S.save(o.to / "pages" / f"{n // 24 + 1:02}.jpg", quality=86)
    names = collections.Counter(pathlib.Path(r["path"]).stem for r in keep)
    print(f"{len(rows)} photos, {len(rows) - len(keep)} copies, {sum(bool(r['similar_to']) for r in keep)} similar to another, {sum(not r['date'] for r in keep)} without a date, {sum(max(r['size']) < 1000 for r in keep)} smaller than 1000 px")
    if any(v > 1 for v in names.values()): print("same name twice, rename before cutting:", ", ".join(k for k, v in names.items() if v > 1))
    for b in bad: print("cannot open", b)
