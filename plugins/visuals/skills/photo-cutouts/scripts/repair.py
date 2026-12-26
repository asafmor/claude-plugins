# /// script
# requires-python = "==3.12.*"
# dependencies = ["torch", "torchvision", "transformers>=4.56,<5", "ai-edge-litert", "pillow", "pillow-heif", "numpy", "scipy", "opencv-python-headless", "einops", "kornia", "timm", "accelerate", "pymatting", "pyyaml"]
# ///
"""Fix a cutout: bring back a part the mask lost, remove something that should not be there, open a gap. Makes a new file; the old one stays.

    uv run look.py grid photo.jpg --crop .4,.3,.6,.5            # first read the positions off a grid
    uv run repair.py cutouts/beach/anna.png --add-point .47,.38            # "this belongs to it": finds the whole thing at that spot
    uv run repair.py cutouts/beach/anna.png --add .46,.36 .48,.36 .48,.44 .46,.44     # an outline, when a point catches too much or too little
    uv run repair.py cutouts/beach/anna.png --remove-point .9,.7
    uv run repair.py cutouts/repairs.yaml [--only beach]        # many repairs, repeatable after a new cut.py run

Positions are fractions of the photo (0-1, from the top left). Default output: <name>_full.png with its paper version, at the same scale.
In repairs.yaml, a list of:
    - {cutout: beach/anna, new: anna_full, exact: 3, add: [[[x,y], ...], ...], holes: [...], remove: [...], add_points: [[x,y], ...], remove_points: [...]}
Where add and remove overlap, add wins. Using the same new name again replaces the earlier try.
exact = how many pixels wrong the outline may be. Small for thin things (an earring chain: 1.5 to 3), larger for a rough outline (10 or more).
"""
import argparse, json, pathlib
import cv2, numpy as np, yaml
from PIL import Image
import cutlib as L


def repair(M, root, job, photo=None):
    folder, name = str(job["cutout"]).removesuffix(".png").rsplit("/", 1); dst = root / folder; new = job.get("new") or name + "_full"
    if new == name: raise SystemExit("the new name must differ from the old one, so that the original stays")
    info = json.loads((dst / "info.json").read_text("utf-8")); old = next((a for a in info["assets"] if a["file"] == name + ".png"), None)
    if not old: raise SystemExit(f"{name} is not in {dst / 'info.json'}")
    if photo or job.get("photo"): info["photo_path"] = str(pathlib.Path(photo or job["photo"]).resolve())
    if not (im := L.open_photo(info, dst)): raise SystemExit(f"{L.find_photo(info, dst)} is gone or is no longer {info['photo_size']} pixels: give its new place with --photo, or cut it again")
    rgb = np.array(im); W, H = im.size
    x, y = old["position_in_photo"]; w, h = old["size"]; a = np.zeros((H, W), "f4"); a[y:y+h, x:x+w] = np.array(Image.open(dst / old["file"]))[..., 3] / 255.; was = a.copy()
    def at(points):    # every point is a thing of its own, unless it falls on one already found
        m = np.zeros((H, W), bool)
        for px, py in points or []:
            if not m[min(H-1, int(py * H)), min(W-1, int(px * W))]: m |= L.islands((M.segment(im, points=[[[px * W, py * H]]])[0] > 0).astype("f4"), .05, 0) > 0
        return m
    r = float(job.get("exact", 3)); gap = L.outline(job.get("holes"), W, H); found = at(job.get("add_points")); add = (L.outline(job.get("add"), W, H) | found) & ~gap; drop = (L.outline(job.get("remove"), W, H) | at(job.get("remove_points"))) & ~add
    if found.any(): print(f"{folder}/{name}: the points added {100 * found.sum() / max(1, (a > .5).sum()):.1f}% of the cutout's area")
    if add.any() or gap.any():
        zone = L.grow(add | gap, 2 * r); tri = np.full((H, W), 128, "u1")
        tri[~L.grow(add, r) & (a < .02)] = 0; tri[L.shrink(gap, r * .7)] = 0; tri[L.shrink(add | ((a > .98) & ~gap), r)] = 255; tri[~zone & (tri == 128)] = 0
        m = M.refine(rgb, tri); a = np.where(zone, np.where(L.grow(gap, r), m, np.maximum(m, a)), a)
    if drop.any(): a = a * (1 - cv2.GaussianBlur(L.grow(drop, r * .5).astype("f4"), (0, 0), max(.8, r * .4)))
    a = np.maximum(L.islands(a, .02, 6), a * L.grow(add, 2 * r)) if add.any() else L.islands(a, .02, 6)    # a thin thing such as an earring may hang loose
    n = L.save(dst, new, rgb, a.astype("f4"), info, old["kind"], subject=old.get("subject")); n["repaired_from"] = old["file"]; n["by"] = "repair"; n["people"] = old["people"]
    dx, dy = x - n["position_in_photo"][0], y - n["position_in_photo"][1]; n["joints"] = {p: {j: [u + dx, v + dy] for j, (u, v) in q.items()} for p, q in old["joints"].items()}
    n["warnings"] = [v for v in old["warnings"]] + [v for v in n["warnings"] if v.startswith("cut off") and v not in old["warnings"]]
    L.write_info(dst, info); plus, minus = int((a - was > .3).sum()), int((was - a > .3).sum())
    print(f"{folder}/{new}.png: {plus} pixels added, {minus} removed; size {old['size']} -> {n['size']}, content moved by {[dx, dy]}" + ("  <- nothing changed, check the positions" if not plus + minus else "")); return n


if __name__ == "__main__":
    P = lambda s: [float(v) for v in s.split(",")]; ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target", type=pathlib.Path, help="a cutout PNG, or a repairs.yaml inside the cutouts folder"); ap.add_argument("--new", help="name of the new file, default <name>_full"); ap.add_argument("--photo", type=pathlib.Path, help="when the photo has moved"); ap.add_argument("--exact", type=float, default=3)
    for k in ("add", "holes", "remove"): ap.add_argument("--" + k, nargs="+", type=P, action="append", metavar="X,Y")
    ap.add_argument("--add-point", type=P, action="append", metavar="X,Y"); ap.add_argument("--remove-point", type=P, action="append", metavar="X,Y"); ap.add_argument("--only", nargs="*", default=[]); ap.add_argument("--device", default="auto"); ap.add_argument("--models", default="auto")
    o = ap.parse_args(); M = L.Models(o.device, o.models)
    if o.target.suffix in {".yaml", ".yml"}:
        for job in yaml.safe_load(o.target.read_text("utf-8")):
            if not o.only or any(s in job["cutout"] for s in o.only): repair(M, o.target.parent, job)
    else: repair(M, o.target.parent.parent, dict(cutout=f"{o.target.parent.name}/{o.target.stem}", new=o.new, exact=o.exact, add=o.add, holes=o.holes, remove=o.remove, add_points=o.add_point, remove_points=o.remove_point), o.photo)
