# /// script
# requires-python = "==3.12.*"
# dependencies = ["torch", "torchvision", "transformers>=4.56,<5", "ai-edge-litert", "pillow", "pillow-heif", "numpy", "scipy", "opencv-python-headless", "einops", "kornia", "timm", "accelerate", "pymatting", "pyyaml"]
# ///
"""Turn photos into transparent PNG cutouts. Everything runs on this machine, and the photos are never changed.

    uv run cut.py photo.jpg                      # people if there are any, otherwise the main subject  ->  cutouts/photo/
    uv run cut.py photos/ --out cutouts          # a whole folder; photos already done are skipped
    uv run cut.py photos/ --only beach --force   # redo the photos whose name contains "beach"
    uv run cut.py desk.jpg --what cup            # every cup (any of the 80 COCO names: dog, car, bottle, chair...)
    uv run cut.py desk.jpg --what subject        # whatever stands out, even if there are people
    uv run cut.py desk.jpg --point .42,.61 --name stapler       # the thing at this spot (fractions of the photo); repeat --point to add spots
    uv run cut.py desk.jpg --box .3,.5,.6,.8 --name stapler     # the thing in this box
    uv run cut.py photos/ --who                  # cuts nothing: numbers the people on a copy of each photo and drafts index.yaml, so somebody can name them

Every photo gets a folder with <name>.png, <name>_paper.png, thumbs/ and info.json. For people: together.png (people who touch, with an animal
they ride or hold), one file per person, and <person>_head.png. Names come from index.yaml beside the photos (or --index); without it
people are p1, p2... from left to right. See references/organising.md for the index and references/subjects.md for choosing a mode.
"""
import argparse, json, math, os, pathlib, time
import cv2, numpy as np, yaml
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
import cutlib as L
from cutlib import dist, grow, opened, shrink

# Distances are shares of the person's head height, so they hold at any photo size.
MIN_HEIGHT = .25               # people shorter than this share of the photo are background (--min-height)
HAIR_OUT, HAIR_IN = .24, .09   # width of the zone re-examined around hair
BODY_OUT, BODY_IN = .05, .04   # ... and around clothes and skin
HELD_MAX = .1                  # held things (glass, phone) up to this share of the person are kept
CLUTTER = {"chair", "couch", "bed", "dining table", "bench", "tv", "potted plant", "backpack", "handbag", "suitcase"}
ANIMALS = {"bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"}


# ---------- people

def head_box(k, box):
    """Head centre, head height and tilt from the joints."""
    ok = k[:, 2] > .3; face = k[:5][ok[:5]]; tall = box[3] - box[1]
    if len(face) < 2: return None, .2 * tall, 0
    d = lambda a, b: np.hypot(*(k[a, :2] - k[b, :2])) if ok[a] and ok[b] else 0
    drop = np.hypot(*(k[5:7, :2].mean(0) - face[:, :2].mean(0))) if ok[5] and ok[6] else 0
    wide = max(d(1, 2) * 3.6, d(3, 4) * 1.7, d(0, 3) * 1.75, d(0, 4) * 1.75)    # nose to ear is for faces seen from the side
    v = k[1, :2] - k[2, :2]    # the person's left eye is on the picture's right
    return face[:, :2].mean(0), max(wide, min(drop * 1.15, 2 * max(wide, 1)), .04 * tall), math.atan2(v[1], v[0]) if ok[1] and ok[2] else 0


def merge_duplicates(masks):
    """The detector sometimes reports one person twice. Returns groups of indexes."""
    groups = []
    for i in sorted(range(len(masks)), key=lambda i: -masks[i].sum()):
        for g in groups:
            if (masks[i] & masks[g[0]]).sum() > .7 * masks[i].sum(): g.append(i); break
        else: groups.append([i])
    return groups


def touching(masks, r, known=lambda i, j: False):
    """Groups of people whose outlines come within r pixels of each other, or who are known to touch."""
    n = len(masks); lab = list(range(n)); fat = [grow(m, r) for m in masks]
    for i in range(n):
        for j in range(i):
            if known(i, j) or (fat[i] & masks[j]).any(): lab = [lab[j] if l == lab[i] else l for l in lab]
    return [[i for i in range(n) if lab[i] == l] for l in sorted(set(lab))]


def spot(p):
    return p["head"] if p["head"] is not None else np.array([(p["box"][0] + p["box"][2]) / 2, p["box"][1] + p["hs"] / 2])


def put_names(people, known, W, H):
    """Match the people found here with the index by head position. Returns the named people nobody was found for."""
    pairs = []
    for j, q in enumerate(known):
        if not q.get("head"): continue
        x, y = np.multiply(q["head"], [W, H])
        for i, p in enumerate(people):
            r = int(.15 * p["hs"]) + 1; face = p["mask"][max(0, int(y)-r):int(y)+r, max(0, int(x)-r):int(x)+r]
            d = float(np.hypot(*(spot(p) - (x, y)))) / p["hs"]
            if d < .8 or (face.size and face.mean() > .9): pairs.append((round(d, 1) + (not face.size or face.mean() < .5), -int(p["mask"].sum()), i, j))
    left, right = set(), set()
    for _, _, i, j in sorted(pairs):
        if i in left or j in right: continue
        left.add(i); right.add(j); q = known[j]; people[i].update(place=j + 1, near=set(q.get("touching") or []), head_only=q.get("head_only"))
        if q.get("name"): people[i].update(at=np.multiply(q["head"], [W, H]), name=str(q["name"]), rescued=not people[i]["main"], main=True)
    for i, p in enumerate(people):    # a veil or a hat reported as one more person: give it back to its owner
        for o in people:
            if i in left or not o.get("name") or np.hypot(*(spot(p) - spot(o))) > .3 * o["hs"]: continue
            a, b = p["box"], o["box"]; x, y = spot(o)
            if not (a[0] <= x <= a[2] and a[1] <= y <= a[3]): continue    # somebody behind, not a veil
            if max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1])) < .85 * (a[2] - a[0]) * (a[3] - a[1]): continue
            o["boxes"] += p["boxes"]; o["mask"] = o["mask"] | p["mask"]; o["logit"] = np.maximum(o["logit"], p["logit"]); o["box"] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]; p["gone"] = True; break
    people[:] = [p for p in people if not p.get("gone")]
    return [q["name"] for j, q in enumerate(known) if q.get("name") and j not in right]


def find_people(M, im, A, found, known, min_height):
    """Everybody in the photo, from left to right. main = worth a cutout."""
    W, H = im.size; boxes = [b for l, b in found if l == "person"]
    if not boxes: return [], []
    logits = M.segment(im, boxes); masks = [m > 0 for m in logits]; people = []
    for g in merge_duplicates(masks):
        b = np.array([boxes[i] for i in g]); box = [*b[:, :2].min(0).tolist(), *b[:, 2:].max(0).tolist()]; m = np.any([masks[i] for i in g], 0)
        if m.any(): people.append(dict(boxes=[boxes[i] for i in g], box=box, mask=m, logit=np.max([logits[i] for i in g], 0), main=A[m].mean() > .6 and box[3] - box[1] > min_height * H))
    if not people: return [], []
    people.sort(key=lambda p: (p["box"][0] + p["box"][2]) / 2)
    for p, k in zip(people, M.joints(im, [p["box"] for p in people])): p["joints"] = k; p["head"], p["hs"], p["tilt"] = head_box(k, p["box"])
    missing = put_names(people, known, W, H)
    for p in people:    # an outline without the face is only hair or a shirt: ask again and point at the face
        if not p.get("name"): continue
        (x, y), r = p["at"], int(.15 * p["hs"]) + 1; face = p["mask"][max(0, int(y)-r):int(y)+r, max(0, int(x)-r):int(x)+r]
        if face.size and face.mean() > .5: continue
        chest = (p["joints"][5] + p["joints"][6]) / 2
        p["points"] = [[float(x), float(y)]] + ([chest[:2].tolist()] if chest[2] > .5 and chest[0] < W and chest[1] < H else [])
        p["logit"] = np.maximum(p["logit"], M.segment(im, [p["box"]], [p["points"]])[0]); p["mask"] = p["logit"] > 0; p["main"] = True
    for i, p in enumerate([p for p in people if p["main"]], 1): p["id"] = L_id(p.get("name")) or f"p{i}"
    return people, missing


def L_id(name):
    """A name as a file name."""
    return "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-") if name else None


def read_head(M, rgb, p):
    """Where this person's hair and skin are."""
    none = np.zeros(rgb.shape[:2], bool); p.update(hair=none, strands=none, skin=none, parts=None)
    if p["head"] is None: return
    c, ang = p["head"], p["tilt"]
    for _ in range(4):    # a face seen from the side looks small to the joints: when hair or face runs over the edge of the view, step back
        hs = p["hs"]; lab = M.head_parts(rgb, c, 2.3 * hs, ang); own = np.isin(lab, [L.HAIR, L.FACE_SKIN]) & p["mask"]
        rim = (np.hypot(*np.mgrid[-int(c[1]):rgb.shape[0]-int(c[1]), -int(c[0]):rgb.shape[1]-int(c[0])]) > 1.08 * hs) & (lab > 0) & p["mask"]
        if rim.sum() < 50 or (own & rim).sum() < .5 * rim.sum(): break
        p["hs"] = 1.3 * hs
    up = np.array([math.sin(ang), -math.cos(ang)]); yy, xx = np.mgrid[:rgb.shape[0], :rgb.shape[1]].astype("f4")
    down = -((xx - c[0]) * up[0] + (yy - c[1]) * up[1]); side = (xx - c[0]) * -up[1] + (yy - c[1]) * up[0]
    own = np.hypot(down, side) < 1.6 * hs; skin = np.isin(lab, [L.BODY_SKIN, L.FACE_SKIN]) & own
    crown = (down < 0) & (np.hypot(down, side) < .95 * hs)    # hats and headbands the parser misreads
    p.update(hair=((lab == L.HAIR) | (crown & ~skin)) & own, strands=(lab == L.HAIR) & own & (down > 0), skin=skin, parts=(lab, down, side, crown))


def inside(c, sl, box):
    """Share of component c (cropped at slice sl) that falls inside a box."""
    y, x = np.nonzero(c); y, x = y + sl[0].start, x + sl[1].start
    return ((x >= box[0]) & (x <= box[2]) & (y >= box[1]) & (y <= box[3])).mean()


def cut_people(M, rgb, A, people, sel, clutter):
    """(alpha for the chosen people, share of them hidden by things in front). Everyone else counts as background."""
    H, W = A.shape
    sam = cv2.medianBlur(np.any([people[i]["mask"] for i in sel], 0).astype("u1"), 5) > 0    # closes pinholes
    rest = [p["mask"] for i, p in enumerate(people) if i not in sel]; other = np.any(rest, 0) & ~sam if rest else np.zeros_like(sam)
    rivals = [p["mask"] for i, p in enumerate(people) if i not in sel and p["main"]]    # blurry guests don't compete
    hs = float(np.median([people[i]["hs"] for i in sel]))
    near, far = dist(sam), dist(np.any(rivals, 0) & ~sam if rivals else np.zeros_like(sam)); mine = near <= far

    # Furniture in front of a person: the person mask covers it, the scout says no. Thin gaps stay undecided.
    void = opened(sam & (A < .1), .06 * hs)

    # Solid things the scout saw but the person mask missed: hair, straps, a glass, legs behind someone.
    tint = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype("i2")
    tones = [np.median(tint[people[i]["skin"] & sam], 0) for i in sel if (people[i]["skin"] & sam).sum() > 100]
    lab, _ = ndi.label((A > .5) & ~sam & ~other & mine); extra = np.zeros_like(sam)
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        c = lab[sl] == i; area = c.sum()
        if area < 30 or near[sl][c].min() > .15 * hs or np.median(A[sl][c]) < .9: continue
        if (far[sl][c] < 3).sum() > (near[sl][c] < 3).sum(): continue    # belongs to the neighbour
        if not shrink(np.pad(c, 1), .04 * hs).any(): extra[sl] |= c; continue    # thin: strap, rim of hair
        wide = tuple(slice(max(0, s.start - 2), s.stop + 2) for s in sl); cc = lab[wide] == i
        contact = sam[wide][(cv2.dilate(cc.astype("u1"), np.ones((3, 3))) > 0) & ~cc].mean()
        side = sl[1].start == 0 or sl[1].stop == W or sl[0].start == 0    # a stranger leaning into the frame
        held = contact - .2 * side > .6 and area < HELD_MAX * sam.sum()
        limb = len(sel) > 1 and not side and not any(inside(c, sl, o) > .4 for o in clutter)
        costume = area > .5 * sam.sum()    # a huge hat; furniture stays well below this
        hand = (len(sel) > 1 or not rivals) and any((np.abs(tint[sl][c] - t) < (70, 14, 14)).all(1).mean() > .5 for t in tones)    # same skin as the face
        if held or limb or costume or hand: extra[sl] |= c
        else: void[sl] |= c
    core = (sam & ~void) | extra

    seeds = np.any([people[i]["hair"] & core for i in sel], 0); hair = dist(seeds) < HAIR_OUT * hs
    strands = np.any([people[i]["strands"] & core for i in sel], 0)
    tri = np.full((H, W), 128, "u1")
    tri[dist(core) > np.where(hair, HAIR_OUT, BODY_OUT) * hs] = 0
    tri[(~mine & ~core & ~hair) | shrink(void, 3)] = 0
    tri[(dist(~core) > np.where(hair, HAIR_IN, BODY_IN) * hs) & ~(A < .1)] = 255
    tri[shrink(core & (A > .97) & ~other, .035 * hs) & ~strands] = 255    # both models agree
    if other.any():    # own curls may fall over the neighbour, but never over the neighbour's skin
        tri[dist(~other) > np.where(dist(seeds) < .12 * hs, .12, BODY_IN) * hs] = 0
        for i, p in enumerate(people):
            if i not in sel and "skin" in p: tri[shrink(p["skin"] & p["mask"], 3)] = 0
    a = M.refine(rgb, tri)
    a *= np.where(sam, 1, ((cv2.dilate(A, np.ones((9, 9))) - .15) / .35).clip(0, 1))    # background bits the scout never considered part of anyone
    if rivals:    # no threads of the neighbour along a shared edge
        k = 2 * int(.015 * hs) + 3; thin = cv2.morphologyEx(a.astype("f4"), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        a = np.where((far < .1 * hs) & (~hair | (near > .05 * hs)), np.minimum(a, thin), a)
    return L.islands(a, 1 if len(sel) == 1 else .02, .02 * hs).astype("f4"), float((void & sam).sum() / max(1, sam.sum()))    # one person: the main piece; a group: every big piece


def cut_head(M, rgb, a, p):
    """Head, hair and neck only. The neck is left long so that a drawn collar can cover it."""
    hs = p["hs"]; lab, down, side, crown = p["parts"]
    if (lab == L.FACE_SKIN).sum() < .1 * hs ** 2: return None    # no visible face
    neck_end = down < (.84 - .5 * (side / hs) ** 2) * hs
    face = (lab == L.FACE_SKIN) & (down < hs) & (np.abs(side) < hs); n, l = cv2.connectedComponents(face.astype("u1")); face = l == 1 + np.argmax(np.bincount(l.ravel())[1:]); near = (lab == L.ACCESSORY) & (down < .5 * hs)    # glasses and earrings, but not headphones round the neck
    neck, _ = ndi.label(opened((lab == L.BODY_SKIN) & neck_end & (np.abs(side) < .6 * hs), .04 * hs)); neck = np.isin(neck, np.setdiff1d(neck[grow(face, .03 * hs)], 0))    # skin that starts at the face, not a hand or a shoulder
    m = ((lab == L.HAIR) | face | crown | near | neck) & (np.hypot(down, side) < 1.6 * hs) & (a > .3)
    n, l = cv2.connectedComponents(m.astype("u1"))
    if n < 2: return None
    m = ndi.binary_fill_holes(cv2.medianBlur((l == 1 + np.argmax(np.bincount(l.ravel())[1:])).astype("u1"), 2 * int(.012 * hs) + 3) > 0)
    cloth = (a > .5) & ~m; d = dist(m & ((lab == L.HAIR) | crown)); reach = (dist(m) < .03 * hs) | (d < .2 * hs); solid = shrink(cloth, .03 * hs)
    collar = grow(solid, .07 * hs) & ~m & (d > .05 * hs)    # otherwise the shirt's outline survives as a thin line
    tri = np.where(shrink(m, .03 * hs), 255, np.where(solid | collar | ~reach, 0, 128)).astype("u1")
    return L.islands(np.minimum(M.refine(rgb, tri), a), 1, .02 * hs)


def do_people(M, im, A, found, people, entry, dst, info):
    W, H = im.size; stars = [p for p in people if p["main"]]; keep = 1 - cv2.GaussianBlur(L.outline(entry.get("erase"), W, H).astype("f4"), (0, 0), max(W, H) / 1500)
    r = .004 * max(W, H); pets = [(l, b) for l, b in found if l in ANIMALS]
    for n, ((l, b), g) in enumerate(zip(pets, M.segment(im, [b for _, b in pets]) if pets else []), 1):    # an animal joins whoever it touches, or gets its own cutout
        m = g > 0; near = [p for p in stars if not p.get("pet") and (grow(p["mask"], r) & m).any()]
        if not m.any() or A[m].mean() < .6 or (not near and b[3] - b[1] < MIN_HEIGHT * H): continue
        pet = dict(boxes=[b], box=b, mask=m, main=True, pet=True, id=f"{l}{n}", joints=np.zeros((17, 3)), head=None, hs=(near or stars)[0]["hs"], tilt=0, logit=g); people.append(pet); stars.append(pet)
    wanted = [set(map(str, g)) for g in entry.get("groups") or []]
    def pair(i, j): a, b = stars[i], stars[j]; return a.get("place") in b.get("near", ()) or b.get("place") in a.get("near", ()) or any({a.get("name"), b.get("name")} <= g for g in wanted)
    clusters = touching([p["mask"] for p in stars], r, pair); only_named = any(q.get("name") for q in entry.get("people") or [])
    for i, a in enumerate(stars):
        for b in stars[:i]:
            if a["box"][0] < b["box"][2] and b["box"][0] < a["box"][2] and not any({i, stars.index(b)} <= set(g) for g in clusters): print(f"  {b['id']} and {a['id']} are close but were not kept together; for one piece, set touching in the index", flush=True)
    several = sum(len(g) > 1 for g in clusters) > 1
    for n, grp in enumerate(clusters):    # a second, closer look at just these people
        b = np.array([stars[i]["box"] for i in grp]); pad = .6 * max(stars[i]["hs"] for i in grp)
        x0, y0 = np.maximum(0, b[:, :2].min(0) - pad).astype(int); x1, y1 = np.minimum([W, H], b[:, 2:].max(0) + pad).astype(int)
        body = np.any([stars[i]["mask"] for i in grp], 0); others = np.any([p["mask"] for p in people if not any(p is stars[i] for i in grp)] or [np.zeros_like(body)], 0); lab, _ = ndi.label((A > .5) & ~others)
        ys, xs = np.where(np.isin(lab, np.setdiff1d(lab[body], 0)))    # something held high or wide must not be cut by the edge of this closer look
        if len(ys) and (e := (min(x0, max(0, xs.min()-9)), min(y0, max(0, ys.min()-9)), max(x1, min(W, xs.max()+9)), max(y1, min(H, ys.max()+9)))) and (e[2]-e[0]) * (e[3]-e[1]) < 2.5 * (x1-x0) * (y1-y0): x0, y0, x1, y1 = map(int, e)
        c = im.crop((x0, y0, x1, y1)); rgb = np.array(c); shift = lambda q: [float(q[0]-x0), float(q[1]-y0), float(q[2]-x0), float(q[3]-y0)]; mine = lambda p: any(p is stars[k] for k in grp)
        present = [p for p in people if p["mask"][y0:y1, x0:x1].any()]
        flat = [(i, shift(q)) for i, p in enumerate(present) if mine(p) for q in p["boxes"]]    # neighbours stick out of this crop and would come back as noise
        logit = [*M.segment(c, [q for _, q in flat])]
        for i, p in enumerate(present):
            if mine(p) and "points" in p: flat.append((i, None)); logit += [*M.segment(c, [shift(p["box"])], [[[a - x0, b - y0] for a, b in p["points"]]])]
        a0 = np.maximum(M.scout(c), A[y0:y1, x0:x1])    # each look catches things the other misses
        best = np.stack([np.max([p["logit"][y0:y1, x0:x1], *[l for l, (j, _) in zip(logit, flat) if j == i]], 0) for i, p in enumerate(present)]); local = []
        for i, p in enumerate(present):
            if p.get("rescued"): a0[best[i] > 0] = np.maximum(a0[best[i] > 0], .5)    # the scout overlooked someone we want
            q = dict(p, mask=(best[i] > 0) & (best.argmax(0) == i))
            if not p["main"] and (a0[q["mask"]] > .5).mean() < .5: q["mask"] &= a0 < .5    # a blurry guest never claims someone's hand
            if p["main"]: q["joints"] = p["joints"] - [x0, y0, 0]; q["head"] = None if p["head"] is None else p["head"] - [x0, y0]; read_head(M, rgb, q)
            local.append(q)
        clutter = [shift(b) for l, b in found if l in CLUTTER]; ids = [next(j for j, q in enumerate(local) if q.get("id") == stars[i]["id"]) for i in grp]
        named = {local[j]["name"] for j in ids if local[j].get("name")}; bare = lambda sel: all(local[j].get("head_only") for j in sel); gap = {}
        def part(sel): a, gap["share"] = cut_people(M, rgb, a0, local, sel, clutter); return a * keep[y0:y1, x0:x1]
        put = lambda name, a, sel, kind, near=(), notes=(): L.save(dst, name, rgb, a, info, kind, [local[j] for j in sel], off=(x0, y0), hs=min(local[j]["hs"] for j in sel), near=near, notes=[*notes, *(["something stood in front: look for a gap"] if kind != "head" and gap["share"] > .01 else [])])
        if len(grp) > 1 and not bare(ids): put("together" + (f"{n+1}" if several else ""), part(ids), ids, "together")
        done = [set(ids)]
        for names in [*wanted, named]:    # part of the group: the pairs somebody asked for, or everyone with a name, without the strangers
            sel = [j for j in ids if local[j].get("pet") or local[j].get("name") in names]
            if len(names) < 2 or not names <= named or set(sel) in done or bare(sel): continue
            if names not in wanted and len(touching([local[j]["mask"] for j in sel], r)) > 1: continue    # someone stands between them
            done.append(set(sel)); put("together_" + "-".join(local[j]["id"] for j in sel), part(sel), sel, "together", [local[k]["id"] for k in ids if k not in sel])
        for j in ids:
            p = local[j]
            if (len(grp) > 1) if p.get("pet") else (only_named and not p.get("name")): continue    # a horse with a rider has a hole where the rider sits; strangers aren't needed
            a = part([j])
            if not p.get("head_only"): put(p["id"], a, [j], "animal" if p.get("pet") else "person", [local[k]["id"] for k in ids if k != j])
            if p["head"] is not None and (h := cut_head(M, rgb, a, p)) is not None:
                _, down, side, _ = p["parts"]; mouth = (np.abs(down - .33 * p["hs"]) < .06 * p["hs"]) & (np.abs(side) < .1 * p["hs"])
                put(p["id"] + "_head", h, [j], "head", notes=["part of the face is hidden or cut off"] if mouth.any() and h[mouth].mean() < .6 else [])


# ---------- anything else

def cut_thing(M, im, A, mask, soft):
    """Alpha for one thing. mask = its outline from the segmenter, or None for whatever stands out. soft = width of the undecided edge, as a share of its size."""
    rgb = np.array(im); void = np.zeros(A.shape, bool); core = A > .5
    if mask is not None:
        ys, xs = np.where(mask); size = max(np.ptp(ys), np.ptp(xs)) + 1; core = mask
        if A[mask].mean() < .6:    # the scout looked at something else: show it only this part of the photo
            p = int(.25 * size); x0, y0, x1, y1 = max(0, xs.min()-p), max(0, ys.min()-p), min(im.width, xs.max()+p), min(im.height, ys.max()+p); A = np.zeros_like(A); A[y0:y1, x0:x1] = M.scout(im.crop((x0, y0, x1, y1)))
        if A[mask].mean() > .6:
            void = opened(mask & (A < .1), .008 * size); rim = (A > .5) & grow(mask, soft * size); core = (mask | rim) & ~void    # void: the gap in a handle
    if not core.any(): return None
    ys, xs = np.where(core); size = max(np.ptp(ys), np.ptp(xs)) + 1; r = max(3, soft * size)
    tri = np.full(A.shape, 128, "u1"); tri[dist(core) > r] = 0; tri[dist(~core) > r * .7] = 255; tri[shrink(void, 3)] = 0
    if mask is None: tri[(A > .02) & (A < .98) & grow(core, 3 * r)] = 128    # glass, net, smoke, fur: the scout already says it is see-through
    return L.islands(M.refine(rgb, tri), .02, r)


def do_things(M, im, A, found, o, dst, info):
    W, H = im.size; soft = {"hard": .006, "soft": .035}; pick = lambda label: soft[o.edge] if o.edge != "auto" else .035 if label in ANIMALS | {"teddy bear", "potted plant", "person"} else .01; jobs = []
    if o.point: jobs = [(o.name or "object", M.segment(im, points=[[[x * W, y * H] for x, y in o.point] + [[x * W, y * H] for x, y in o.not_point]], labels=[[1] * len(o.point) + [0] * len(o.not_point)])[0] > 0)]
    elif o.box: jobs = [(o.name or "object", m > 0) for m in M.segment(im, [[o.box[0] * W, o.box[1] * H, o.box[2] * W, o.box[3] * H]])]
    elif o.what and o.what != "subject":
        b = [b for l, b in found if l == o.what]
        if b: ms = [m > 0 for m in M.segment(im, b)]; ms = [ms[g[0]] for g in merge_duplicates(ms)]; jobs = [((o.name or o.what.replace(" ", "-")) + (str(i) if len(ms) > 1 else ""), m) for i, m in enumerate(sorted(ms, key=lambda m: np.where(m)[1].mean() if m.any() else 0), 1)]
    else: jobs = [(o.name or "subject", None)]
    for name, m in jobs:
        a = cut_thing(M, im, A, m, pick(o.what or next((l for l, b in found if l in ANIMALS), "")))
        if a is not None: L.save(dst, L_id(name), np.array(im), a * (m is None or 1), info, "object", subject=name)


# ---------- photos

def process(M, path, dst, entry, o):
    im = L.load_photo(path, entry.get("rotate", 0)); found = M.detect(im); A = M.scout(im); things = o.what or o.point or o.box
    old = json.loads((dst / "info.json").read_text("utf-8"))["assets"] if (dst / "info.json").exists() else []
    gone = [] if things else [a for a in old if a.get("by") == "auto"]; kept = [a for a in old if a not in gone]    # a redo replaces its own work only, never what was cut or repaired by hand
    info = dict(photo=path.name, photo_path=str(path.resolve()), photo_near=os.path.relpath(path, dst), photo_size=list(im.size), rotate=entry.get("rotate", 0), assets=list(kept)); dst.mkdir(parents=True, exist_ok=True)
    for a in gone:
        for f in [a["file"], a["paper"], f"thumbs/{a['file'][:-4]}.webp", *(a.get("versions") or {}).values()]: (dst / f).unlink(missing_ok=True)
    redo = [v for a in gone for k, v in (a.get("versions") or {}).items() if not k.endswith("_paper")] + [a["file"] for a in kept if a.get("by") == "repair" and not things]
    if redo: print(f"  made from the old cut, make them again if you still want them: {', '.join(redo)}", flush=True)
    main = False
    if not things:
        people, info["not_found"] = find_people(M, im, A, found, entry.get("people") or [], o.min_height)
        main = any(p["main"] for p in people)
        if main: do_people(M, im, A, found, people, entry, dst, info)
    if not main: do_things(M, im, A, found, o, dst, info)
    for a in info["assets"]: a.setdefault("by", "asked" if things else "auto")
    L.write_info(dst, info); return info


def who(M, path, out, entry, min_height):
    """Number the people so that somebody can name them. Returns a draft entry for the index."""
    im = L.load_photo(path, entry.get("rotate", 0)); W, H = im.size; people, _ = find_people(M, im, M.scout(im), M.detect(im), entry.get("people") or [], min_height); k = 1400 / max(W, H); view = im.resize((round(W * k), round(H * k)), Image.LANCZOS) if k < 1 else im.copy(); k = min(k, 1); D = ImageDraw.Draw(view)
    main = [p for p in people if p["main"]]
    for n, p in enumerate(main, 1):
        x, y = spot(p) * k; r = max(18, .5 * p["hs"] * k); D.ellipse((x - r, y - r, x + r, y + r), outline="#ffd400", width=4); f = max(26, int(r * .6)); D.text((x, max(f + 4, y - r - 4)), str(n), anchor="mb", fill="#ffd400", stroke_width=4, stroke_fill="black", font_size=f)
    (out / "who").mkdir(parents=True, exist_ok=True); view.save(out / "who" / f"{path.stem}.jpg", quality=88)
    return dict(file=path.name, people=[dict(name=p.get("name"), head=[round(float(v), 3) for v in spot(p) / (W, H)]) for p in main])


if __name__ == "__main__":
    pair = lambda s: [float(v) for v in s.split(",")]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("photos", nargs="+", type=pathlib.Path, help="photos or folders"); ap.add_argument("--out", type=pathlib.Path, default=pathlib.Path("cutouts")); ap.add_argument("--index", type=pathlib.Path, help="default: index.yaml in the photo folder")
    ap.add_argument("--only", nargs="*", default=[], help="only photos whose name contains one of these"); ap.add_argument("--force", action="store_true", help="redo photos that are already done; keeps what was cut with --what, --point or --box, and repairs")
    ap.add_argument("--what", help='"subject", or a COCO name such as dog, car, bottle'); ap.add_argument("--point", action="append", type=pair, default=[]); ap.add_argument("--not-point", action="append", type=pair, default=[], help="a spot that is not part of the thing"); ap.add_argument("--box", type=pair); ap.add_argument("--name", help="file name for the thing")
    ap.add_argument("--edge", choices=["auto", "hard", "soft"], default="auto", help="soft for fur, plants and fabric; hard for boxes and metal"); ap.add_argument("--min-height", type=float, default=MIN_HEIGHT, help="ignore people shorter than this share of the photo")
    ap.add_argument("--who", action="store_true"); ap.add_argument("--device", choices=["auto", "cuda", "cpu", "mps"], default="auto"); ap.add_argument("--models", choices=["auto", "full", "lite"], default="auto")
    o = ap.parse_args(); todo, index = [], {}
    for p in o.photos:
        if not p.exists(): ap.error(f"{p} does not exist")
        base = p if p.is_dir() else p.parent; f = o.index or base / "index.yaml"
        if f.exists(): index |= {pathlib.Path(e["file"]).stem: e for e in yaml.safe_load(f.read_text("utf-8")) or []}
        todo += [q for q in (sorted(p.rglob("*")) if p.is_dir() else [p]) if q.suffix.lower() in L.PHOTO_TYPES and not any(s.startswith("_") for s in q.relative_to(base).parts[:-1]) and (not o.only or any(s in q.name for s in o.only))]
    stems = [p.stem for p in todo]; twice = sorted({s for s in stems if stems.count(s) > 1})
    if twice: ap.error("two photos share a name, and their cutouts would overwrite each other: " + ", ".join(twice))
    todo = [p for p in todo if not index.get(p.stem, {}).get("skip") and (o.force or o.who or o.what or o.point or o.box or not (o.out / p.stem / "info.json").exists())]
    print(f"{len(todo)} photos to do", flush=True); M = L.Models(o.device, o.models) if todo else None; failed, drafts = [], []
    if M: print(f"running on {M.dev} with the {M.size} models" + ("; expect a minute or more per photo" if M.dev == "cpu" else ""), flush=True)
    for p in todo:
        t = time.time()
        try:
            if o.who: drafts.append(who(M, p, o.out, index.get(p.stem, {}), o.min_height)); print(f"{p.name}: {len(drafts[-1]['people'])} people", flush=True); continue
            i = process(M, p, o.out / p.stem, index.get(p.stem, {}), o)
        except Exception as e:    # one bad photo must not stop a batch of dozens
            failed.append(p.name); print(f"FAILED {p.name}: " + ("not enough graphics memory: close other programs that use the card, or add --models lite" if "OutOfMemory" in type(e).__name__ else f"{type(e).__name__}: {e}"), flush=True); continue
        print(f"{p.name}: {', '.join(a['file'][:-4] for a in i['assets']) or 'nothing found'} ({time.time()-t:.0f}s)" + (f"  <- not found: {', '.join(i['not_found'])}" if i.get("not_found") else ""), flush=True)
    if drafts: f = o.out / "who" / "index-draft.yaml"; f.write_text(yaml.safe_dump(drafts, allow_unicode=True, sort_keys=False), "utf-8"); print(f"numbered photos and {f.name} are in {f.parent}")
    if failed: raise SystemExit("failed: " + ", ".join(failed))
