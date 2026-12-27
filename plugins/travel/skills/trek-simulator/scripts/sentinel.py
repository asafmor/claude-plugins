"""A cloud-free satellite picture of the trek in its own season, made from raw Sentinel-2 scenes.

Scenes come from the open archive on AWS (Earth Search catalogue, no key). For every place the clearest scenes of the last years around
the date of the trek are stacked and the middle value taken, so clouds, their shadows and passing snow drop out. The result is stored as
ordinary map tiles in data-raw/cache/season, in true ground reflectance, and read like any other photo service.
"""
import json, math, os
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
import numpy as np, requests
from PIL import Image
from scipy.ndimage import binary_dilation
import sources as src, world
from sources import RAW, UA
from world import CFG, W, say, to_ll

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_HTTP_MAX_RETRY='6', GDAL_HTTP_RETRY_DELAY='2', GDAL_CACHEMAX='128', GDAL_HTTP_USERAGENT=UA['User-Agent'])
STAC = 'https://earth-search.aws.element84.com/v1/search'
DIR = RAW / 'cache/season'
CLEAR = [2, 4, 5, 6, 7, 11]      # scene classes that show the ground: shade, plants, soil, water, unsure, snow
WANT, MOST, B = 4, 7, 2048
HALF = src.EARTH / 2


def when():
    s = CFG.get('season') or next(str(l['start']) for l in CFG['legs'] if l.get('start'))
    d = datetime.fromisoformat(str(s)[:10]).date()
    return d


def catalogue(box, cloud, days):
    """clear scenes around the time of year of the trek, best first"""
    out, d = {}, when()
    for y in range(6):
        c = date(date.today().year - y, d.month, min(d.day, 28))
        a, b = c - timedelta(days=days), min(c + timedelta(days=days), date.today())
        if a >= b:
            continue
        q = dict(collections=['sentinel-2-l2a'], bbox=box, datetime=f'{a}T00:00:00Z/{b}T23:59:59Z', limit=100, query={'eo:cloud_cover': {'lt': cloud}}, sortby=[dict(field='properties.eo:cloud_cover', direction='asc')],
                 fields=dict(include=['id', 'geometry', 'properties.eo:cloud_cover', 'properties.earthsearch:boa_offset_applied', 'properties.s2:processing_baseline', 'assets.visual.href', 'assets.scl.href', 'assets.swir16.href'], exclude=['links']))
        r = requests.post(STAC, json=q, headers=UA, timeout=90)
        r.raise_for_status()
        for f in r.json()['features']:
            p = f['properties']
            if {'visual', 'scl', 'swir16'} <= set(f['assets']):
                off = 0 if p.get('earthsearch:boa_offset_applied', True) or p.get('s2:processing_baseline', '05') < '04' else 1000
                out[f['id']] = (p['eo:cloud_cover'], *(f['assets'][k]['href'] for k in ('visual', 'scl', 'swir16')), off)
    return [v for _, v in sorted(out.items(), key=lambda q: q[1][0])]


def warped(url, x0, y1, px, n, how, bands):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT
    with rasterio.open(url) as d, WarpedVRT(d, crs='EPSG:3857', transform=from_origin(x0, y1, px, px), width=n, height=n, resampling=Resampling[how], nodata=0, src_nodata=0) as v:
        return v.read(bands)


def clear(url, box, n=256):
    try:
        return np.isin(warped(url, box[0], box[1], box[2] / n, n, 'nearest', 1), CLEAR)
    except Exception:      # a scene that cannot be read is simply not used
        return np.zeros((n, n), bool)


def reflect(v, swir):
    """true-colour bytes (reflectance x 717) -> sRGB bytes of the reflectance. The bytes stop at 0.356: what is white in all bands is snow if it is dark in short-wave infrared (bytes = reflectance x 510), else pale sand or gravel"""
    r = v.astype('float32') / 255 * .3558
    ir = swir[..., None].astype('float32') / 510
    top = np.clip((v.min(-1, keepdims=True).astype('float32') - 215) / 40, 0, 1)
    snow = np.clip((.24 - ir) / .08, 0, 1)
    w = top * snow
    r *= 1 - top * (1 - snow) * (1 - np.clip(.8 * ir / .3558, .5, 1))
    return (np.clip(r * (1 + 1.35 * w * w), 0, 1) ** (1 / 2.2) * 255).round().astype('uint8')


def block(j):
    """one 2048 x 2048 picture -> 64 map tiles"""
    z, X, Y, scenes = j
    size = src.EARTH / 2 ** (z - 3)
    x0, y1, px = -HALF + X * size, HALF - Y * size, size / B
    A = np.full((len(scenes) + 1, B, B, 3), 255, 'uint8')
    S = np.full((len(scenes) + 1, B, B), 255, 'uint8')
    ok, low, lows = np.zeros((len(scenes), B, B), bool), np.full((B, B, 3), 255, 'uint8'), np.full((B, B), 255, 'uint8')
    for i, (_, tci, scl, swir, off) in enumerate(scenes):
        try:
            a = np.moveaxis(warped(tci, x0, y1, px, B, 'cubic', [1, 2, 3]), 0, -1)
            c = np.isin(warped(scl, x0, y1, px * 4, B // 4, 'nearest', 1), CLEAR)
            ir = np.kron(np.clip((warped(swir, x0, y1, px * 2, B // 2, 'average', 1).astype('float32') - off) * .051, 0, 254).astype('uint8'), np.ones((2, 2), 'uint8'))
        except Exception as e:
            print('   scene skipped:', str(e)[:90], flush=True)
            continue
        c = np.kron(~binary_dilation(~c, iterations=2), np.ones((4, 4), bool))
        full = a.max(-1) > 0
        ok[i] = c & full
        A[i][ok[i]], S[i][ok[i]] = a[ok[i]], ir[ok[i]]
        lows[full] = np.minimum(lows[full], ir[full])
        low[full] = np.minimum(low[full], a[full])      # where every scene is cloudy, the darkest one hides least
    A.sort(axis=0), S.sort(axis=0)
    n = ok.sum(0)
    mid = (np.maximum(n - 1, 0) // 2)[None]
    out, ir = np.take_along_axis(A, mid[..., None], 0)[0], np.take_along_axis(S, mid, 0)[0]
    out = reflect(np.where(n[..., None] > 0, out, low), np.where(n > 0, ir, lows))
    for r in range(8):
        for c in range(8):
            save(z, X * 8 + c, Y * 8 + r, out[r * 256:r * 256 + 256, c * 256:c * 256 + 256])
    return float((n > 0).mean())


def save(z, x, y, a):
    p = DIR / str(z)
    p.mkdir(parents=True, exist_ok=True)
    Image.fromarray(a).save(p / f'{x}_{y}.jpg', quality=95, subsampling=0)


def cover(half, z):
    """blocks of 8 x 8 tiles that cover the box, as numbers at zoom z - 3, and their outline in EPSG:3857"""
    q = np.linspace(-half, half, 9)
    e, n = np.meshgrid(q, q)
    u, v = src.merc(*to_ll(e.ravel(), n.ravel()))
    k = 2 ** (z - 3)
    return [(x, y) for y in range(int(v.min() * k), int(v.max() * k) + 1) for x in range(int(u.min() * k), int(u.max() * k) + 1)]


def area(half, z):
    bl = [b for b in cover(half, z) if not (DIR / str(z) / f'{b[0] * 8 + 7}_{b[1] * 8 + 7}.jpg').exists()]
    if not bl:
        return
    size = src.EARTH / 2 ** (z - 3)
    x0, x1, y0, y1 = min(b[0] for b in bl), max(b[0] for b in bl) + 1, min(b[1] for b in bl), max(b[1] for b in bl) + 1
    side = max(x1 - x0, y1 - y0)
    box = (-HALF + x0 * size, HALF - y0 * size, side * size)
    lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** (z - 3)))))
    ll = [x0 / 2 ** (z - 3) * 360 - 180, lat(y1), x1 / 2 ** (z - 3) * 360 - 180, lat(y0)]
    N, best = side * 32, None
    for cloud, days in ((25, 35), (45, 50), (80, 75)):      # widen the search until the ground shows often enough
        S = catalogue(ll, cloud, days)[:160]
        with ThreadPoolExecutor(24) as t:
            M = np.array(list(t.map(lambda s: clear(s[2], box, N), S)))
        seen = M.sum(0) if len(S) else np.zeros((N, N))
        say(f'sentinel-2: {len(S)} scenes within {days} days of {when():%d %b}, cloud below {cloud}%: {np.mean(seen >= 3):.0%} of the area seen at least 3 times')
        best = S, M
        if np.mean(seen >= 3) > .97:
            break
    S, M = best
    jobs = []
    for X, Y in bl:
        m = M[:, (Y - y0) * 32:(Y - y0) * 32 + 32, (X - x0) * 32:(X - x0) * 32 + 32].astype(int)
        n, pick = np.zeros((32, 32), int), []
        while len(pick) < MOST:
            gain = [-1 if i in pick else int((np.minimum(WANT, n + a) - np.minimum(WANT, n)).sum()) - S[i][0] * .2 for i, a in enumerate(m)]
            i = int(np.argmax(gain)) if gain else -1
            if i < 0 or gain[i] < 6:
                break
            pick.append(i)
            n += m[i]
        jobs.append((z, X, Y, [S[i] for i in pick]))
    for i, c in enumerate(world.parallel(block, jobs, most=8, start='spawn')):
        if c < .9:
            say(f'   part {i + 1}/{len(jobs)}: only {c:.0%} free of cloud')
    say(f'sentinel-2: {len(jobs)} blocks at zoom {z}')


def shrink_tiles(z):
    """tiles of zoom z from their four children"""
    k = 2 ** z
    for x, y in {(int(f.stem.split('_')[0]) // 2, int(f.stem.split('_')[1]) // 2) for f in (DIR / str(z + 1)).glob('*.jpg')}:
        a = np.zeros((512, 512, 3), 'uint8')
        for i in (0, 1):
            for j in (0, 1):
                f = DIR / str(z + 1) / f'{x * 2 + i}_{y * 2 + j}.jpg'
                if f.exists():
                    a[j * 256:j * 256 + 256, i * 256:i * 256 + 256] = np.asarray(Image.open(f))
        if a.any() and not (DIR / str(z) / f'{x}_{y}.jpg').exists():
            save(z, x, y, a.reshape(256, 2, 256, 2, 3).mean((1, 3)).round().astype('uint8'))


def build():
    if 'season' not in W()['photo']:
        return
    mark = RAW / 'sentinel.json'
    key = json.dumps([W()['lat'], W()['lon'], W()['scale'], when().month])
    if mark.exists() and mark.read_text() != key:      # another place or another season
        import shutil
        shutil.rmtree(DIR, ignore_errors=True)
    mark.parent.mkdir(parents=True, exist_ok=True)
    mark.write_text(key)
    area(W()['root'] * 1.02, 14)
    for z in range(13, 8, -1):
        shrink_tiles(z)
