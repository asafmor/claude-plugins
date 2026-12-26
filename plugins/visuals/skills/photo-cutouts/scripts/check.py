# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pillow-heif", "numpy", "scipy", "opencv-python-headless"]
# ///
"""Automatic checks on a cutouts folder. Exit code 1 when something is broken.

    uv run check.py cutouts [--only beach]

Broken: files missing or unreadable, no transparency, wrong size, or solid pixels that differ from the photo (nothing may be invented).
Look:   loose specks, holes, straight cuts that are not at the photo's edge, a coloured rim. These are hints for the eye, not verdicts.
"""
import argparse, json, pathlib
import cv2, numpy as np
from PIL import Image
from scipy import ndimage as ndi
import cutlib as L


def straight(solid):
    """Sides where the cutout ends in a straight line: as wide at its very edge as a little further in. A round head or a foot is not."""
    out = []
    for side, m in (("top", solid), ("bottom", solid[::-1]), ("left", solid.T), ("right", solid.T[::-1])):
        rows = np.flatnonzero(m.any(1)); first, deep = m[rows[0] + 1].sum(), m[min(len(m) - 1, rows[0] + 12)].sum()
        if first > 20 and first > .04 * m.shape[1] and first > .7 * deep: out.append(side)
    return out


def check(root, only=()):
    broken, look, n = [], [], 0
    for f in sorted(root.glob("*/info.json")):
        d = f.parent
        if only and not any(s in d.name for s in only): continue
        i = json.loads(f.read_text("utf-8")); im = L.open_photo(i, d); rgb = np.array(im) if im else None
        if rgb is None: look.append(f"{d.name}: the photo is not at {photo}, so its pixels were not compared")
        for a in i["assets"]:
            n += 1; name = f"{d.name}/{a['file']}"
            for v in [a["file"], a.get("paper"), *(a.get("versions") or {}).values()]:
                try: im = Image.open(d / v); im.load()
                except Exception as e: broken.append(f"{d.name}/{v}: {type(e).__name__}"); continue
                if im.mode != "RGBA" or im.getchannel("A").getextrema()[0] > 0: broken.append(f"{d.name}/{v}: no transparency")
            if not (d / a["file"]).exists(): continue
            x = np.array(Image.open(d / a["file"]).convert("RGBA")); al = x[..., 3]; h, w = al.shape; X, Y = a["position_in_photo"]
            if [w, h] != a["size"]: broken.append(f"{name}: size {w}x{h}, info.json says {a['size']}"); continue
            if rgb is not None:
                same = np.abs(x[..., :3].astype("i2") - rgb[Y:Y+h, X:X+w]).max(2)[cv2.erode(al, np.ones((9, 9))) == 255]
                if same.size and (same > 6).mean() > .005: broken.append(f"{name}: {(same > 6).mean():.1%} of the solid pixels differ from the photo")
            if not (al > 127).any(): broken.append(f"{name}: nothing solid in it"); continue
            lab, k = ndi.label(al > 60); size = np.bincount(lab.ravel())[1:]; body = lab == 1 + np.argmax(size); away = L.dist(body); specks = sum(s < .002 * max(size) and away[lab == j].min() > .02 * max(h, w) for j, s in enumerate(size, 1)) if k < 400 else k    # close to the body it is hair
            if specks > 3: look.append(f"{name}: {specks} loose specks")
            hole = ndi.binary_fill_holes(al > 127) & (al < 60); hl, hn = ndi.label(hole); big = int((np.bincount(hl.ravel())[1:] > .0005 * (al > 127).sum()).sum()) if hn else 0
            if big and a["kind"] != "object": look.append(f"{name}: {big} holes; right for an arm on a hip or a handle, wrong in a shirt")
            told = " ".join(a["warnings"])
            for side in straight(al > 127):
                if side not in told and a["kind"] not in ("head", "object"): look.append(f"{name}: straight cut on the {side}")
            if rgb is not None:    # rim: soft pixels that still have the old background's colour
                soft = (al > 70) & (al < 190) ; inner = cv2.erode(al, np.ones((3, 3)), iterations=6) == 255
                if soft.sum() > 200 and inner.any():
                    lab_ = cv2.cvtColor(x[..., :3], cv2.COLOR_RGB2LAB).astype("f4"); _, idx = ndi.distance_transform_edt(~inner, return_indices=True); gap = np.abs(lab_ - lab_[tuple(idx)])[..., 1:].sum(2)[soft]
                    if np.median(gap) > 22: look.append(f"{name}: a coloured rim, the edge differs from what is just inside it")
    print(f"{n} cutouts, {len(broken)} broken, {len(look)} to look at"); [print("BROKEN", b) for b in broken]; [print("look  ", s) for s in look]; return broken


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cutouts", type=pathlib.Path); ap.add_argument("--only", nargs="*", default=[])
    o = ap.parse_args(); raise SystemExit(bool(check(o.cutouts, o.only)))
