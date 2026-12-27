"""Where heights, photos, tree heights and land cover come from.

Heights and photos are read as web-mercator tiles, whatever the country, and cached under data-raw/cache.
Add a country by adding one entry to PRESETS. `uv run tools/build.py sources` shows what answers for this trek.
"""
import math, os, tempfile, time
from functools import lru_cache
from pathlib import Path
import numpy as np, requests
from PIL import Image
from scipy.ndimage import distance_transform_edt, map_coordinates, median_filter, uniform_filter1d

RAW = Path(os.environ.get('RAW', Path(__file__).resolve().parent.parent / 'data-raw'))
UA = {'User-Agent': 'trek-simulator-build/1.0'}
EARTH = 2 * math.pi * 6378137
_wms = '?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}&LAYERS='
_agea = 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_YEAR/ImageServer/WMTS/tile/1.0.0/AgEA_Ortofoto_AgEA_YEAR/default/GoogleMapsCompatible/{z}/{y}/{x}'
_wmts = 'service=WMTS&request=GetTile&version=1.0.0&tilematrix={z}&tilerow={y}&tilecol={x}&'

# kind, url ({z} {x} {y}, or {bbox} in EPSG:3857), tile size, deepest zoom with real detail, bbox W S E N, credit. All open for offline use, see references/data-sources.md
PRESETS = {
    'mapterhorn': ('height', 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', 512, 17, (-180, -85, 180, 85), 'Elevation: Mapterhorn'),
    'mosaic': ('photo', 'https://tiles.mapterhorn.com/imagery/{z}/{x}/{y}.webp', 512, 13, (-180, -85, 180, 85), '© Mapterhorn, contains modified Copernicus Sentinel data'),
    'season': ('photo', None, 256, 14, (-180, -85, 180, 85), 'Contains modified Copernicus Sentinel data'),      # made by sentinel.py
    'eox-2016': ('photo', 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg', 256, 14, (-180, -85, 180, 85), 'Sentinel-2 cloudless 2016 by EOX, contains modified Copernicus Sentinel data, CC BY 4.0'),
    'swissimage': ('photo', 'https://tiles.mapterhorn.com/imagery/{z}/{x}/{y}.webp', 512, 17, (5.9, 45.8, 10.6, 47.9), '© Mapterhorn, © swisstopo'),
    'ign-france': ('photo', 'https://data.geopf.fr/wmts?' + _wmts + 'layer=ORTHOIMAGERY.ORTHOPHOTOS&style=normal&format=image/jpeg&tilematrixset=PM', 256, 19, (-5.3, 41.3, 9.7, 51.2), '© IGN France, BD ORTHO'),
    'basemap-at': ('photo', 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg', 256, 19, (9.5, 46.3, 17.2, 49.1), 'basemap.at, CC BY 4.0'),
    'italy-2024': ('photo', _agea.replace('YEAR', '2024'), 256, 18, (6.55, 35.4, 18.6, 47.1), '© AGEA 2024, CC BY 4.0'),      # one layer per flight year: each covers only some regions
    'italy-2023': ('photo', _agea.replace('YEAR', '2023'), 256, 18, (6.55, 35.4, 18.6, 47.1), '© AGEA 2023, CC BY 4.0'),
    'italy-2022': ('photo', _agea.replace('YEAR', '2022'), 256, 18, (6.55, 35.4, 18.6, 47.1), '© AGEA 2022, CC BY 4.0'),
    'bavaria': ('photo', 'https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}', 256, 19, (8.9, 47.2, 13.9, 50.6), 'Bayerische Vermessungsverwaltung, www.geodaten.bayern.de, CC BY 4.0'),
    'baden-wuerttemberg': ('photo', 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C' + _wms + 'IMAGES_DOP_20_RGB', 256, 19, (7.5, 47.5, 10.5, 49.8), '© LGL-BW, dl-de/by-2-0, www.lgl-bw.de'),
    'lower-saxony': ('photo', 'https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms' + _wms + 'ni_dop20', 256, 19, (6.3, 51.3, 11.6, 54.2), '© GeoBasis-DE/LGLN, CC BY 4.0'),
    'slovenia': ('photo', 'https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms' + _wms + 'SI.GURS.ZPDZ:DOF025', 256, 19, (13.4, 45.4, 16.6, 46.9), 'Geodetska uprava Republike Slovenije, CC BY 4.0'),
    'slovakia': ('photo', 'https://ofmozaika.tiles.freemap.sk/{z}/{x}/{y}.jpg', 256, 19, (16.8, 47.7, 22.6, 49.6), '© GKÚ, NLC, CC BY 4.0'),
    'czechia': ('photo', 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}', 256, 19, (12.1, 48.6, 18.9, 51.1), '© ČÚZK'),
    'naip': ('photo', 'https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP_plus/ImageServer/exportImage?f=image&format=jpg&bboxSR=3857&imageSR=3857&size=512,512&bbox={bbox}', 512, 17, (-125, 24.5, -66.9, 49.4), 'USGS, USDA, The National Map: Orthoimagery'),
    'usgs': ('photo', 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', 256, 16, (-179, 18, -66, 72), 'USGS The National Map'),
    'pnoa-spain': ('photo', 'https://www.ign.es/wmts/pnoa-ma?' + _wmts + 'layer=OI.OrthoimageCoverage&style=default&format=image/jpeg&tilematrixset=GoogleMapsCompatible', 256, 19, (-18.3, 27.5, 4.5, 43.9), 'PNOA by scne.es, CC BY 4.0'),
    'gsi-japan': ('photo', 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', 256, 18, (122, 20, 154, 46), 'Geospatial Information Authority of Japan'),
}
ENCODING = dict(terrarium=(256, 1, 1 / 256, -32768), mapbox=(6553.6, 25.6, .1, -10000))      # how heights are packed into red, green, blue
OWN = {}      # sources from the trek file: name -> settings
FALLBACK = {'height': 'mapterhorn', 'photo': 'mosaic'}
CANOPY = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{q}.tif'      # tree height in metres, about 1 m pixels
COVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{q}_Map.tif'      # 10 m land cover

_s = requests.Session()
_s.headers.update(UA)


def add(name, s):
    """a source from the trek file: a tile or WMS address, or GeoTIFF files (paths, patterns or addresses)"""
    if s.get('kind') not in ('height', 'photo') or not (s.get('url') or s.get('files')):
        raise SystemExit(f'sources.add.{name}: needs kind (height or photo) and url or files')
    url = os.path.expandvars(s['url']) if s.get('url') else None      # an API key stays in the environment: ...?key=$MY_KEY
    if url and '$' in url:
        raise SystemExit(f'sources.add.{name}: the environment variable in the address is not set')
    OWN[name] = s
    PRESETS[name] = (s['kind'], url, int(s.get('size', 256)), int(s.get('zmax', 0 if s.get('files') else 18)), tuple(s.get('bbox', (-180, -85, 180, 85))), s.get('credit', name))


def _save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)      # several processes may fetch the same file


def fetch(url, path, tries=6):
    """Download once. An empty file remembers that the server has nothing there."""
    path = Path(path)
    for k in range(tries):
        if path.exists():
            return path if path.stat().st_size else None
        try:
            r = _s.get(url, timeout=60)
            if r.status_code in (204, 403, 404):
                _save(path, b'')
                return None
            if r.status_code == 400:
                return None
            r.raise_for_status()
            _save(path, r.content)
            return path
        except requests.RequestException as e:
            if k == tries - 1:
                raise RuntimeError(f'{path.parent.parent.name}: no answer from {url.split("/")[2]} ({type(e).__name__})') from None      # the address may hold a key
            time.sleep(2 ** k)


def merc(lon, lat):
    """lon/lat -> 0..1 web-mercator, x to the east, y to the south"""
    return np.asarray(lon) / 360 + .5, .5 - np.arcsinh(np.tan(np.radians(lat))) / (2 * math.pi)


def unstripe(a):
    """Around 50 degrees the worldwide height model repeats a column every few pixels, which shows as vertical stripes on every slope. Find the rhythm and move the columns back."""
    n = a.shape[1]
    d = np.abs(np.diff(a, axis=1)).mean(0)
    r = d / np.maximum(median_filter(d, 41), .02)
    f = np.abs(np.fft.rfft((r - 1) * np.hanning(n - 1), 8192))
    i = 410 + np.argmax(f[410:])      # periods under 20 pixels
    if f[i] < 1.2 * f[136:410].max():      # in nature the slow changes are always the stronger ones
        return a
    r = np.clip(r, .05, 1.3)
    x = np.r_[0, np.cumsum(r / uniform_filter1d(r, round(8192 / i * 4)))] - np.arange(n)
    x = (x - uniform_filter1d(x, round(8192 / i * 2))) * np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / 8, 0, 1)      # edges stay, so tiles still meet
    c = np.interp(np.arange(n), np.maximum.accumulate(np.arange(n) + x), np.arange(n))
    j = np.minimum(c.astype(int), n - 2)
    w = (c - j).astype('float32')
    return a[:, j] * (1 - w) + a[:, j + 1] * w


class Tiles:
    """One tile service, sampled at any points."""

    def __init__(self, name):
        self.name = name
        self.kind, self.url, self.size, self.zmax, self.bbox, self.credit = PRESETS[name]
        self.get = lru_cache(64)(self._get)
        self.pack = ENCODING[OWN.get(name, {}).get('encoding', 'terrarium')]
        self.files = self._index(OWN[name]['files']) if 'files' in OWN.get(name, {}) else None

    def _index(self, files):
        """outline of every GeoTIFF in EPSG:3857, and the zoom that fits its pixels"""
        import glob, rasterio
        from rasterio.warp import calculate_default_transform
        out = []
        for f in np.atleast_1d(files):
            for p in [str(f)] if str(f).startswith('http') else sorted(glob.glob(str(RAW.parent / str(f)), recursive=True)):
                with rasterio.open(p) as d:
                    if not d.crs:
                        raise SystemExit(f'{p} does not say which coordinate system it uses')
                    t, w, h = calculate_default_transform(d.crs, 3857, d.width, d.height, *d.bounds)
                    out.append((p, t.c, t.f + h * t.e, t.c + w * t.a, t.f, t.a))
        if not out:
            raise SystemExit(f'sources.add.{self.name}: no files match {files}')
        self.zmax = self.zmax or math.ceil(math.log2(EARTH / self.size / min(o[5] for o in out)) - .3)
        return out

    def _cut(self, z, x, y):
        """a tile cut from the GeoTIFFs; nan or black where they have nothing"""
        import rasterio
        from rasterio.enums import Resampling
        from rasterio.transform import from_origin
        from rasterio.vrt import WarpedVRT
        S, w = self.size, EARTH / 2 ** z
        x0, y1 = x * w - EARTH / 2, EARTH / 2 - y * w
        a = None
        for p, l, b, r, t, _ in self.files:
            if l > x0 + w or r < x0 or b > y1 or t < y1 - w:
                continue
            with rasterio.open(p) as d, WarpedVRT(d, crs='EPSG:3857', transform=from_origin(x0, y1, w / S, w / S), width=S, height=S, resampling=Resampling.bilinear, add_alpha=d.nodata is None and d.count in (1, 3)) as v:
                q = v.read([1] if self.kind == 'height' else [1, 2, 3], masked=True)
            q = np.ma.filled(q.astype('float32'), np.nan)
            q = np.where(np.isfinite(q) & (np.abs(q) < 9500), q, np.nan)
            a = q if a is None else np.where(np.isfinite(a), a, q)
        if a is None or not np.isfinite(a).any():
            return None
        return a[0] if self.kind == 'height' else np.moveaxis(np.nan_to_num(a), 0, -1).astype('uint8')

    def _get(self, z, x, y):
        n = 2 ** z
        if not 0 <= y < n or z > self.zmax:
            return None
        x %= n
        if self.files:
            return self._cut(z, x, y)
        ext = 'webp' if self.kind == 'height' else 'jpg'
        p = RAW / 'cache' / self.name / str(z) / f'{x}_{y}.{ext}'
        if z > 12 and self.kind == 'height' and not p.exists() and self.get(z - 1, x // 2, y // 2) is None:
            return None      # nothing finer below a hole
        w = EARTH / n
        f = fetch(self.url.format(z=z, x=x, y=y, bbox=f'{x * w - EARTH / 2:.3f},{EARTH / 2 - (y + 1) * w:.3f},{(x + 1) * w - EARTH / 2:.3f},{EARTH / 2 - y * w:.3f}'), p) if self.url else p
        if not f or not f.exists():
            return None
        try:
            im = Image.open(f)
            if self.kind == 'height':
                a = np.asarray(im.convert('RGB')).astype('float32')
                a = a @ np.array(self.pack[:3], 'float32') + self.pack[3]
                return unstripe(a) if self.name == 'mapterhorn' and 10 < z < 13 else a
            alpha = np.asarray(im.convert('RGBA'))
        except OSError:      # an error page instead of a picture
            return None
        rgb = alpha[..., :3].copy()
        ok = (alpha[..., 3] > 0) & (rgb.min(2) < 252) & (rgb.max(2) > 2)
        rgb[~ok] = 0
        return rgb if ok.mean() > .02 else None

    def zoom(self, lat, spacing):
        return int(np.clip(math.ceil(math.log2(EARTH * math.cos(math.radians(lat)) / (self.size * spacing * 1.3))), 0, self.zmax))

    def sample(self, u, v, z, order=1):
        """(values, certainty 0..1) at mercator points u, v read at zoom z, falling back to coarser zooms with a soft edge"""
        S, N = self.size, 2 ** z
        px, py = u * N * S - .5, v * N * S - .5
        pad = 44
        c0, c1, r0, r1 = (int(f) for f in (np.floor(px.min()) - pad, np.ceil(px.max()) + pad, np.floor(py.min()) - pad, np.ceil(py.max()) + pad))
        ch = () if self.kind == 'height' else (3,)
        a = np.zeros((r1 - r0, c1 - c0) + ch, 'float32')
        ok = np.zeros(a.shape[:2], bool)
        for ty in range(r0 // S, (r1 - 1) // S + 1):
            for tx in range(c0 // S, (c1 - 1) // S + 1):
                t = self.get(z, tx, ty)
                if t is None:
                    continue
                y0, x0 = max(ty * S, r0), max(tx * S, c0)
                y1, x1 = min(ty * S + S, r1), min(tx * S + S, c1)
                w = t[y0 - ty * S:y1 - ty * S, x0 - tx * S:x1 - tx * S]
                a[y0 - r0:y1 - r0, x0 - c0:x1 - c0] = np.nan_to_num(w)
                ok[y0 - r0:y1 - r0, x0 - c0:x1 - c0] = np.isfinite(w) if self.kind == 'height' else w.any(2)
        at = [py - r0, px - c0]
        full = ok.all()
        low = None if full or z == 0 or self.kind == 'photo' and z < 9 else self.sample(u, v, z - 1, 3)
        if not ok.any():
            return low if low else (np.zeros(u.shape + ch, 'float32'), np.zeros(u.shape, 'float32'))
        if not full:      # fill holes with their neighbours, then fade to the coarser picture before the hole starts
            a = a[tuple(distance_transform_edt(~ok, return_distances=False, return_indices=True))]
        f = lambda q: map_coordinates(q, at, order=order, mode='nearest')
        out = f(a) if not ch else np.stack([f(a[..., i]) for i in range(3)], -1)
        if full:
            return out, np.ones(u.shape, 'float32')
        w = np.clip(map_coordinates(distance_transform_edt(ok).astype('float32'), at, order=1, mode='nearest') / 40, 0, 1)
        return over([(out, w), low]) if low else (out, w)


def over(layers):
    """stack (values, certainty) layers, the first on top"""
    val, sure = np.zeros_like(layers[0][0]), np.zeros_like(layers[0][1])
    for a, w in layers:
        k = w * (1 - sure)
        val += a * (k[..., None] if a.ndim > w.ndim else k)
        sure = sure + k
    s = np.maximum(sure, 1e-6)
    return val / (s[..., None] if val.ndim > s.ndim else s), sure


def inside(name, lon, lat):
    w, s, e, n = PRESETS[name][4]
    return w <= lon <= e and s <= lat <= n


def answers(name, pts):
    """share of trek points for which a service has a real picture at its deepest zoom"""
    t = Tiles(name)
    z = t.zmax if t.kind == 'photo' or t.files else min(t.zmax, 14)
    hit = 0
    for lon, lat in pts:
        u, v = merc(lon, lat)
        a = t.get(z, int(u * 2 ** z), int(v * 2 ** z))
        hit += a is not None and (a.std() > 2 if t.kind == 'photo' else True)
    return hit / len(pts)


def choose(kind, pts, want=None):
    """services for this trek, best first, always ending with the worldwide one"""
    names = list(want or [k for k in [*OWN, *PRESETS] if PRESETS[k][0] == kind and k not in (FALLBACK[kind], 'eox-2016', 'season') and any(inside(k, *q) for q in pts) and answers(k, pts) > .1])
    names = list(dict.fromkeys(names))      # own sources first, then the finest
    names.sort(key=lambda k: (k not in OWN, -PRESETS[k][3] - math.log2(PRESETS[k][2])) if not want else 0)
    if kind == 'photo' and not want and sum(answers(k, pts) for k in names) < .9:      # no local photos: make a satellite picture in the season of the trek
        names.append('season')
    return names + [FALLBACK[kind]] * (FALLBACK[kind] not in names)


# ---------- whole rasters: tree height and land cover ----------
def _quadkey(u, v, z):
    x, y = int(u * 2 ** z), int(v * 2 ** z)
    return ''.join(str((x >> i & 1) | (y >> i & 1) << 1) for i in range(z - 1, -1, -1))


@lru_cache(64)
def _open(path, pid):
    """pid: a file opened before the workers fork would share its read position with them, and they would read garbage"""
    import rasterio
    d = rasterio.open(path)
    return d, d.overviews(1)


def _raster(path, row, col, step):
    """nearest or box-averaged read of rows/cols (float pixel positions), step = output spacing in pixels"""
    d, ovr = _open(str(path), os.getpid())
    k = max([1] + [o for o in ovr if o <= step])
    r0, r1, c0, c1 = int(row.min()) - 2 * k, int(row.max()) + 3 * k, int(col.min()) - 2 * k, int(col.max()) + 3 * k
    h, w = max(1, (r1 - r0) // k), max(1, (c1 - c0) // k)
    return _window(d, r0, c0, h, w, k), (row - r0) / k - .5, (col - c0) / k - .5


def _window(d, r0, c0, h, w, k):
    """h x w pixels from the k-times reduced picture; 0 outside the file and where it has no data"""
    from rasterio.windows import Window
    R0, C0, R1, C1 = max(0, r0), max(0, c0), min(d.height, r0 + h * k), min(d.width, c0 + w * k)
    a = np.zeros((h, w), d.dtypes[0])
    if R1 - R0 < k or C1 - C0 < k:
        return a
    hh, ww = (R1 - R0) // k, (C1 - C0) // k
    b = d.read(1, window=Window(C0, R0, ww * k, hh * k), out_shape=(hh, ww), masked=True).filled(0)
    i, j = (R0 - r0) // k, (C0 - c0) // k
    hh, ww = min(hh, h - i), min(ww, w - j)
    a[i:i + hh, j:j + ww] = b[:hh, :ww]
    return a


def canopy(u, v, spacing_merc):
    """tree height in metres at mercator points; spacing_merc = output spacing as a share of the world"""
    out = np.zeros(u.shape, 'float32')
    n = 1024
    keys = {(int(a), int(b)) for a in (u.min() * n, u.max() * n) for b in (v.min() * n, v.max() * n)}
    keys |= {(a, b) for a in range(int(u.min() * n), int(u.max() * n) + 1) for b in range(int(v.min() * n), int(v.max() * n) + 1)}
    for x, y in keys:
        q = _quadkey((x + .5) / n, (y + .5) / n, 10)
        p = fetch(CANOPY.format(q=q), RAW / 'cache/canopy' / f'{q}.tif')
        m = (u * n >= x) & (u * n < x + 1) & (v * n >= y) & (v * n < y + 1)
        if not p or not m.any():
            continue
        N = _open(str(p), os.getpid())[0].height
        a, r, c = _raster(p, (v[m] * n - y) * N, (u[m] * n - x) * N, spacing_merc * n * N)
        out[m] = map_coordinates(np.where(a > 80, 0, a).astype('float32'), [r, c], order=1, mode='nearest')
    return out


def landcover(lon, lat, spacing_deg):
    """ESA WorldCover classes, 0 where unknown (open sea)"""
    out = np.zeros(lon.shape, 'uint8')
    for a in range(math.floor(lon.min() / 3) * 3, math.floor(lon.max() / 3) * 3 + 1, 3):
        for b in range(math.floor(lat.min() / 3) * 3, math.floor(lat.max() / 3) * 3 + 1, 3):
            m = (lon >= a) & (lon < a + 3) & (lat >= b) & (lat < b + 3)
            if not m.any():
                continue
            q = f"{'N' if b >= 0 else 'S'}{abs(b):02d}{'E' if a >= 0 else 'W'}{abs(a):03d}"
            p = fetch(COVER.format(q=q), RAW / 'cache/cover' / f'{q}.tif')
            if not p:
                continue
            d, r, c = _raster(p, (b + 3 - lat[m]) * 12000, (lon[m] - a) * 12000, spacing_deg * 12000)
            out[m] = map_coordinates(d, [np.round(r), np.round(c)], order=0, mode='nearest')
    return out
