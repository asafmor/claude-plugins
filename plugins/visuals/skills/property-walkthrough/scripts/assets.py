# /// script
# requires-python = ">=3.10"
# ///
"""Textures, models and skies from Poly Haven (all CC0).

  uv run assets.py find t wood oak           names that match (t textures, m models, h skies)
  uv run assets.py get OUTDIR t:oak_veneer_01:2k m:potted_plant_01:1k h:kloofendal_48d_partly_cloudy_puresky:2k

Writes OUTDIR/credits.txt with one line per asset: name, authors, licence, page.
"""

import concurrent.futures as cf, json, os, sys, urllib.request

API = "https://api.polyhaven.com"
KIND = {"t": "textures", "m": "models", "h": "hdris"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"}), timeout=90).read()


def files(spec, out):
    kind, name, res = (spec.split(":") + ["1k"])[:3]
    f = json.loads(get(f"{API}/files/{name}"))
    if kind == "h":
        return [(f["hdri"][res]["hdr"]["url"], f"{out}/hdr/{name}.hdr")]
    if kind == "m":
        g = f["gltf"][res]["gltf"]
        return [(g["url"], f"{out}/models/{name}/{name}.gltf")] + [(v["url"], f"{out}/models/{name}/{k}") for k, v in g["include"].items()]
    todo = []
    for k in ("Diffuse", "nor_gl", "Rough", "AO", "Displacement"):  # nor_gl: the normal map three.js and Blender expect
        if res in f.get(k, {}):
            e = f[k][res].get("jpg") or f[k][res].get("png")
            todo.append((e["url"], f"{out}/textures/{name}/{k}{os.path.splitext(e['url'])[1]}"))
    return todo


def save(url, path):
    root = os.path.realpath(sys.argv[2])
    if not os.path.realpath(path).startswith(root + os.sep):
        raise ValueError("path outside the folder: " + path)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = get(url)
        with open(path, "wb") as f:
            f.write(data)


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("find", "get"):
        sys.exit(__doc__)
    if sys.argv[1] == "find":
        for k, v in json.loads(get(f"{API}/assets?type={KIND[sys.argv[2]]}")).items():
            if all(w in (k + " " + v["name"] + " " + " ".join(v["tags"])).lower() for w in sys.argv[3:]):
                print(k)
        return
    out, specs, bad = sys.argv[2], sys.argv[3:], 0
    os.makedirs(out, exist_ok=True)
    with cf.ThreadPoolExecutor(8) as ex, open(f"{out}/credits.txt", "a", encoding="utf-8") as credits:
        for spec, todo in [(s, ex.submit(files, s, out)) for s in specs]:
            try:
                list(ex.map(lambda t: save(*t), todo.result()))
                name = spec.split(":")[1]
                credits.write(f"{name}, by {', '.join(json.loads(get(f'{API}/info/{name}'))['authors'])}, CC0, https://polyhaven.com/a/{name}\n")
                print("ok", spec)
            except Exception as e:
                bad += 1
                print("FAILED", spec, repr(e))
    sys.exit(bool(bad))


main()
