# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "pillow-heif", "numpy", "scipy", "opencv-python-headless", "pymatting", "pyyaml"]
# ///
"""Quick check of the parts that need no models: uv run selftest.py"""
import json, pathlib, subprocess, sys, tempfile
import numpy as np, yaml
from PIL import Image
import cutlib as L

rng = np.random.default_rng(1); H, W = 300, 240; yy, xx = np.mgrid[:H, :W]
photo = np.clip(np.full((H, W, 3), (150, 95, 70)) + rng.normal(0, 6, (H, W, 3)), 0, 255).astype("u1"); disc = np.hypot(yy - 150, xx - 120) < 80; photo[~disc] = (40, 120, 60)
with tempfile.TemporaryDirectory() as t:
    root = pathlib.Path(t); Image.fromarray(photo).save(root / "ball.png"); dst = root / "cutouts" / "ball"
    info = dict(photo="ball.png", photo_path=str(root / "ball.png"), photo_size=[W, H], assets=[]); a = L.save(dst, "ball", photo, disc.astype("f4"), info, "object"); L.write_info(dst, info)
    x = np.array(Image.open(dst / "ball.png")); assert x.shape[2] == 4 and x[0, 0, 3] == 0 and a["position_in_photo"][0] in range(35, 42)
    now = L.tone_of(x)[0]; light, dark = L.relight(x, now, now + 15), L.relight(x, now, now - 15)
    assert L.tone_of(light)[0] > now + 8 and L.tone_of(dark)[0] < now - 8, "light and dark must move the middle"
    for y in (light, dark, L.contrast(x, .3), L.colour(x, .2, 5), L.sharpen(x, [(1.5, .5)])): assert (y[..., 3] == x[..., 3]).all(), "tone must not touch the edge"
    assert abs(L.tone_of(L.contrast(x, .3))[0] - now) < 2 and L.paper(x).shape[0] > x.shape[0]
    here = pathlib.Path(__file__).parent; run = lambda *c: subprocess.run([sys.executable, *map(str, c)], capture_output=True, text=True, cwd=here)
    assert run("adjust.py", dst / "ball.png", "--light", 10).returncode == 0 and "light" in json.loads((dst / "info.json").read_text())["assets"][0]["versions"]
    assert run("adjust.py", dst / "ball.png", "--to", dst / "ball.png").returncode != 0, "the original must be safe"
    assert run("check.py", root / "cutouts").returncode == 0
    x[100:140, 100:140, :3] = 0; Image.fromarray(x).save(dst / "ball.png"); assert run("check.py", root / "cutouts").returncode == 1, "painted-over pixels must be noticed"
    (root / "cutouts" / "decisions.yaml").write_text("ball: {ball: {status: checked}}"); assert run("manage.py", "discard", dst / "ball_light.png").returncode == 0 and not (dst / "ball_light.png").exists()
    info = json.loads((dst / "info.json").read_text()); info["assets"][0].update(people=["p1"], joints={"p1": {}}); (dst / "info.json").write_text(json.dumps(info)); (dst / "ball.png").rename(dst / "p1.png")
    info["assets"][0]["file"] = "p1.png"; (dst / "info.json").write_text(json.dumps(info)); (root / "cutouts" / "decisions.yaml").write_text("ball: {p1: {status: checked}, p10: {status: fix}}")
    assert run("manage.py", "name", root / "cutouts", "ball", "p1=Anna").returncode == 0 and (dst / "anna.png").exists()
    assert set(yaml.safe_load((root / "cutouts" / "decisions.yaml").read_text())["ball"]) == {"anna", "p10"}
print("ok")
