"""The trek file, the world frame and the ground surface everything stands on.

World frame: transverse Mercator centred on the trek, in metres. x = east, z = -north, y = altitude.
Three nested boxes, sizes in data-raw/world.json: `root` (terrain with shadows and reflections) and `far` = 4 x root (horizon).
"""
import json, math, multiprocessing, os
from functools import lru_cache
import numpy as np, yaml
from pyproj import CRS, Transformer
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
import sources as src
from sources import RAW, merc

HOME = RAW.parent if RAW.name == 'data-raw' else src.Path(__file__).resolve().parent.parent
OUT = HOME / 'public/data'
CFG = yaml.safe_load((HOME / 'trek.yaml').read_text(encoding='utf-8')) if (HOME / 'trek.yaml').exists() else {}
for _k, _s in ((CFG.get('sources') or {}).get('add') or {}).items():
    src.add(_k, _s)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, 'float32') - a) / (b - a), 0, 1))


def say(*a):
    print(*a, flush=True)


@lru_cache(1)
def W():
    return json.loads((RAW / 'world.json').read_text())


@lru_cache(1)
def _tm():
    w = W()
    tm = CRS.from_proj4(f"+proj=tmerc +lat_0={w['lat']} +lon_0={w['lon']} +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs")
    return Transformer.from_crs(4326, tm, always_xy=True), Transformer.from_crs(tm, 4326, always_xy=True)


def to_xy(lon, lat):
    """lon, lat -> east, north in metres"""
    return _tm()[0].transform(lon, lat)


def to_ll(e, n):
    """east, north -> lon, lat. Grids go through a coarse lattice, which is far quicker and exact to a centimetre near the trek"""
    e, n = np.asarray(e, float), np.asarray(n, float)
    if e.ndim < 2 or e.size < 4000:
        return _tm()[1].transform(e, n)
    i, j = np.linspace(0, e.shape[0] - 1, 33), np.linspace(0, e.shape[1] - 1, 33)
    E, N = np.meshgrid(np.interp(j, np.arange(e.shape[1]), e[0]), np.interp(i, np.arange(e.shape[0]), n[:, 0]))
    at = np.meshgrid(np.arange(e.shape[0]) / (e.shape[0] - 1) * 32, np.arange(e.shape[1]) / (e.shape[1] - 1) * 32, indexing='ij')
    return tuple(map_coordinates(np.asarray(q), at, order=1) for q in _tm()[1].transform(E, N))


def grid(x0, n1, step, size):
    """east/north of size x size points, the first at x0, n1 (north-west), step metres apart"""
    a = np.arange(size) * step
    return np.meshgrid(x0 + a, n1 - a)


# ---------- heights ----------
@lru_cache(16)
def _tiles(name):
    return src.Tiles(name)


@lru_cache(1)
def _summits():
    p = RAW / 'summits.json'      # written by nature.summits
    return np.array(json.loads(p.read_text()) if p.exists() else []).reshape(-1, 4)


def parallel(f, jobs, chunk=1, most=14, start=None):
    """f of every job, in order, from worker processes. A worker killed for lack of memory ends the build with a message; a multiprocessing.Pool would wait for it forever"""
    from concurrent.futures import ProcessPoolExecutor
    from concurrent.futures.process import BrokenProcessPool
    n = max(1, min(most, int(os.environ.get('WORKERS') or (os.cpu_count() or 4) - 2)))
    try:
        with ProcessPoolExecutor(n, mp_context=multiprocessing.get_context(start)) as pool:
            yield from pool.map(f, jobs, chunksize=chunk)
    except BrokenProcessPool:
        raise SystemExit(f'A worker process was killed, most likely because memory ran out. Finished work is kept: close other programs, or use fewer workers than {n}, for example WORKERS={max(1, n // 3)} npm run data')


def base(e, n, spacing, summits=True):
    """measured ground height; where only the worldwide model exists, summits are lifted to their surveyed height"""
    lon, lat = to_ll(e, n)
    u, v = merc(lon, lat)
    layers = []
    for name in W()['height']:
        t = _tiles(name)
        layers.append(t.sample(u, v, t.zoom(W()['lat'], spacing)))
        if layers[-1][1].min() > .999:
            break
    h = src.over(layers)[0]
    S = _summits() if summits else ()
    lift = 0
    for x, y, up, r in S[(S[:, 0] > e.min() - S[:, 3]) & (S[:, 0] < e.max() + S[:, 3]) & (S[:, 1] > n.min() - S[:, 3]) & (S[:, 1] < n.max() + S[:, 3])] if len(S) else ():
        lift = np.maximum(lift, up * smooth(r, 0, np.hypot(e - x, n - y)))
    return h + lift


def coarse(e, n):
    """1 where only a 30 m elevation model exists, 0 where there is lidar or similar, with a soft change between"""
    lon, lat = to_ll(e, n)
    u, v = merc(lon, lat)
    t, N = _tiles('mapterhorn'), 2 ** 14
    own = [_tiles(k) for k in W()['height'] if k != 'mapterhorn']
    x, y = u * N - .5, v * N - .5
    x0, y0 = int(np.floor(x.min())), int(np.floor(y.min()))
    if x.max() - x.min() > 24:      # far tiles have nothing to add at this scale
        return np.ones(u.shape, 'float32')
    k = np.array([[t.get(14, i, j) is None and all(o.get(min(14, o.zmax), i >> max(0, 14 - o.zmax), j >> max(0, 14 - o.zmax)) is None for o in own) for i in range(x0, int(x.max()) + 2)] for j in range(y0, int(y.max()) + 2)], 'float32')
    return map_coordinates(k, [y - y0, x - x0], order=1, mode='nearest')


def lidar(e, n):
    """share of points with better heights than the 30 m model; one by one, because coarse() gives up on wide areas"""
    return 1 - float(np.mean([coarse(np.array([a]), np.array([b])) for a, b in zip(e, n)]))


def noise(e, n, wave, seed):
    """gradient noise, about -1..1"""
    x, y = e / wave, n / wave
    i, j = np.floor(x), np.floor(y)
    fx, fy = x - i, y - j
    q = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            h = np.sin((i + a) * 127.1 + (j + b) * 311.7 + seed * 74.7) * 43758.5453
            g = (h - np.floor(h)) * 6.2832
            out = out + (np.cos(g) * (fx - a) + np.sin(g) * (fy - b)) * (q(fx) if a else 1 - q(fx)) * (q(fy) if b else 1 - q(fy))
    return (out * 1.6).astype('float32')


ROUGH = {10: .5, 20: .55, 30: .55, 40: .2, 50: .15, 60: 1.1, 70: .35, 80: 0, 90: .2, 95: .4, 100: .7}      # how broken the ground is under each land cover


def surface(e, n, spacing):
    """measured height, plus invented roughness where the elevation model is too coarse to show any"""
    h = base(e, n, spacing)
    if spacing > 30:
        return h
    k = coarse(e, n)
    if k.max() < .01:
        return h
    d = 30.
    s = np.hypot(base(e + d, n, d) - base(e - d, n, d), base(e, n + d, d) - base(e, n - d, d)) / (2 * d)
    lon, lat = to_ll(e, n)
    r = sum(np.take(_rough(), src.landcover(lon + a / 8e4, lat + b / 1.1e5, 1e-5)) for a, b in ((0, 0), (9, 0), (-9, 0), (0, 9), (0, -9))) / 5
    rock = smooth(.35, 1., s)
    amp = k * r * (.010 + .075 * smooth(.2, 1.1, s))
    if _trail():      # the path itself stays walkable
        near = _trail()[0].query(np.c_[np.ravel(e), np.ravel(n)], distance_upper_bound=16)[0].reshape(np.shape(e))
        amp = amp * smooth(1.2, 15, np.minimum(near, 16))
    for i, wave in enumerate((97., 47., 23., 11.3, 5.7, 2.9)):
        w = float(smooth(1.6, 3.2, wave / spacing))
        if w > 0:
            q = noise(e, n, wave, i)
            h = h + amp * wave * .5 * w * (q * (1 - rock) + (.55 - 1.5 * np.abs(q)) * rock)      # soft swells on meadows, sharp edges on rock
    return h


@lru_cache(1)
def _rough():
    a = np.zeros(256, 'float32')
    for c, v in ROUGH.items():
        a[c] = v
    return a


@lru_cache(1)
def _trail():
    """points of the route every metre or so, on foot, road or rails: (tree of east/north, altitude, 1 on road and rails)"""
    p = OUT / 'journey.json'
    if not p.exists():
        return None
    q = [np.c_[l['x'], -np.array(l['z']), l['y'], np.full(len(l['x']), l['kind'] != 'walk')] for l in json.loads(p.read_text())['legs'] if l['kind'] not in ('gondola', 'boat')]
    if not q:
        return None
    q = np.concatenate([np.concatenate([a, (a[1:] + a[:-1]) / 2]) for a in q])
    return cKDTree(q[:, :2]), q[:, 2], q[:, 3]


# ---------- water ----------
@lru_cache(1)
def lakes():
    """[(polygon, level or None for running water)] and a spatial index"""
    import pickle
    from shapely import STRtree
    p = RAW / 'water.pkl'      # written by nature.py
    a = pickle.loads(p.read_bytes()) if p.exists() else []
    return a, STRtree([g for g, _ in a])


def water(x0, n1, step, size):
    """signed distance to the shore (+ in water, metres, up to 32) and the water level, for grid points; (None, None) far from water"""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from shapely.geometry import box
    k = 2 if step <= 2 else 1
    m = int(math.ceil(34 / step)) + 1
    s, N = step / k, (size + 2 * m) * k
    a0, b1 = x0 - m * step, n1 + m * step
    L, T = lakes()
    hit = [L[i] + (i,) for i in T.query(box(a0, b1 - N * s, a0 + N * s, b1), 'intersects')]
    if not hit:
        return None, None
    ids = rasterize([(g, j + 1) for j, (g, _, _) in enumerate(hit)], (N, N), transform=from_origin(a0 - s / 2, b1 + s / 2, s, s), dtype='int32')
    if not ids.any():
        return None, None
    out, ix = distance_transform_edt(ids == 0, return_indices=True)
    d = (np.where(ids > 0, distance_transform_edt(ids > 0) - .5, .5 - out) * s)[m * k:(m + size) * k:k, m * k:(m + size) * k:k]
    lv = np.array([np.nan] + [np.nan if l is None else l for _, l, _ in hit])[ids[tuple(ix)]][m * k:(m + size) * k:k, m * k:(m + size) * k:k]
    return np.clip(d, -31.7, 31.7).astype('float32'), lv.astype('float32')


def ground(x0, n1, step, size):
    """finished height grid of a map tile (and its shore distance): surface, flat lakes, a bench for the path"""
    e, n = grid(x0, n1, step, size)
    h = surface(e, n, step)
    k = coarse(e, n) if step < 30 else 0
    if _trail() and step <= 4:      # roads and rails get a level bed everywhere, a footpath only where the model is too coarse to have one
        d, i = _trail()[0].query(np.c_[e.ravel(), n.ravel()], distance_upper_bound=6)
        ok = np.isfinite(d)
        if ok.any():
            f, z, road = h.ravel(), _trail()[1], _trail()[2][i[ok]]
            w = np.maximum((1 - smooth(1.0, 4.5, d[ok])) * (np.broadcast_to(k, h.shape).ravel()[ok] > .01), (1 - smooth(1.9, 5.5, d[ok])) * road)
            f[ok] = f[ok] * (1 - w) + (z[i[ok]] - .03) * w
            h = f.reshape(h.shape)
    sd, lv = water(x0, n1, step, size) if step <= 128 else (None, None)
    if sd is None:
        return h, None
    still = np.isfinite(lv)
    soft = np.where(still, lv, gaussian_filter(h, max(.6, 7 / step)))      # rivers keep their fall
    rise = np.where(still, lv + .06 + np.maximum(0, -sd) * .04 * k, -1e4)
    h = np.where(still & (sd > -31), h + (lv - h) * k * smooth(30, 3, -sd), h)      # a coarse model and a mapped lake never agree: slope down to the shore instead of ending in a wall
    h = np.where(sd > 0, soft, np.where(sd > -31, np.maximum(h, rise), h))
    return h.astype('float32'), sd
