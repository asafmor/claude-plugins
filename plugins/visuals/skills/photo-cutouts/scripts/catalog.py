# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pyyaml"]
# ///
"""Make finished cutouts easy to find, for people and for programs. Run it after cut.py, repair.py, adjust.py or new decisions.

    uv run catalog.py cutouts [--index photos/index.yaml] [--title "Summer shoot"]

Writes into the cutouts folder:
    review.html      browse, search and filter; works offline by opening the file
    catalog.json     one entry per cutout, with paths relative to the cutouts folder
    sheets/*.jpg     all cutouts of one person or type in one picture, with their names, for an agent to look at
Quality comes from decisions.yaml in the cutouts folder (written by ask.py --approve, or by hand):
    beach:
      anna: {status: approved}                 # approved, checked, fix or rejected
      ben: {status: fix, note: left hand is missing. Use together}       # shown as a known flaw
approved = the user said yes. checked = looked at and found good by you. A note on anna also covers its versions (anna_light).
"""
import argparse, collections, json, pathlib, re
import yaml
from PIL import Image, ImageDraw

QUALITY = {"approved": "approved", "checked": "checked", "fix": "flaw", "rejected": "rejected"}


def entries(root, index, decisions):
    for f in sorted(root.glob("*/info.json")):
        i, d = json.loads(f.read_text("utf-8")), f.parent.name; e = index.get(d) or {}; said = decisions.get(d) or {}; better = {a["repaired_from"]: a["file"][:-4] for a in i["assets"] if a.get("repaired_from")}
        for k in set(said) - {a["file"][:-4] for a in i["assets"]}: print(f"decisions.yaml: {d}/{k} is not a cutout" + next((f", but a version of {a['file'][:-4]}: write the note there" for a in i["assets"] if k + ".png" in (a.get("versions") or {}).values()), ""))
        for a in i["assets"]:
            name = a["file"][:-4]; j = said.get(name) or ({"note": f"repaired as {better[a['file']]}"} if a["file"] in better else {}); look = [w for w in a["warnings"] if not w.startswith("cut off")]
            yield dict(id=f"{d}/{name}", file=f"{d}/{a['file']}", paper=a.get("paper") and f"{d}/{a['paper']}", versions={k: f"{d}/{v}" for k, v in (a.get("versions") or {}).items()}, thumb=f"{d}/thumbs/{name}.webp", details=f"{d}/info.json",
                kind=a["kind"], people=a["people"], subject=a.get("subject"), size=a["size"], position_in_photo=a["position_in_photo"], quality=QUALITY.get(j.get("status"), "check" if look or j else "unreviewed"), note=j.get("note"), warnings=a["warnings"],
                date=str(e["date"]) if e.get("date") else None, event=e.get("event"), place=e.get("place"), tags=e.get("tags") or [], photo=next((str(p) for p in (pathlib.Path(i["photo_path"]), (root / d / i.get("photo_near", "")).resolve()) if p.is_file()), i["photo_path"]))


def sheets(root, items, cols=7, w=250, text=46, rows=6):
    (root / "sheets").mkdir(exist_ok=True); [f.unlink() for f in (root / "sheets").glob("*.jpg")]; sets = collections.defaultdict(list)
    for c in items: sets["groups" if c["kind"] == "together" else c["kind"] + "s" if not c["people"] or c["kind"] == "animal" else "unnamed" if re.fullmatch(r"p\d+", c["people"][0]) else c["people"][0]].append(c)
    for name, cs in sets.items():
        cs.sort(key=lambda c: (c["kind"] == "head", c["date"] or "", c["id"])); n = cols * rows; pages = -(-len(cs) // n)
        for p in range(pages):
            part = cs[p*n:(p+1)*n]; S = Image.new("RGB", (min(cols, len(part)) * w, -(-len(part) // cols) * (w + text)), "#e7dcc6"); D = ImageDraw.Draw(S)
            for k, c in enumerate(part):
                x, y = k % cols * w, k // cols * (w + text); t = Image.open(root / c["thumb"]).convert("RGBA"); t.thumbnail((w - 14, w - 6)); S.paste(t, (x + (w - t.width) // 2, y + w - t.height), t); folder, file = c["id"].split("/")
                for r, s in enumerate((folder[:34], file + "".join(f" +{v}" for v in c["versions"] if not v.endswith("_paper")) + {"flaw": "  FLAW", "rejected": "  REJECTED", "approved": "  ok", "checked": "  ok"}.get(c["quality"], ""))): D.text((x + 6, y + w + 3 + r * 18), s, fill="#b00020" if c["quality"] in ("flaw", "rejected") else "#1f2d3a", font_size=13)
            S.save(root / "sheets" / ("".join(ch if ch.isalnum() else "-" for ch in name.lower()) + (f"-{p+1}" if pages > 1 else "") + ".jpg"), quality=85)


def read_yaml(p, empty): return (yaml.safe_load(p.read_text("utf-8")) or empty) if p and p.exists() else empty


def build(root, index=None, title="Cutouts"):
    items = list(entries(root, {pathlib.Path(e["file"]).stem: e for e in read_yaml(index, [])}, read_yaml(root / "decisions.yaml", {})))
    (root / "catalog.json").write_text(json.dumps(items, ensure_ascii=False, indent=1), "utf-8"); sheets(root, items)
    page = (pathlib.Path(__file__).parent.parent / "assets" / "review.html").read_text("utf-8"); safe = lambda v: json.dumps(v, ensure_ascii=False).replace("<", "\\u003c")
    (root / "review.html").write_text(page.replace("__TITLE__", title.replace("&", "&amp;").replace("<", "&lt;")).replace("__ROOT__", safe(str(root.resolve()))).replace("__DATA__", safe(items)), "utf-8")
    print(f"{len(items)} cutouts in {root / 'review.html'}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cutouts", type=pathlib.Path); ap.add_argument("--index", type=pathlib.Path); ap.add_argument("--title", default="Cutouts")
    o = ap.parse_args(); build(o.cutouts, o.index, o.title)
