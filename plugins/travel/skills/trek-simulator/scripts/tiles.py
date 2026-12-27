"""Quadtree map tiles -> public/data/tiles/{level}/{x}_{y}.bin, and the 4096 x 4096 overview used for ridge shadows and reflections.

A tile at level L covers 2 * far / 2^L metres: 256 x 256 height cells, 512 x 512 photo pixels. The finest level is always 128 m wide.
Pack: u32 json length | json | webp colour | webp of 4 stacked grey pictures (greenness, sky view, tree height, footpaths) | deflate heights | deflate shore distance
Finer levels exist only near the route. How near is REACH.
"""
import io, json, math, struct, zlib
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
import osm, sources as src, world
from world import OUT, RAW, W, grid, merc, say, smooth, to_ll, to_xy

REACH = [240, 1100, 2400, 5200, 12000]      # metres from the route for the finest level, the next, ...
ROADS = dict(track=2.6, service=3.5, unclassified=4.5, residential=5, living_street=4.5, tertiary=6, secondary=7, primary=8, trunk=9, motorway=11)
lin = lambda a: (np.asarray(a, 'float32') / 255) ** 2.2
BARE = (60, 70, 80)      # rock, ice, water: the tree model sometimes sees trees there
GREEN = np.full(256, .40, 'float32')      # how green each land cover class is by itself
for c, v in {0: .42, 10: .74, 20: .68, 30: .66, 40: .62, 50: .42, 60: .30, 70: 0, 80: .45, 90: .66, 95: .74, 100: .58}.items():
    GREEN[c] = v


def shrink(a, k):
    return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k, *a.shape[2:]).mean((1, 3))


def bilinear(a, e, n):
    """read an overview raster (cell centres, over the root box) at points"""
    r = W()['root']
    c = 2 * r / a.shape[0]
    at = [(r - n) / c - .5, (e + r) / c - .5]
    f = lambda q: map_coordinates(np.asarray(q, 'float32'), at, order=1, mode='nearest')
    return f(a) if a.ndim == 2 else np.stack([f(a[..., i]) for i in range(a.shape[2])], -1)


# ---------- overview ----------
def _block(j):
    what, i, k, name = j
    N, B, r = 4096, 512, W()['root']
    c = 2 * r / N
    e, n = grid(-r + (k * B + .5) * c, r - (i * B + .5) * c, c, B)
    if what == 'height':
        return i, k, world.surface(e, n, c)
    lon, lat = to_ll(e, n)
    u, v = merc(lon, lat)
    if what == 'canopy':
        return i, k, src.canopy(u, v, c / math.cos(math.radians(W()['lat'])) / src.EARTH) * ~np.isin(src.landcover(lon, lat, c / 111320), BARE)
    if what == 'cover':
        return i, k, src.landcover(lon, lat, c / 111320)
    t = world._tiles(name)
    return i, k, np.dstack(t.sample(u, v, t.zoom(W()['lat'], c)))


def raster(what, name=None):
    """4096 x 4096 raster over the root box, cached"""
    p = RAW / f"over_{what}{'_' + name if name else ''}.npy"
    if not p.exists():
        out = None
        for i, k, a in world.parallel(_block, [(what, i, k, name) for i in range(8) for k in range(8)]):
            if out is None:
                out = np.zeros((4096, 4096) + a.shape[2:], a.dtype)
            out[i * 512:i * 512 + 512, k * 512:k * 512 + 512] = a
        np.save(p, out)
        say('overview', what, name or '')
    return np.load(p, mmap_mode='r')


def sky_view(h, cell, radii, dirs):
    """share of the sky seen from each cell, 0..1"""
    acc = np.zeros(h.shape, 'float32')
    for k in range(dirs):
        a, hz = 2 * math.pi * (k + .5) / dirs, np.zeros(h.shape, 'float32')
        for r in radii:
            dy, dx = round(math.sin(a) * r), round(math.cos(a) * r)
            if dx or dy:
                np.maximum(hz, (np.roll(h, (-dy, -dx), (0, 1)) - h) / (math.hypot(dx, dy) * cell), out=hz)
        acc += hz / np.sqrt(1 + hz * hz)
    return 1 - acc / dirs


def sun(az, el):
    a, e = np.radians(az), np.radians(el)
    return np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)


def lit(h, cell, az, el, reach=1800):
    """0..1 how much of the sun reaches each cell past the ridges"""
    a, t, best, d = np.radians(az), np.tan(np.radians(el)), np.full(h.shape, -1e3, 'float32'), cell * 1.5
    while d < reach:
        dx, dy = round(math.sin(a) * d / cell), -round(math.cos(a) * d / cell)
        np.maximum(best, np.roll(h, (-dy, -dx), (0, 1)) - d * t, out=best)
        d += max(cell, d * .06)
    return 1 - np.clip((best - h) / 8 + .5, 0, 1)


def colour():
    """One gain map per photo service: takes the photographed sun and shadows out of the picture and brings every service to real reflectance.

    The app lights the ground itself. A photo that still carries its own morning shadows looks wrong under any other sun."""
    names = W()['photo']
    h, sv, cano, cell = raster('height'), np.load(RAW / 'over_sky.npy'), raster('canopy'), 2 * W()['root'] / 4096
    k = 2
    H = shrink(np.asarray(h) + np.asarray(cano), k)
    gy, gx = np.gradient(gaussian_filter(shrink(h, k), .7), cell * k)
    nz = 1 / np.sqrt(1 + gx * gx + gy * gy)
    N = (-gx * nz, gy * nz, nz)
    sv = shrink(sv, k)
    flat, sure = [], []
    for name in names:
        a = np.asarray(raster('photo', name))
        w = shrink(a[..., 3:], k)[..., 0]
        rgb = shrink(lin(np.clip(a[..., :3], 0, 255)), k)
        g = np.zeros(rgb.shape, 'float32')
        L = np.log(rgb.mean(2) + .004)
        s = (w > .98) & (shrink(cano, k) < 1.5) & (rgb.min(2) < .5) & (rgb.max(2) > .008) & (np.hypot(gx, gy) > .1)
        best = (0, 0, 0)
        if s.sum() > 3000:
            q = np.flatnonzero(s.ravel())
            q = q[np.random.default_rng(3).integers(0, len(q), 60000)]
            for el in (32, 42, 52, 62):
                for az in range(0, 360, 12):
                    u = sun(az, el)
                    c = np.clip(sum(a.ravel()[q] * b for a, b in zip(N, u)), 0, 1)
                    best = max(best, (float(np.corrcoef(np.log(.25 * sv.ravel()[q] + c), L.ravel()[q])[0, 1]), az, el))
        r, az, el = best
        say(f'photo {name}: covers {w.mean():.0%}, taken with the sun at {az} degrees, {el} high (r = {r:.2f}{"" if r > .3 else ", too weak: left alone"})')
        if r > .3:
            u = sun(az, el)
            v = gaussian_filter(lit(H, cell * k, az, el), .7)
            c = np.clip(sum(a * b for a, b in zip(N, u)), 0, 1) * v
            for i, sky in enumerate((.24, .28, .36)):
                g[..., i] = np.clip(-np.log2(np.clip((sky * sv + c) / (sky + u[2]), .12, 3)) * .8 * min(1, r / .5), -1, 1.7)
            g = gaussian_filter(g, (.6, .6, 0))
        flat.append(np.log2(rgb + .004) + g)
        sure.append(w * (rgb.min(2) < .45))
        np.save(RAW / f'gain_{name}.npy', g)
    # tone of the worldwide pictures -> real ground reflectance, measured where both exist; 'season' already is reflectance
    tone = dict(mosaic=([.65, .65, .65], [-1.40, -1.13, -1.45])).get(names[-1], ([.768, .853, 1.327], [1.52, 1.28, 3.52]))
    ref, seen = flat[-1] * np.array(tone[0], 'float32') + np.array(tone[1], 'float32'), sure[-1]
    flat[-1] = None
    if 'season' in names:
        i = names.index('season')
        ref, seen = ref + (flat[i] - ref) * sure[i][..., None], np.maximum(seen, sure[i])
    for i, name in enumerate(names):
        g = np.load(RAW / f'gain_{name}.npy')
        if i == len(names) - 1:
            a = np.log2(shrink(lin(np.clip(np.asarray(raster('photo', name))[..., :3], 0, 255)), k) + .004)
            g += (a + g) * (np.array(tone[0], 'float32') - 1) + np.array(tone[1], 'float32')
        elif name != 'season':      # flight strips and odd white balance: take the broad colour from the satellite, keep the detail
            w = sure[i] * seen
            low = lambda a, q: gaussian_filter(a * w[..., None], (q, q, 0)) / np.maximum(gaussian_filter(w, q), .02)[..., None]
            q = 350 / (cell * k)
            g += np.clip(low(ref - flat[i], q), -1.6, 1.6) * .9 * np.clip(gaussian_filter(w, q), 0, 1)[..., None]
        g = np.clip(g / 2.2, -2.4, 2.4)      # for pixels as stored, not linear light
        np.save(RAW / f'gain_{name}.npy', g.astype('float16'))
        a = np.asarray(raster('photo', name))      # colour of the sunny ground around each spot, to fill the shadows of trees and gullies with
        b = shrink(np.clip(a[..., :3], 0, 255), k) * np.exp2(g)
        w = (smooth(45, 75, b.mean(2)) * shrink(a[..., 3:], k)[..., 0] + 1e-4)[..., None]
        near, wide = (gaussian_filter(b * w, (q, q, 0)) / gaussian_filter(w, (q, q, 0)) for q in (4, 40))
        t = np.clip(gaussian_filter(w, (4, 4, 0)) * 8, 0, 1)
        np.save(RAW / f'fill_{name}.npy', (near * t + wide * (1 - t)).astype('float16'))
    say('colour matched')


@lru_cache(16)
def _gain(name, what='gain'):
    p = RAW / f'{what}_{name}.npy'
    return np.load(p, mmap_mode='r') if p.exists() else None


def photo(e, n, spacing):
    """graded colour, 0..255"""
    lon, lat = to_ll(e, n)
    u, v = merc(lon, lat)
    layers = []
    for name in W()['photo']:
        t = world._tiles(name)
        if name not in (W()['photo'][-1], 'season') and spacing > 40:      # far away the satellite picture is as sharp and more even
            continue
        a, w = t.sample(u, v, t.zoom(W()['lat'], spacing), 1 if spacing > 5 or name != W()['photo'][-1] else 3)
        if w.max() < .01:
            continue
        g = _gain(name)
        if g is not None:
            hi = np.clip((a.min(-1, keepdims=True) - 205) / 40, 0, 1)      # snow stays white
            b = a * (np.exp2(bilinear(g, e, n)) * (1 - hi) + hi)
            a = np.where(b > 190, 190 + (b - 190) * .55, b) * (1 - hi) + np.maximum(a, b) * hi
            f = _gain(name, 'fill')
            if f is not None and spacing <= 10:      # the app throws its own shadows: brighten the photographed ones
                k = smooth(62, 24, a.mean(-1, keepdims=True))
                a = a * (1 - .1 * k) + .55 * bilinear(f, e, n) * k
        layers.append((a, w))
        if w.min() > .999:
            break
    if not layers:
        return np.full(e.shape + (3,), 90, 'float32')
    a, w = src.over(layers)
    return np.clip(np.where(w[..., None] > .01, a, 235), 0, 255)      # satellite pictures drop out where snow blinds the sensor


# ---------- one tile ----------
size = lambda L: 2 * W()['far'] / 2 ** L


def webp(a, q):
    b = io.BytesIO()
    Image.fromarray(a).save(b, 'WEBP', quality=q, method=4)
    return b.getvalue()


@lru_cache(1)
def _paths():
    """the route, footpaths and roads near it: lines in east/north, width in metres, paved or not, and an index"""
    from shapely import LineString, STRtree, get_parts, union_all
    legs = [(np.c_[l['x'], -np.array(l['z'])], dict(walk=0, train=3.4).get(l['kind'], 5.5), 0) for l in json.loads((OUT / 'journey.json').read_text())['legs'] if l['kind'] not in ('gondola', 'boat')]
    ls, own = list(legs), union_all([LineString(l).simplify(1).buffer(12) for l, w, _ in legs if not w])      # simplified first: a point every metre costs 5 GB here
    f = f"way[highway~'^(path|footway|steps|bridleway|{'|'.join(ROADS)})$'](around:1500,{osm.line(_ll())});out geom;"
    for w in osm.query('paths', f):
        t = w['tags']
        if len(w['geometry']) > 1 and not t.get('tunnel'):
            wide = ROADS.get(t['highway'], 0)
            paved = wide and t.get('surface', 'asphalt' if wide > 4 else '') in ('asphalt', 'paved', 'concrete', 'paving_stones', 'chipseal')
            line = LineString(np.c_[to_xy([p['lon'] for p in w['geometry']], [p['lat'] for p in w['geometry']])])
            ls += [(q.coords, wide, paved) for q in ([line] if wide else get_parts(line.difference(own))) if q.length > 1]      # the route was moved onto the ground: its old line must go
    g = [LineString(l) for l, _, _ in ls]
    return g, [q[1:] for q in ls], STRtree(g)


def _ll():
    import route
    return route.line_ll(step=50)


def path_mask(x0, n1, s):
    """255 exp(-d^2 / 2 s^2), s = 0.8 m, so the shader can turn it back into the distance from the middle of the path; and where asphalt lies"""
    from shapely.geometry import box
    k = max(1, round(s / 256 / .5))
    N, m = 256 * k + 32, 16
    c = s / 256 / k
    G, kind, T = _paths()
    thin, wide, tar = (Image.new('L', (N, N)) for _ in range(3))
    for i in T.query(box(x0 - 9, n1 - s - 9, x0 + s + 9, n1 + 9)):
        w, paved = kind[i]
        p = [((x - x0) / c + m, (n1 - y) / c + m) for x, y in G[i].coords]
        ImageDraw.Draw(wide if w else thin).line(p, fill=255, width=max(1, round((w - .6) / c)) if w else 1, joint='curve' if w else None)
        if paved:
            ImageDraw.Draw(tar).line(p, fill=255, width=max(1, round(w / c)), joint='curve')
    cut = lambda a: np.clip(shrink(a[m:-m, m:-m], k), 0, 255).astype('uint8')
    soft = lambda a: gaussian_filter(np.asarray(a, 'float32'), .8 / c)
    if not thin.getbbox() and not wide.getbbox():
        return np.zeros((256, 256), 'uint8'), None
    line = np.exp(-(distance_transform_edt(np.asarray(thin) == 0) * c) ** 2 / 1.28) * 255 if thin.getbbox() else 0
    return cut(np.maximum(line, soft(wide) * 1.3 if c < 1.5 else 0)), cut(soft(tar)) if tar.getbbox() and c < 6 else None


def tile(j):
    L, x, y = j
    s, far, root = size(L), W()['far'], W()['root']
    x0, n1, v = -far + x * s, far - y * s, s / 256
    H, sd = world.ground(x0 - v, n1 + v, v, 259)
    e, n = grid(x0 + s / 1024, n1 - s / 1024, s / 512, 512)
    col = photo(e, n, s / 512).round().astype('uint8')
    e, n = grid(x0 + v / 2, n1 - v / 2, v, 256)
    lon, lat = to_ll(e, n)
    u, w = merc(lon, lat)
    # greenness: land cover says what grows here, the photo says where exactly
    d = max(5, v * .7)
    a, b = d / 111320 / math.cos(math.radians(W()['lat'])), d / 111320
    prior = sum(np.take(GREEN, src.landcover(lon + i * a, lat + k * b, v / 111320)) for i, k in ((0, 0), (1, 1), (-1, 1), (1, -1), (-1, -1))) / 5
    p = shrink(col.astype('float32'), 2)
    look = np.clip((1.6 * (p[..., 1] - p[..., 0]) + .5 * (p[..., 1] - p[..., 2])) / 255, -.2, .2)
    white = smooth(165, 205, p.min(2)) * smooth(.45, .25, prior)
    green = np.clip(prior * .72 + .5 * .28 + look * 1.4 * smooth(.04, .3, prior), 0, 1) * (1 - white)
    l = p.mean(2)      # bright and grey, but not as white as snow: a road, a yard, gravel or limestone, whatever the land cover says. The app would draw it as snow or pale grass
    grey = smooth(28, 12, np.ptp(p, axis=2)) * smooth(225, 205, l) * (src.landcover(lon, lat, v / 111320) != 70)
    green *= 1 - .8 * grey * smooth(105, 140, l)
    grey = np.asarray(Image.fromarray((grey * 255).astype('uint8')).resize((512, 512), Image.BILINEAR), 'float32')[..., None] / 255
    col = (col * (1 - grey * (1 - np.minimum(1, 155 / np.maximum(col.mean(2, keepdims=True), 1))))).round().astype('uint8')
    inside = max(abs(x0), abs(x0 + s), abs(n1), abs(n1 - s)) <= root
    if inside:
        can = src.canopy(u, w, v / math.cos(math.radians(W()['lat'])) / src.EARTH) * ~np.isin(src.landcover(lon, lat, v / 111320), BARE)
        sky = bilinear(np.load(RAW / 'over_sky.npy', mmap_mode='r'), e, n)
        if v <= 4:
            g = 12
            big = np.pad(H[1:-1, 1:-1], g, mode='edge')
            sky *= np.clip(sky_view(big, v, [1, 2, 3, 5, 8], 8)[g:-g, g:-g][:256, :256] * 1.02, 0, 1)
    else:
        can, sky = np.zeros((256, 256), 'float32'), np.full((256, 256), .92, 'float32')
    way, tar = path_mask(x0, n1, s) if s <= 1024 else (np.zeros((256, 256), 'uint8'), None)
    if tar is not None and src.PRESETS[W()['photo'][0]][3] < 17:      # a satellite picture shows no roads
        a = np.asarray(Image.fromarray(tar).resize((512, 512), Image.BILINEAR), 'float32')[..., None] / 255
        col = (col * (1 - a) + np.array([112, 111, 108]) * a).round().astype('uint8')
    aux = np.concatenate([(green * 255).astype('uint8'), (np.clip(sky, 0, 1) * 255).astype('uint8'), np.clip(can * 4, 0, 255).astype('uint8'), way])
    # heights: quantised, second differences, two byte planes
    lo, hi = float(H.min()), float(H.max())
    st = max(.01 * 2 ** max(0, W()['lmax'] - 1 - L), (hi - lo) / 65000)
    Q = np.round((H - lo) / st).astype('int64')
    d = Q.copy()
    d[:, 1:] -= Q[:, :-1]
    q = d.copy()
    q[1:] -= d[:-1]
    q = q.astype('uint16')
    hb = zlib.compress((q & 255).astype('uint8').tobytes() + (q >> 8).astype('uint8').tobytes(), 7)
    sb = b'' if sd is None or sd.max() < -7 else zlib.compress(np.clip(np.round(sd * 4), -127, 127).astype('int8').tobytes(), 7)
    cb, ab = webp(col, 82), webp(aux, 70)
    head = json.dumps(dict(c=len(cb), a=len(ab), h=len(hb), s=len(sb), lo=round(lo, 4), st=st, hi=round(hi, 2), cm=round(float(can.max()), 1))).encode()
    head += b' ' * (-len(head) % 4)
    f = OUT / 'tiles' / str(L)
    f.mkdir(parents=True, exist_ok=True)
    (f / f'{x}_{y}.bin').write_bytes(struct.pack('<I', len(head)) + head + cb + ab + hb + sb)
    return j


def jobs():
    """{level: [(x, y)]}: everything to the horizon coarsely, then ever closer to the route"""
    far, root, top = W()['far'], W()['root'], W()['lmax']
    J = json.loads((OUT / 'journey.json').read_text())['legs']
    pts = {k: cKDTree(np.concatenate([np.c_[l['x'], l['z']][::8] for l in J if l['trek'] or k])) for k in (0, 1)}
    fine = world.lidar(*[q[::200] for q in pts[0].data.T]) > .3 or W()['photo'][0] != src.FALLBACK['photo']
    out = {}
    for L in range(top + 1):
        s = size(L)
        i = np.arange(2 ** L)
        near = top - L
        if near >= len(REACH):
            i = i if L <= 4 else i[(-far + i * s >= -root) & (-far + i * s < root)]
            out[L] = [(int(a), int(b)) for b in i for a in i]
            continue
        if near == 0 and not fine:
            say('no fine tiles: the sources are too coarse for them')
            continue
        i = i[(-far + i * s >= -root) & (-far + i * s < root)]
        X, Z = np.meshgrid(i, i)
        c = np.c_[X.ravel(), Z.ravel()]
        for k, r in ((0, REACH[near]), (1, REACH[near] * .45)):      # transfers get a narrower strip
            m = pts[k].query(-far + (c + .5) * s, distance_upper_bound=r + s)[0] < r + s * .55
            out[L] = sorted(set(out.get(L, [])) | {tuple(int(v) for v in q) for q in c[m]})
    return out


def export(levels=None):
    all_ = jobs()
    (OUT / 'tiles.json').write_text(json.dumps({L: [f'{x}_{y}' for x, y in v] for L, v in all_.items() if L > 4}, separators=(',', ':')))
    world.lakes(), _paths()
    for L in levels or all_:
        todo = [(L, x, y) for x, y in all_.get(L, []) if not (OUT / 'tiles' / str(L) / f'{x}_{y}.bin').exists()]
        for i, _ in enumerate(world.parallel(tile, todo, 4)):
            if i and i % 500 == 0:
                say('  level', L, i, '/', len(todo))
        n = [p.stat().st_size for p in (OUT / 'tiles' / str(L)).glob('*.bin')]
        say(f'level {L}: {size(L):.0f} m tiles, {len(n)} files, {sum(n) / 1e6:.0f} MB')


def overview():
    h = np.asarray(raster('height'), 'float32')
    np.save(RAW / 'over_sky.npy', sky_view(h, 2 * W()['root'] / 4096, [1, 2, 4, 8, 16, 32, 64, 128, 256], 16))
    colour()
    c = 2 * W()['root'] / 4096
    k = np.asarray(raster('canopy'), 'float32')
    top = h + k * .8
    lo = float(top.min())
    st = float(top.max() - lo) / 65000
    Q = np.round((top - lo) / st).astype('int64')
    d = Q.copy()
    d[:, 1:] -= Q[:, :-1]
    q = d.copy()
    q[1:] -= d[:-1]
    q = q.astype('uint16')
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'overview.bin').write_bytes(zlib.compress((q & 255).astype('uint8').tobytes() + (q >> 8).astype('uint8').tobytes(), 8))
    rows = list(world.parallel(_graded, range(16)))
    Image.fromarray(np.concatenate(rows)).save(OUT / 'overview.webp', quality=82)
    (RAW / 'over.json').write_text(json.dumps(dict(lo=lo, st=st, top=float(h.max()))))
    say(f'overview: {c:.0f} m cells, {h.min():.0f} to {h.max():.0f} m')


def _graded(i):
    r = W()['root']
    c = 2 * r / 4096
    e, n = np.meshgrid(-r + (np.arange(4096) + .5) * c, r - (np.arange(256) + i * 256 + .5) * c)
    return photo(e, n, c).round().astype('uint8')
