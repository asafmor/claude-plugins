# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pyyaml"]
# ///
"""A page on this computer that asks a person questions about photos, one at a time, and waits for the answers.

    uv run ask.py questions.json                       # -> answers.json beside it
    uv run ask.py --approve cutouts [--only beach]     # every cutout without a verdict from the person yet: keep, needs fixing, or drop -> cutouts/decisions.yaml

Prints the address, and ends when the person presses Submit, so run it in the background and read the answers when it ends. Every answer is saved at once:
stopping the script or closing the page loses nothing, and the next run goes on from there. Only this computer can open the page.

questions.json is a list. "options" makes buttons, without it there is a text field. "images" are files (relative to questions.json) and may be left out:
    [{"id": "who-3", "title": "Who is number 3?", "text": "Left of the bride.", "images": ["who/beach.jpg"], "options": ["Anna", "Ben"], "other": true},
     {"id": "year", "title": "Which year was this, roughly?", "images": ["photos/scan7.jpg"]}]
Everybody can also answer "Don't know", skip, and add a comment. In answers.json: {"submitted": true, "answers": {"who-3": {"value": "Anna", "comment": "..."}}}
"""
import argparse, io, json, mimetypes, os, pathlib, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import yaml
from PIL import Image, ImageOps

KEEP, FIX, DROP = "Keep", "Needs fixing", "Drop"
STATUS = {KEEP: "approved", FIX: "fix", DROP: "rejected"}
def read(p, empty): return json.loads(p.read_text("utf-8")) if p.exists() else empty


def write(p, text):
    t = p.with_name(p.name + ".tmp")
    with t.open("w", encoding="utf-8") as f: f.write(text); f.flush(); os.fsync(f.fileno())
    os.replace(t, p)


def cutout_questions(root, only):
    said = yaml.safe_load((root / "decisions.yaml").read_text("utf-8")) or {} if (root / "decisions.yaml").exists() else {}
    for f in sorted(root.glob("*/info.json")):
        d = f.parent.name
        if only and not any(s in d for s in only): continue
        for a in read(f, {})["assets"]:
            n = a["file"][:-4]    # "checked" means only the agent has looked at it
            if ((said.get(d) or {}).get(n) or {}).get("status") in (None, "checked"): yield dict(id=f"{d}/{n}", title=f"{n} in {d}", text="; ".join(a["warnings"]), images=[f"{d}/{a['file']}"], options=[KEEP, FIX, DROP], cutout=True)


def picture(path):
    """Upright and small enough for a browser."""
    if path.suffix.lower() in {".heic", ".heif"}: raise ValueError("save a jpg copy of this photo for the page")
    im = ImageOps.exif_transpose(Image.open(path)); im.thumbnail((1800, 1800)); b = io.BytesIO(); clear = "A" in im.mode; (im.convert("RGBA") if clear else im.convert("RGB")).save(b, "WEBP" if clear else "JPEG", quality=88); return b.getvalue(), "image/webp" if clear else "image/jpeg"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("questions", nargs="?", type=pathlib.Path); ap.add_argument("--approve", type=pathlib.Path, metavar="CUTOUTS"); ap.add_argument("--only", nargs="*", default=[]); ap.add_argument("--title", default="Questions about your photos"); ap.add_argument("--port", type=int, default=0)
    o = ap.parse_args()
    if bool(o.questions) == bool(o.approve): ap.error("give a questions file or --approve")
    base = o.approve or o.questions.parent; qs = list(cutout_questions(base, o.only)) if o.approve else read(o.questions, []); out = base / ("approval-answers.json" if o.approve else "answers.json"); by = {q["id"]: q for q in qs}
    if not qs: print("nothing to ask"); return
    if len(by) != len(qs): ap.error("two questions have the same id")
    for q in qs: q.setdefault("images", []); q["paths"] = [str((base / p).resolve()) for p in q["images"]]
    lost = [p for q in qs for p in q["paths"] if not pathlib.Path(p).exists()]
    if lost: ap.error("missing pictures: " + ", ".join(lost[:5]))
    state = read(out, {"submitted": False, "answers": {}})
    if o.approve and state["submitted"]: state["answers"] = {}    # that round is in decisions.yaml; a cutout made again must be judged again
    state["submitted"] = False; lock = threading.Lock(); page = (pathlib.Path(__file__).parent.parent / "assets" / "ask.html").read_bytes()
    safe = [dict(q, images=[f"/img/{n}/{k}" for k in range(len(q["paths"]))]) for n, q in enumerate(qs)]

    class Page(BaseHTTPRequestHandler):
        def log_message(s, *a): pass
        def send(s, code, body, kind="application/json"):
            b = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode(); s.send_response(code)
            for k, v in {"Content-Type": kind, "Content-Length": len(b), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; img-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}.items(): s.send_header(k, str(v))
            s.end_headers(); s.wfile.write(b)
        def local(s): return s.headers.get("Host") in hosts    # another website must not be able to read family photos through this server
        def do_GET(s):
            if not s.local(): return s.send(403, {"error": "wrong host"})
            if s.path == "/favicon.ico": return s.send(204, b"", "image/x-icon")
            if s.path == "/": return s.send(200, page, "text/html; charset=utf-8")
            if s.path == "/data":
                with lock: return s.send(200, {"title": o.title, "questions": safe, "answers": state["answers"]})
            try: _, _, n, k = s.path.split("/"); return s.send(200, *picture(pathlib.Path(qs[int(n)]["paths"][int(k)])))
            except (ValueError, IndexError, OSError): return s.send(404, {"error": "not found"})
        def do_POST(s):
            if not s.local() or s.headers.get("Origin") not in {"http://" + h for h in hosts}: return s.send(403, {"error": "answers come only from the page"})
            try:
                n = int(s.headers.get("Content-Length", 0)); d = json.loads(s.rfile.read(n)) if 0 < n < 50_000 else None
                if s.path == "/save":
                    q = by[d["id"]]; a = {k: str(d["answer"][k])[:3000] for k in ("value", "comment", "state") if d["answer"].get(k)}
                    if a.get("value") and q.get("options") and not q.get("other") and a["value"] not in q["options"]: raise ValueError("not an option")
                    with lock: state["answers"][q["id"]] = a; write(out, json.dumps(state, ensure_ascii=False, indent=1))
                elif s.path == "/submit":
                    with lock:
                        state["submitted"] = True; write(out, json.dumps(state, ensure_ascii=False, indent=1))
                        if o.approve:
                            f = base / "decisions.yaml"; dec = (yaml.safe_load(f.read_text("utf-8")) or {}) if f.exists() else {}
                            for i, a in state["answers"].items():
                                if a.get("value") in STATUS: x, y = i.rsplit("/", 1); dec.setdefault(x, {})[y] = {"status": STATUS[a["value"]]} | ({"note": a["comment"]} if a.get("comment") else {})
                            write(f, yaml.safe_dump(dec, allow_unicode=True, sort_keys=True))
                    s.send(200, {"ok": True}); threading.Thread(target=server.shutdown).start(); return
                else: return s.send(404, {"error": "not found"})
                s.send(200, {"ok": True})
            except (KeyError, TypeError, ValueError, AttributeError) as e: s.send(400, {"error": f"not saved: {e}"})

    server = ThreadingHTTPServer(("127.0.0.1", o.port), Page); port = server.server_port; hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    print(f"{len(qs)} questions at http://localhost:{port}", flush=True); server.serve_forever(); print(f"submitted: {out}" + (f" and {base / 'decisions.yaml'}" if o.approve else ""))


if __name__ == "__main__": main()
