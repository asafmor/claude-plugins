"""Shared parts of the photo-cutouts scripts: models, edge refinement, saving, tone. Import it; it does nothing when run."""
import functools, io, json, math, os, pathlib, urllib.request, warnings
import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps
from scipy import ndimage as ndi

PHOTO_TYPES = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp", ".heic", ".heif"}
PAPER_WIDTH, PAPER_COLOR = .011, (250, 244, 230)    # border width as a share of the cutout's size
JOINTS = ["nose", "l_eye", "r_eye", "l_ear", "r_ear", "l_shoulder", "r_shoulder", "l_elbow", "r_elbow",
          "l_wrist", "r_wrist", "l_hip", "r_hip", "l_knee", "r_knee", "l_ankle", "r_ankle"]
HAIR, BODY_SKIN, FACE_SKIN, CLOTHES, ACCESSORY = 1, 2, 3, 4, 5    # labels of the head parser

# Model sets. "full" uses about 9.5 GB of graphics memory, "lite" about 3 GB. Lite also runs without a card.
SETS = {
    "full": dict(sam="facebook/sam2.1-hiera-large", vit="hustvl/vitmatte-base-composition-1k",
                 bi=("ZhengPeng7/BiRefNet_HR-matting", "5d6b6f8adcb5b417c871b1d84ceaae9871355b7f", 2048)),
    "lite": dict(sam="facebook/sam2.1-hiera-small", vit="hustvl/vitmatte-small-composition-1k",
                 bi=("ZhengPeng7/BiRefNet_lite-2K", "667d47e2a30649dfbee94e9c06b42c9ee6e3b5ed", 1024)),
}
PARSER = ("https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite",
          "c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0")


def pick_device(want="auto"):
    """(device, model set). Below 11 GB of graphics memory the lite set is the safe choice."""
    import torch
    if want == "cpu" or not (torch.cuda.is_available() or torch.backends.mps.is_available()): return "cpu", "lite"
    if not torch.cuda.is_available(): return "mps", "lite"
    return "cuda", "full" if torch.cuda.get_device_properties(0).total_memory > 11e9 else "lite"


class Models:
    """Every model loads on first use, so a job only pays for what it needs."""

    def __init__(s, device="auto", size="auto"):
        os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2"); os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "0")
        import torch, transformers
        transformers.logging.set_verbosity_error(); warnings.filterwarnings("ignore")
        s.torch = torch
        s.dev, best = pick_device(device)
        s.size = best if size == "auto" else size
        s.names = SETS[s.size]
        s.half = torch.float16 if s.dev == "cuda" else torch.float32

    def _load(s, cls, name, **k):
        return cls.from_pretrained(name, **k).to(s.dev).eval()

    @functools.cached_property
    def _det(s):
        from transformers import RTDetrImageProcessor, RTDetrV2ForObjectDetection
        n = "PekingU/rtdetr_v2_r101vd"
        return RTDetrImageProcessor.from_pretrained(n), s._load(RTDetrV2ForObjectDetection, n)

    @functools.cached_property
    def _sam(s):
        from transformers import Sam2Model, Sam2Processor
        return Sam2Processor.from_pretrained(s.names["sam"]), s._load(Sam2Model, s.names["sam"])

    @functools.cached_property
    def _pose(s):
        from transformers import AutoProcessor, VitPoseForPoseEstimation
        n = "usyd-community/vitpose-base-simple"
        return AutoProcessor.from_pretrained(n), s._load(VitPoseForPoseEstimation, n)

    @functools.cached_property
    def _vit(s):
        from transformers import VitMatteForImageMatting, VitMatteImageProcessor
        return VitMatteImageProcessor.from_pretrained(s.names["vit"]), s._load(VitMatteForImageMatting, s.names["vit"])

    @functools.cached_property
    def _bi(s):
        from transformers import AutoModelForImageSegmentation
        name, rev, _ = s.names["bi"]    # this model ships its own code, so the revision is pinned
        return s._load(AutoModelForImageSegmentation, name, trust_remote_code=True, revision=rev).to(s.half)

    @functools.cached_property
    def _parser(s):
        import hashlib
        from ai_edge_litert.interpreter import Interpreter
        url, sha = PARSER
        f = pathlib.Path(os.environ.get("XDG_CACHE_HOME", pathlib.Path.home() / ".cache")) / "photo-cutouts" / pathlib.Path(url).name
        if not f.exists():
            f.parent.mkdir(parents=True, exist_ok=True)
            data = urllib.request.urlopen(url, timeout=120).read()
            if hashlib.sha256(data).hexdigest() != sha: raise RuntimeError(f"unexpected file from {url}")
            f.write_bytes(data)
        i = Interpreter(model_path=str(f)); i.allocate_tensors()
        return i

    def detect(s, im, threshold=.35):
        """[(label, [x0, y0, x1, y1]), ...] for the 80 COCO classes."""
        p, m = s._det
        with s.torch.no_grad(): o = m(**p(images=im, return_tensors="pt").to(s.dev))
        r = p.post_process_object_detection(o, target_sizes=s.torch.tensor([im.size[::-1]]), threshold=threshold)[0]
        return [(m.config.id2label[l.item()], b.tolist()) for l, b in zip(r["labels"], r["boxes"])]

    def segment(s, im, boxes=None, points=None, labels=None):
        """One score map per box (or per list of points); above 0 means inside. labels: 1 = on the subject, 0 = not."""
        p, m = s._sam; k = {}
        if boxes is not None: k["input_boxes"] = [boxes]
        if points is not None: k["input_points"] = [points]; k["input_labels"] = [labels or [[1] * len(q) for q in points]]
        x = p(images=im, return_tensors="pt", **k).to(s.dev)
        with s.torch.no_grad(): o = m(**x, multimask_output=False)
        return p.post_process_masks(o.pred_masks.cpu(), x["original_sizes"], binarize=False)[0][:, 0].float().numpy()

    def joints(s, im, boxes):
        p, m = s._pose
        b = np.array(boxes, "f4"); b[:, 2:] -= b[:, :2]
        with s.torch.no_grad(): o = m(**p(im, boxes=[b], return_tensors="pt").to(s.dev))
        return [np.c_[k["keypoints"].cpu().numpy(), k["scores"].cpu().numpy()] for k in p.post_process_pose_estimation(o, boxes=[b])[0]]

    def scout(s, im):
        """Rough matte of whatever stands out in the picture, whatever it is."""
        from torchvision.transforms.functional import normalize, to_tensor
        n = s.names["bi"][2]
        x = normalize(to_tensor(im.resize((n, n), Image.LANCZOS)), [.485, .456, .406], [.229, .224, .225])
        with s.torch.no_grad(): a = s._bi(x[None].to(s.dev, s.half))[-1].sigmoid()[0, 0].float().cpu().numpy()
        return cv2.resize(a, im.size, interpolation=cv2.INTER_LINEAR)

    def refine(s, rgb, tri, tile=1024, step=800):
        """Hair-level matte inside the undecided (128) zone of tri, in overlapping tiles so that any photo size fits in memory."""
        p, m = s._vit; H, W = tri.shape
        acc, wt = np.zeros((H, W), "f4"), np.zeros((H, W), "f4")
        spots = lambda n: sorted({min(i, max(0, n - tile)) for i in range(0, n, step)})
        ramp = lambda n: np.minimum(np.arange(1, n + 1), np.arange(n, 0, -1)).clip(max=200) / 200
        for y in spots(H):
            for x in spots(W):
                t = tri[y:y+tile, x:x+tile]
                if not (t == 128).any(): continue
                i = p(images=Image.fromarray(rgb[y:y+tile, x:x+tile]), trimaps=Image.fromarray(t), return_tensors="pt").to(s.dev)
                with s.torch.no_grad(), s.torch.autocast(s.dev if s.dev == "cuda" else "cpu", s.half, enabled=s.dev == "cuda"):
                    a = m(**i).alphas[0, 0].float().cpu().numpy()[:t.shape[0], :t.shape[1]]
                w = np.outer(ramp(t.shape[0]), ramp(t.shape[1])).astype("f4")
                acc[y:y+tile, x:x+tile] += a * w; wt[y:y+tile, x:x+tile] += w
        a = ((acc / np.maximum(wt, 1e-6) - .02) / .96).clip(0, 1)
        a[tri == 0] = 0; a[tri == 255] = 1
        return a

    def head_parts(s, rgb, center, size, angle):
        """Label map (hair, skin, clothes...) of a square around one head, which is turned upright first."""
        n = 512; M = cv2.getRotationMatrix2D(tuple(map(float, center)), math.degrees(angle), n / size); M[:, 2] += n / 2 - np.array(center)
        c = cv2.warpAffine(rgb, M, (n, n), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
        i = s._parser; x = cv2.resize(c, (256, 256), interpolation=cv2.INTER_AREA).astype("f4")[None] / 255
        i.set_tensor(i.get_input_details()[0]["index"], x); i.invoke()
        o = cv2.resize(i.get_tensor(i.get_output_details()[0]["index"])[0], (n, n), interpolation=cv2.INTER_LINEAR).argmax(2).astype("u1")
        return cv2.warpAffine(o, M, rgb.shape[1::-1], flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP, borderValue=0)


# ---------- photos and masks

def load_photo(path, turn=0):
    """Upright sRGB image. turn = degrees clockwise, for a scan that lies on its side and has no rotation tag."""
    if pathlib.Path(path).suffix.lower() in {".heic", ".heif"}:
        import pillow_heif; pillow_heif.register_heif_opener()
    im = Image.open(path); icc = im.info.get("icc_profile")
    im = ImageOps.exif_transpose(im).convert("RGB")
    if turn: im = im.rotate(-turn, expand=True)
    if icc:    # phones save wide-gamut colour; most design and video tools expect sRGB
        try: im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB")) or im
        except ImageCms.PyCMSError: pass
    return im


def find_photo(info, folder):
    """Where the photo is now: where it was, or at the same place relative to the cutouts if both were moved."""
    p = pathlib.Path(info["photo_path"]); return p if p.exists() else folder / info.get("photo_near", info["photo"])


def open_photo(info, folder):
    """The photo as it was when the cutout was made, or None if it is gone or was changed."""
    p = find_photo(info, folder); im = load_photo(p, info.get("rotate", 0)) if p.exists() else None; return im if im and list(im.size) == info["photo_size"] else None


def dist(m):
    """Distance of every pixel to the nearest True pixel of m."""
    if not m.any(): return np.full(m.shape, 1e6, "f4")
    return cv2.distanceTransform((~m).astype("u1"), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
def grow(m, r): return dist(m) <= r
def shrink(m, r): return dist(~m) > r
def opened(m, r): return grow(shrink(m, r), r) & m    # drops parts thinner than 2r


def outline(polygons, W, H):
    """Mask of polygons given as fractions of the photo."""
    m = np.zeros((H, W), "u1")
    for p in polygons or []: cv2.fillPoly(m, [np.multiply(p, [W, H]).round().astype("i4")], 1)
    return m > 0


def islands(a, share, r):
    """Keep pieces at least `share` as big as the biggest one, with the soft edge around them."""
    lab, n = ndi.label(a > .15)
    if n < 2: return a
    size = ndi.sum_labels(a > .5, lab, range(1, n + 1))
    keep = np.isin(lab, 1 + np.flatnonzero(size >= max(1, size.max() * share)))
    return a * (keep | ((lab == 0) & grow(keep, r)))


# ---------- saving

def paper(x, seed=0, width=PAPER_WIDTH, color=PAPER_COLOR):
    """The cutout on a scissor-cut paper border: smooth, slightly uneven, hair wisps simplified. The canvas grows a little on every side."""
    w = max(6, width * math.sqrt(x.shape[0] * x.shape[1])); pad = int(w * 2.5)
    x = cv2.copyMakeBorder(x, pad, pad, pad, pad, cv2.BORDER_CONSTANT); rng = np.random.default_rng(seed)
    noise = lambda cell: cv2.resize(rng.normal(size=(max(2, int(x.shape[0] / cell)), max(2, int(x.shape[1] / cell)))).astype("f4"), x.shape[1::-1], interpolation=cv2.INTER_CUBIC)
    a = x[..., 3].astype("f4") / 255; d = dist(a >= .5)
    d = cv2.GaussianBlur(d, (0, 0), w * .45) + noise(w * 9) * w * .13
    edge = (w - d + .5).clip(0, 1)
    sheet = np.array(color, "f4") + (cv2.GaussianBlur(rng.normal(size=a.shape).astype("f4"), (0, 0), 1.2) * 9)[..., None]
    rgb = x[..., :3] * a[..., None] + sheet * (1 - a[..., None])
    return np.dstack([rgb.clip(0, 255), np.maximum(edge, a * (d < w * 1.5)) * 255]).astype("u1")


def clean_colour(rgb, a):
    """RGBA with the old background's colour taken out of the soft edges, so there is no halo."""
    from pymatting import estimate_foreground_ml
    f = (estimate_foreground_ml(rgb / 255., a.astype("f8")) * 255).clip(0, 255).round().astype("u1")
    f[~grow(a > 0, 8)] = 0    # real colour stays just past the edge, so that scaling never adds a dark rim
    return np.dstack([f, (a * 255).round().astype("u1")])


def save(dst, name, rgb, a, info, kind, people=(), subject=None, off=(0, 0), hs=None, near=(), notes=()):
    """Trim, clean the edges, write <name>.png, its paper version and a thumbnail, and add it to info with what to watch for."""
    H, W = a.shape; ys, xs = np.where(a > .02)
    if not len(ys): return None
    m = 4; y0, y1, x0, x1 = max(0, ys.min()-m), min(H, ys.max()+1+m), max(0, xs.min()-m), min(W, xs.max()+1+m)
    al = a[y0:y1, x0:x1]; rgba = clean_colour(rgb[y0:y1, x0:x1], al)
    (dst / "thumbs").mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba).save(dst / f"{name}.png")
    Image.fromarray(paper(rgba, len(info["assets"]))).save(dst / f"{name}_paper.png")
    thumbnail(dst, name, rgba)
    X0, Y0 = int(x0 + off[0]), int(y0 + off[1]); FW, FH = info["photo_size"]; solid = a > .5; warn = []; edge = .1 * (hs or min(x1-x0, y1-y0))
    for side, line, hit in (("left", solid[:, 0], off[0] == 0), ("right", solid[:, -1], off[0] + W == FW), ("top", solid[0], off[1] == 0), ("bottom", solid[-1], off[1] + H == FH)):
        if hit and line.sum() > edge: warn.append(f"cut off by the photo edge: {side}")
    if near: warn.append("touches " + ", ".join(near) + ": check the shared edge")
    warn += notes
    if al.max() < .9 or (al > .9).mean() < .05: warn.append("mostly see-through, probably a failed cut")
    if hs and hs < 250: warn.append("small head, avoid close-ups")
    if not hs and max(x1-x0, y1-y0) < 400: warn.append("small, avoid close-ups")
    for p in people:
        if p["head"] is None: continue
        cx, cy = map(int, p["head"]); r = int(.4 * p["hs"]); g = cv2.cvtColor(rgb[max(0, cy-r):cy+r, max(0, cx-r):cx+r], cv2.COLOR_RGB2GRAY)
        if min(g.shape) > 20 and cv2.Laplacian(cv2.resize(g, (256, 256), interpolation=cv2.INTER_AREA), cv2.CV_64F).var() < 60: warn.append("soft focus"); break
    asset = dict(file=f"{name}.png", paper=f"{name}_paper.png", kind=kind, people=[p.get("name") or p["id"] for p in people], subject=subject, size=[int(x1-x0), int(y1-y0)], position_in_photo=[X0, Y0], warnings=warn,
        joints={p["id"]: {j: [round(float(x - x0)), round(float(y - y0))] for j, (x, y, c) in zip(JOINTS, p["joints"]) if c > .5 and x0 <= x < x1 and y0 <= y < y1} for p in people})
    info["assets"] = [q for q in info["assets"] if q["file"] != asset["file"]] + [asset]
    return asset


def thumbnail(dst, name, rgba):
    t = Image.fromarray(rgba); t.thumbnail((700, 700)); (dst / "thumbs").mkdir(exist_ok=True); t.save(dst / "thumbs" / f"{name}.webp", quality=85)


def write_info(dst, info):
    tmp = dst / "info.json.tmp"; tmp.write_text(json.dumps(info, ensure_ascii=False, indent=1), "utf-8"); tmp.replace(dst / "info.json")


# ---------- tone. All of these leave the alpha channel alone and ignore whatever is outside the cutout.

def to_lab(x): return cv2.cvtColor(x[..., :3].astype("f4") / 255, cv2.COLOR_RGB2LAB)
def from_lab(lab, x): return np.dstack([(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255).clip(0, 255).round().astype("u1"), x[..., 3]])


def tone_of(x):
    """(lightness 0-100, yellowness) of the middle of a picture. On a head cutout that is the face, without beard and hair."""
    h, w = x.shape[:2]; m = x[int(h*.35):int(h*.75), int(w*.25):int(w*.75)]; ok = m[..., 3] > 200
    if ok.sum() < 50: return None
    lab = to_lab(m)[ok]; skin = lab[lab[:, 0] > np.percentile(lab[:, 0], 35)]
    return float(np.median(skin[:, 0])), float(np.median(skin[:, 2]))


def relight(x, now, to):
    """Move a subject whose key area has lightness `now` towards `to` (0-100). Works on light, not on pixels' values: shade is lifted, sunny parts and whites hardly change, black stays black."""
    lum = lambda L: ((L + 16) / 116) ** 3
    now = min(max(now, 3), 97); was, new = lum(now), lum(to); a = x[..., 3].astype("f4") / 255; c = x[..., :3].astype("f4") / 255
    lin = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); Y = lin @ np.array([.2126, .7152, .0722], "f4")
    k = min(1, 800 / max(a.shape)); small = lambda v: cv2.GaussianBlur(cv2.resize(v, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), (0, 0), 14)
    around = cv2.resize(small(Y * a) / (small(a) + 1e-4), a.shape[::-1], interpolation=cv2.INTER_LINEAR)
    gain = np.clip(np.maximum(around, 1e-4), 1e-4, 1) ** (math.log(new) / math.log(was) - 1)
    y = Y * (np.minimum(gain, new / was) if new > was else np.maximum(gain, new / was))
    if new > was: y = np.where(y > .7, np.maximum(np.minimum(Y, y), .7 + .3 * (1 - np.exp(-(y - .7) / .3))), y)    # no burnt spots
    lin = (lin * (y / np.maximum(Y, 1e-5))[..., None]).clip(0, 1)
    return np.dstack([(np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055) * 255).clip(0, 255).round().astype("u1"), x[..., 3]])


def contrast(x, amount):
    """amount 0.2 = a bit more, -0.2 = a bit less. An S-curve around the subject's own middle tone, so it gets neither lighter nor darker."""
    lab = to_lab(x); ok = x[..., 3] > 200
    if not ok.any(): return x
    mid = float(np.median(lab[..., 0][ok])); L = lab[..., 0]; span = np.where(L > mid, 100 - mid, mid) + 1e-3; t = (L - mid) / span
    lab[..., 0] = (mid + span * np.sign(t) * (np.abs(t) + amount * np.abs(t) * (1 - np.abs(t)))).clip(0, 100)
    return from_lab(lab, x)


def colour(x, saturation=0, warmth=0):
    """saturation 0.15 = a bit richer, -1 = black and white. warmth in Lab steps: 5 = warmer, -5 = cooler."""
    lab = to_lab(x); lab[..., 1:] *= 1 + saturation; lab[..., 2] += warmth * (lab[..., 0] / 60).clip(0, 1); return from_lab(lab, x)


def sharpen(x, steps):
    """steps = [(blur radius in pixels, strength), ...]. Lightness only. Grain weaker than about 1.5 levels is left alone, and nothing is invented."""
    lab = to_lab(x); L = lab[..., 0]; w = x[..., 3].astype("f4") / 255; add = np.zeros_like(L)
    for r, k in steps:
        d = L - cv2.GaussianBlur(L * w, (0, 0), r) / (cv2.GaussianBlur(w, (0, 0), r) + 1e-4)
        add += k * np.sign(d) * np.maximum(np.abs(d) - .6, 0)
    lab[..., 0] = np.where(w > .02, L + add.clip(-12, 12), L).clip(0, 100)
    return from_lab(lab, x)
