# /// script
# requires-python = ">=3.11"
# dependencies = ["pyyaml"]
# ///
"""Tidy a cutouts folder without breaking info.json.

    uv run manage.py discard cutouts/beach/anna_try2.png [...]       # a cutout or an adjusted version, with its paper copy and thumbnail
    uv run manage.py name cutouts beach p1=Anna p2=Ben               # names learned after cutting: renames the files, and the entries in decisions.yaml and repairs.yaml

"name" doesn't touch index.yaml: add the names there too, or the next cut.py --force goes back to p1. Tell whoever already uses the old file names.
"""
import argparse, json, pathlib, re
import yaml


def save(p, text): t = p.with_name(p.name + ".tmp"); t.write_text(text, "utf-8"); t.replace(p)


def discard(f):
    meta = f.with_name("info.json"); info = json.loads(meta.read_text("utf-8")); gone = []
    for a in list(info["assets"]):
        v = a.get("versions") or {}
        if a["file"] == f.name: info["assets"].remove(a); gone += [a["file"], a["paper"], f"thumbs/{f.stem}.webp", *v.values()]
        for k in [k for k, n in v.items() if n == f.name]: gone += [v.pop(k)] + ([v.pop(k + "_paper")] if k + "_paper" in v else [])
    if not gone: raise SystemExit(f"{f} is not in {meta}")
    save(meta, json.dumps(info, ensure_ascii=False, indent=1)); [(f.parent / g).unlink(missing_ok=True) for g in gone]; print("removed", ", ".join(gone))


def name(root, folder, pairs):
    d = root / folder; meta = d / "info.json"; info = json.loads(meta.read_text("utf-8")); ids = {a: re.sub(r"\W+", "-", b.lower()).strip("-") for a, b in pairs.items()}; who = {j for a in info["assets"] for j in a["joints"]}
    if set(pairs) - who: raise SystemExit(f"{folder} has {', '.join(sorted(who))}, but not {', '.join(sorted(set(pairs) - who))}")
    new = lambda s: re.sub(r"(?<![^_\-/])(" + "|".join(map(re.escape, ids)) + r")(?![^_\-.])", lambda m: ids[m[1]], s)    # p1 in p1_head_paper.png, but not in p10
    names = [n for a in info["assets"] for n in (a["file"], a["paper"], f"thumbs/{a['file'][:-4]}.webp", *(a.get("versions") or {}).values())]; moves = {n: new(n) for n in names if new(n) != n}
    clash = [m for m in moves.values() if (d / m).exists() and m not in moves]
    if clash or len(set(moves.values())) < len(moves): raise SystemExit("these names are taken: " + ", ".join(clash or ["two people would share one name"]))
    moves = {n: m for n, m in moves.items() if (d / n).exists()}    # a missing thumbnail must not stop this halfway
    for n in moves: (d / n).rename(d / (n + ".moving"))
    for n, m in moves.items(): (d / (n + ".moving")).rename(d / m)
    for a in info["assets"]:
        for k in ("file", "paper", "repaired_from"):
            if a.get(k): a[k] = new(a[k])
        if a.get("versions"): a["versions"] = {k: new(v) for k, v in a["versions"].items()}
        a["people"] = [pairs.get(p, p) for p in a["people"]]; a["joints"] = {ids.get(k, k): v for k, v in a["joints"].items()}; a["warnings"] = [re.sub(r"\bp\d+\b", lambda m: ids.get(m[0], m[0]), w) for w in a["warnings"]]
    save(meta, json.dumps(info, ensure_ascii=False, indent=1))
    f = root / "decisions.yaml"
    if f.exists() and (y := yaml.safe_load(f.read_text("utf-8")) or {}).get(folder): y[folder] = {new(k): v for k, v in y[folder].items()}; save(f, yaml.safe_dump(y, allow_unicode=True))
    f = root / "repairs.yaml"
    if f.exists():
        y = yaml.safe_load(f.read_text("utf-8")) or []
        for j in y:
            if str(j["cutout"]).startswith(folder + "/"): j["cutout"] = folder + "/" + new(j["cutout"].split("/", 1)[1]); j |= {"new": new(j["new"])} if j.get("new") else {}
        save(f, yaml.safe_dump(y, allow_unicode=True, sort_keys=False))
    print(f"{len(moves)} files renamed; now run catalog.py, and put the names in index.yaml")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); s = ap.add_subparsers(dest="do", required=True)
    a = s.add_parser("discard"); a.add_argument("files", nargs="+", type=pathlib.Path); a = s.add_parser("name"); a.add_argument("cutouts", type=pathlib.Path); a.add_argument("folder"); a.add_argument("pairs", nargs="+", metavar="p1=Anna")
    o = ap.parse_args()
    if o.do == "discard": [discard(f) for f in o.files]
    else: name(o.cutouts, o.folder, dict(p.split("=", 1) for p in o.pairs))
