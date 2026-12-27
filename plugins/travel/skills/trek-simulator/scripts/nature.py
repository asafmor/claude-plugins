"""Lakes, trees, buildings, streams and map names -> public/data"""
import json, math, pickle, re, struct, zlib
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d, maximum_filter
from scipy.spatial import cKDTree
import osm, route, sources as src, tiles, world
from world import CFG, OUT, RAW, W, base, grid, merc, say, surface, to_ll, to_xy

LOOK = CFG.get('look', {})
LANG = CFG.get('language', 'en')


def name(t):
    return t.get(f'name:{LANG}') or t.get('int_name') or t.get('name') or ''


def line():
    return osm.line(route.line_ll(step=50))


def root_box(k=1.):
    r = W()['root'] * k
    lo, la = to_ll(np.array([-r, r, -r, r]), np.array([-r, -r, r, r]))
    return f'({min(la):.4f},{min(lo):.4f},{max(la):.4f},{max(lo):.4f})'


def shapes(els):
    """OSM ways and multipolygons -> (polygon in east/north metres, tags)"""
    from shapely.geometry import LineString, Polygon
    from shapely.ops import polygonize, unary_union
    ring = lambda g: np.c_[to_xy([p['lon'] for p in g], [p['lat'] for p in g])]
    for e in els:
        try:
            if e['type'] == 'way':
                g = Polygon(ring(e['geometry'])) if len(e.get('geometry', [])) > 3 else None
            else:
                part = lambda inner: unary_union(list(polygonize(unary_union([LineString(ring(m['geometry'])) for m in e['members'] if (m.get('role') == 'inner') == inner and len(m.get('geometry', [])) > 1]))))
                g = part(False).difference(part(True))
            if g is not None and g.area > 0:
                yield g.buffer(0), e.get('tags', {})
        except (ValueError, KeyError) as x:
            say('   skipped OSM', e['type'], e['id'], str(x)[:80])


def _summit(e):
    x, n = (np.array([float(v)]) for v in to_xy(e['lon'], e['lat']))
    el = number(e['tags'], 'ele')
    if not el or world.coarse(x, n)[0] < .5:
        return None
    up = el - float(base(x, n, 10, False)[0])
    return [round(float(x[0]), 1), round(float(n[0]), 1), round(up, 1), round(max(110, up * .6))] if 12 < up < 750 else None      # more than that is a wrong number or a wrong place


def summits():
    """The worldwide height model cuts off sharp summits, towers of rock by hundreds of metres. Mapped heights say how much is missing."""
    out = []
    if (CFG.get('sources') or {}).get('summits', True):
        els = osm.query('summits', f"node[natural~'^(peak|volcano)$'][ele]{root_box()};out;")
        out = [q for q in world.parallel(_summit, els, 4) if q]
    (RAW / 'summits.json').write_text(json.dumps(out))
    world._summits.cache_clear()
    if out:
        say(len(out), 'summits lifted to their mapped height, by', round(float(np.median([q[2] for q in out]))), 'm in the middle and', round(max(q[2] for q in out)), 'm at most')


def sprinkle(g, n=400):
    """points inside a polygon"""
    from shapely import contains_xy
    x0, y0, x1, y1 = g.bounds
    k = max(6, int(math.sqrt(n * max(1, (x1 - x0) * (y1 - y0) / g.area))))
    X, Y = np.meshgrid(np.linspace(x0, x1, min(k, 160) + 2)[1:-1], np.linspace(y0, y1, min(k, 160) + 2)[1:-1])
    m = contains_xy(g, X, Y)
    return (X[m], Y[m]) if m.any() else (np.array([g.representative_point().x]), np.array([g.representative_point().y]))


def water():
    from shapely import STRtree
    from shapely.geometry import LineString, box
    from shapely.ops import polygonize, polylabel, unary_union
    b, r = root_box(), W()['root']
    near = f'(around:5000,{line()})'
    els = osm.query('water', f'(way[natural=water]{near};relation[natural=water]{near};way[natural=water]{b}(if:length()>2500);relation[natural=water]{b};way[waterway=riverbank]{near};);out geom;')
    frame, out, lakes = box(-r * 1.3, -r * 1.3, r * 1.3, r * 1.3), [], []
    for g, t in shapes(els):
        g = g.intersection(frame)
        if g.area < 60 or t.get('intermittent') == 'yes' and g.area < 5e3:
            continue
        if t.get('water') in ('river', 'stream', 'canal', 'rapids', 'ditch') or t.get('waterway') == 'riverbank':
            out.append((g, None))
            continue
        if t.get('water') in ('pool', 'basin', 'wastewater') or t.get('salt') == 'yes' and t.get('intermittent') == 'yes':
            continue
        p = g.buffer(-min(12, math.sqrt(g.area) * .12))
        x, y = sprinkle(p if p.area > 0 else g)
        h = base(x, y, max(4, math.sqrt(g.area) / 60))
        lv = float(np.percentile(h, 40))
        out.append((g, lv))
        q = g if g.geom_type == 'Polygon' else max(g.geoms, key=lambda a: a.area)
        c = polylabel(q, max(1, math.sqrt(q.area) / 50))      # the middle of the open water
        lakes.append(dict(n=name(t), x=round(c.x, 1), z=round(-c.y, 1), y=round(lv, 2), a=round(g.area), rad=round(q.exterior.distance(c), 1)))
    coast = osm.query('coast', f'way[natural=coastline]{b};out geom;')
    if coast:
        ls = [LineString(np.c_[to_xy([p['lon'] for p in e['geometry']], [p['lat'] for p in e['geometry']])]) for e in coast]
        n = 0
        for f in polygonize(unary_union([box(-r, -r, r, r).boundary, *ls])):
            x, y = sprinkle(f.buffer(-20) if f.buffer(-20).area > 0 else f)
            if np.percentile(base(x, y, 30), 70) < 1.2:
                out.append((f, 0.))
                n += 1
        say('sea:', n, 'pieces')
    # rivers must not cut through lakes; where they meet, the lake decides
    still = [g for g, l in out if l is not None]
    T = STRtree(still)
    out = [(g if l is not None else g.difference(unary_union([still[i] for i in T.query(g, 'intersects')])), l) for g, l in out]
    out = [(g, l) for g, l in out if not g.is_empty]
    (RAW / 'water.pkl').write_bytes(pickle.dumps(out))
    world.lakes.cache_clear()
    lakes.sort(key=lambda l: -l['a'])
    (OUT / 'lakes.json').write_text(json.dumps(lakes[:900], ensure_ascii=False, separators=(',', ':')))
    say(len(lakes), 'lakes,', len(out) - len(lakes), 'river and sea areas; largest:', ', '.join(l['n'] for l in lakes[:6] if l['n']))


# ---------- trees ----------
KINDS = dict(spruce=0, fir=1, larch=2, pine=3, leaf=4, shrub=5, dwarf=6)
CELL = 1024


def treeline():
    """where forest ends, in metres: a rule of thumb by latitude"""
    return LOOK.get('treeline') or round(float(np.interp(abs(W()['lat']), [23, 35, 47, 57, 69], [3900, 3400, 2000, 900, 300])))


def forests():
    """[[up to this altitude, {kind: share}], ...]; set look.trees in trek.yaml when the default is wrong for the region"""
    if 'trees' in LOOK:
        return LOOK['trees']
    la = abs(W()['lat'])
    if W()['lat'] < 23:
        return [[9000, dict(leaf=1)]]
    if la > 57:
        return [[9000, dict(spruce=.45, pine=.3, leaf=.25)]]
    return [[treeline() - 800, dict(leaf=.6, spruce=.4)], [9000, dict(spruce=.6, larch=.2, pine=.2)]]


def _trees(j):
    i, k, thin = j
    rnd = np.random.default_rng(i * 1000 + k)
    x0, n1 = i * CELL - W()['root'], W()['root'] - k * CELL
    e, n = grid(x0 - 4 + .5, n1 + 4 - .5, 1, CELL + 8)
    u, v = merc(*to_ll(e, n))
    c = src.canopy(u, v, 1 / math.cos(math.radians(W()['lat'])) / src.EARTH) * ~np.isin(src.landcover(*to_ll(e, n), 1e-5), tiles.BARE)
    if c.max() < 1:
        return None
    s = gaussian_filter(c, .8) + rnd.random(c.shape).astype('float32') * .02
    iy, ix = [], []
    for lo, hi, w in ((.7, 6, 3), (6, 14, 5), (14, 90, 7)):
        a, b = np.nonzero((s == maximum_filter(s, w)) & (s >= lo) & (s < hi))
        iy.append(a)
        ix.append(b)
    iy, ix = np.concatenate(iy), np.concatenate(ix)
    m = (iy >= 4) & (iy < CELL + 4) & (ix >= 4) & (ix < CELL + 4) & (rnd.random(len(ix)) < thin)
    iy, ix = iy[m], ix[m]
    if len(ix) < 4:
        return None
    E, N = e[iy, ix] + rnd.uniform(-.5, .5, len(ix)), n[iy, ix] + rnd.uniform(-.5, .5, len(ix))
    h = np.maximum(maximum_filter(c, 3)[iy, ix], 1) * rnd.uniform(.88, 1.12, len(ix))
    ok = np.ones(len(ix), bool)
    if world._trail():
        d, i = world._trail()[0].query(np.c_[E, N], distance_upper_bound=4)
        ok &= d > 1.3 + 1.9 * np.append(world._trail()[2], 0)[i]
    sd, _ = world.water(x0, n1, 4, CELL // 4 + 1)
    if sd is not None:
        ok &= sd[np.clip(((n1 - N) / 4).round().astype(int), 0, CELL // 4), np.clip(((E - x0) / 4).round().astype(int), 0, CELL // 4)] < -.5
    if (RAW / 'houses.npy').exists():
        q = np.load(RAW / 'houses.npy')
        if len(q):
            d, a = cKDTree(q[:, :2]).query(np.c_[E, N])
            ok &= d > q[a, 2]
    g = 48      # colour from the photo on a 2 m grid
    ge, gn = grid(x0 + 1, n1 - 1, 2, CELL // 2)
    col = tiles.photo(ge, gn, 2)[np.clip(((n1 - N) / 2).astype(int), 0, CELL // 2 - 1), np.clip(((E - x0) / 2).astype(int), 0, CELL // 2 - 1)]
    y = surface(E, N, 1)
    E, N, h, col, y = E[ok], N[ok], h[ok], col[ok], y[ok]
    if len(E) < 4:
        return None
    kind = np.zeros(len(E), 'uint8')
    pick, done = rnd.random(len(E)), np.zeros(len(E), bool)
    patch = np.clip(world.noise(E, N, 90, 5) * .45 + .5, 0, 1)      # kinds grow in groups, not as salt and pepper
    pick = np.clip(pick * .45 + patch * .55, 0, .999)
    pick = np.argsort(np.argsort(pick)) / len(pick)
    for top, mix in forests():
        m = ~done & (y < top + rnd.normal(0, 45, len(E)))
        ks, p = list(mix), np.cumsum(np.array(list(mix.values()), float) / sum(mix.values()))
        kind[m] = np.array([KINDS[q] for q in ks])[np.minimum(np.searchsorted(p, pick[m]), len(ks) - 1)]
        done |= m
    low = h < 2.6
    kind[low] = np.where((kind[low] == KINDS['leaf']) | (rnd.random(low.sum()) < .35), KINDS['shrub'], KINDS['dwarf'])
    o = rnd.permutation(len(E))
    y0 = math.floor(float(y.min())) - 1
    rec = np.zeros(len(E), dtype=[('x', '<u2'), ('z', '<u2'), ('y', '<u2'), ('h', 'u1'), ('s', 'u1'), ('c', 'u1', 3), ('q', 'u1')])
    rec['x'], rec['z'] = np.clip((E - x0) * 64, 0, 65535), np.clip((n1 - N) * 64, 0, 65535)
    rec['y'], rec['h'], rec['s'] = np.clip((y - y0) * 20, 0, 65535), np.clip(h * 5, 3, 255), kind
    rec['c'], rec['q'] = col.round(), rnd.integers(0, 256, len(E))
    return [x0, -n1, len(E), y0], rec[o].tobytes()


def trees():
    J = json.loads((OUT / 'journey.json').read_text())['legs']
    p = np.concatenate([np.c_[l['x'], l['z']][::20] for l in J if l['trek'] or l['kind'] == 'gondola'])
    n = int(2 * W()['root'] / CELL)
    i, k = np.meshgrid(np.arange(n), np.arange(n))
    c = np.c_[i.ravel(), k.ravel()]
    d = cKDTree(p).query((c + .5) * CELL - W()['root'])[0]
    keep = d < 2600
    job = [(int(a), int(b), float(np.interp(q, [700, 2600], [1, .45]))) for (a, b), q in zip(c[keep], d[keep])]
    got = [g for g in world.parallel(_trees, job, 2) if g]
    total, cap = sum(g[0][2] for g in got), int(LOOK.get('max_trees', 2.4e6))
    if total > cap:      # records are shuffled, so cutting the tail thins evenly
        got = [([h[0], h[1], int(h[2] * cap / total), h[3]], b[:int(h[2] * cap / total) * 12]) for h, b in got]
    head = json.dumps(dict(cell=CELL, chunks=[g[0] for g in got])).encode()
    head += b' ' * (-len(head) % 4)
    (OUT / 'trees.bin').write_bytes(struct.pack('<I', len(head)) + head + zlib.compress(b''.join(g[1] for g in got), 7))
    say(f'{total} trees found, {min(total, cap)} kept in {len(got)} cells; kinds by altitude: {forests()}')


# ---------- buildings ----------
def biggest(m):
    """largest all-true rectangle: area, r0, r1, c0, c1"""
    best, H = (0,), np.zeros(m.shape[1], int)
    for r in range(m.shape[0]):
        H, st = np.where(m[r], H + 1, 0), []
        for c in range(m.shape[1] + 1):
            h, s = H[c] if c < m.shape[1] else 0, c
            while st and st[-1][1] >= h:
                s, hh = st.pop()
                best = max(best, (hh * (c - s), r - hh + 1, r + 1, s, c))
            st.append((s, h))
    return best


def rects(p):
    """a footprint as up to 5 rectangles (x, z, length, width, angle), each of which gets its own roof"""
    from shapely import contains_xy
    q = np.array(p.exterior.coords)
    d = np.diff(q, axis=0)
    a = math.atan2(*d[np.hypot(*d.T).argmax()][::-1])
    ca, sa, cx, cz = math.cos(a), math.sin(a), p.centroid.x, p.centroid.y
    rot = lambda u, v: (cx + u * ca - v * sa, cz + u * sa + v * ca)
    uv = np.c_[(q[:, 0] - cx) * ca + (q[:, 1] - cz) * sa, -(q[:, 0] - cx) * sa + (q[:, 1] - cz) * ca]
    lo, hi = uv.min(0), uv.max(0)
    st = max(.5, max(hi - lo) / 90)
    U, V = np.meshgrid(np.arange(lo[0] + st / 2, hi[0], st), np.arange(lo[1] + st / 2, hi[1], st))
    m = contains_xy(p, *rot(U, V))
    tot, out = m.sum(), []
    if tot / m.size > .84:
        out = [(lo[0], hi[0], lo[1], hi[1])]
    while tot / m.size <= .84 and len(out) < 5 and m.sum() > .1 * tot:
        r = biggest(m)
        if r[0] < .06 * tot or min(r[2] - r[1], r[4] - r[3]) * st < 2:
            break
        out.append((lo[0] + r[3] * st, lo[0] + r[4] * st, lo[1] + r[1] * st, lo[1] + r[2] * st))
        m[r[1]:r[2], r[3]:r[4]] = False
    for u0, u1, v0, v1 in out:
        l, w, g = u1 - u0, v1 - v0, a
        if l < w:
            l, w, g = w, l, a + math.pi / 2
        yield (*rot((u0 + u1) / 2, (v0 + v1) / 2), l, w, g)


def number(t, k):
    m = re.match(r'\s*(\d+(\.\d+)?)', str(t.get(k, '')))
    return float(m[1]) if m else None


def _block(j):
    """floor of a block, half dug into the slope, and its roof colour on the photo"""
    E, N, sharp = j
    h = surface(E, N, 1)
    return float(h.min() + min(2.5, np.ptp(h) / 2)), np.clip(tiles.photo(E[:1], N[:1], 1)[0] / 255, .05, .9) if sharp else None


def buildings():
    """float32 x 12 per block: x, z, base, length, width, angle, eaves, ridge, r, g, b, kind (0 house, 1 timber, 2 flat roof, 3 church, 4 open roof)"""
    from shapely import Point
    from shapely.affinity import scale
    f = f'(around:2500,{line()})'
    els = osm.query('buildings', f'(way[building]{f};relation[building]{f};);out geom;')
    mine = [(q['x'], q['z']) for q in places_xy() if q['k'] in ('stay', 'hut', 'camp')]
    roofs = [[int(h.strip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)] for h in LOOK.get('roofs', ['#5b4a40', '#6e5a4c', '#4a4744', '#77736d'])]
    sharp = tiles.src.PRESETS[W()['photo'][0]][3] > 16
    rnd, out, jobs, solid, foot = np.random.default_rng(2), [], [], [], {}
    for g, t in shapes(els):
        b = t['building'] if 'building' in t else 'yes'
        if b in ('collapsed', 'ruins') or g.area < 9:
            continue
        for p in g.geoms if g.geom_type == 'MultiPolygon' else [g]:
            p = scale(p, 1, -1, origin=(0, 0))      # north -> z
            c = p.centroid
            R = max(abs(c.x), abs(c.y))
            if R > W()['root'] - 200:
                continue
            solid.append((c.x, -c.y, math.sqrt(p.area / math.pi) * 1.15 + 1))
            hit = [i for i, q in enumerate(mine) if p.distance(Point(q)) < 25]
            rs = list(rects(p))
            for i in hit:      # the lodge itself is drawn by the app, from its real footprint
                if rs and (i not in foot or p.area > foot[i][0]):
                    foot[i] = (p.area, max(rs, key=lambda r: r[2] * r[3]), t, (c.x, c.y))
            for x, z, l, w, a in rs:
                E, N = np.array([x, *(x + s * l / 2 * math.cos(a) - q * w / 2 * math.sin(a) for s in (1, -1) for q in (1, -1))]), -np.array([z, *(z + s * l / 2 * math.sin(a) + q * w / 2 * math.cos(a) for s in (1, -1) for q in (1, -1))])
                lv, tall = number(t, 'building:levels'), number(t, 'height')
                eaves = max(2.1, tall - .3 * w) if tall else lv * 2.9 + .4 if lv else min(9, 2.4 + .022 * l * w ** .9)
                flat = t.get('roof:shape') == 'flat' or not tall and w > 22 or t.get('roof:shape') is None and LOOK.get('flat_roofs') is True
                ridge = eaves + (.15 if flat else min(.32 * w, 5))
                k = 3 if b in ('church', 'chapel', 'cathedral') else 4 if b in ('roof', 'carport') else 2 if flat else 1 if b in ('barn', 'shed', 'cabin', 'hut', 'stable', 'farm_auxiliary', 'garage') or l * w < 55 else 0
                jobs.append((E, N, sharp))
                out.append(((c.x, c.y), (x, z), (l, w, a, eaves, ridge), k))
    got = world.parallel(_block, jobs, 8)
    own = {q[3] for q in foot.values()}
    keep = [(*xz, lo, *form, *(np.array(roofs[rnd.integers(len(roofs))]) * rnd.uniform(.85, 1.15) if col is None else col), k) for (c, xz, form, k), (lo, col) in zip(out, got) if c not in own]
    (OUT / 'buildings.bin').write_bytes(np.array(keep, 'float32').tobytes())
    np.save(RAW / 'houses.npy', np.array(solid).reshape(-1, 3))
    (RAW / 'foot.json').write_text(json.dumps({f'{mine[i][0]},{mine[i][1]}': [*q[1], number(q[2], 'building:levels')] for i, q in foot.items()}))
    say(len(keep), 'building blocks;', len(foot), 'of', len(mine), 'overnight places matched to a real footprint')


# ---------- streams ----------
def streams():
    """float32 x, y, z, width, distance per point; a negative width starts a new stream"""
    from shapely import STRtree, contains_xy
    from shapely.geometry import LineString
    f = f'(around:2300,{line()})'
    els = osm.query('streams', f"(way[waterway~'^(stream|river|waterfall)$']{f};node[waterway=waterfall]{f};);out geom;")
    at = [to_xy(e['lon'], e['lat']) if e['type'] == 'node' else to_xy(e['geometry'][0]['lon'], e['geometry'][0]['lat']) for e in els if e.get('tags', {}).get('waterway') == 'waterfall']
    falls = cKDTree(np.array(at)) if at else None
    L, _ = world.lakes()
    T = STRtree([g for g, _ in L])
    rows, n = [], 0
    for e in els:
        kind = e.get('tags', {}).get('waterway')
        if e['type'] != 'way' or kind not in ('stream', 'river', 'waterfall') or e['tags'].get('tunnel') or e['tags'].get('intermittent') == 'yes':
            continue
        p = np.c_[to_xy([g['lon'] for g in e['geometry']], [g['lat'] for g in e['geometry']])]
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        if s[-1] < 12 or np.abs(p).max() > W()['root'] - 50:
            continue
        t = np.linspace(0, s[-1], int(s[-1] / 3) + 2)
        q = np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]
        d = np.gradient(q, axis=0)
        d /= np.hypot(*d.T)[:, None] + 1e-6
        side = np.c_[-d[:, 1], d[:, 0]]
        k = float(np.mean(world.coarse(q[:, 0], q[:, 1])))      # settle into the bed the height model knows; a coarse model may have it well off
        off = np.linspace(-7, 7, 15) * (1 + 4 * k)
        Z = np.stack([base(*(q + side * o).T, 1) for o in off]) + np.abs(off)[:, None] * (.10 if k < .5 else .05)
        m = gaussian_filter1d(off[Z.argmin(0)], 3 + 12 * k) * np.clip(np.minimum(t, t[-1] - t) / (9 + 40 * k), 0, 1)
        q = q + side * m[:, None]
        z = surface(q[:, 0], q[:, 1], 1)
        wid = np.full(len(t), min(14, number(e['tags'], 'width') or dict(stream=1.15, river=4.5, waterfall=2.8)[kind]))
        if falls:
            wid *= 1 + 1.2 * np.clip(1 - falls.query(q)[0] / 90, 0, 1)
        wid *= .8 + .35 * np.sin(t * .11 + n) ** 2
        if z[0] < z[-1]:
            q, z, wid = q[::-1], z[::-1], wid[::-1]
        if k > .5:
            z = np.maximum(np.minimum.accumulate(z), z - 2.5)      # water does not climb over bumps
        wet = np.zeros(len(q), bool)
        for i in T.query(LineString(q), 'intersects'):
            wet |= contains_xy(L[i][0], q[:, 0], q[:, 1])
        a = np.c_[q[:, 0], z, -q[:, 1], wid, t]
        cut = np.flatnonzero(np.diff(wet.astype(int))) + 1
        for r, w in zip(np.split(a, cut), np.split(wet, cut)):
            if len(r) > 3 and not w[0]:
                r = r.copy()
                r[0, 3] *= -1
                rows.append(r)
                n += 1
    a = np.concatenate(rows).astype('float32') if rows else np.zeros((0, 5), 'float32')
    (OUT / 'streams.bin').write_bytes(a.tobytes())
    say(n, 'streams,', len(a), 'points')


# ---------- names on the map ----------
def places_xy():
    """places of the trek file with their position; without one they get the middle of their day"""
    out = []
    for p in CFG['places']:
        if 'at' in p:
            e, n = to_xy(float(p['at'][1]), float(p['at'][0]))
            out.append(dict(id=re.sub(r'\W+', '-', p['name'].lower()), k=p.get('kind', 'spot'), n=p['name'], x=round(e, 1), z=round(-n, 1), sub=p.get('sub', ''), txt=p.get('text', ''), tel=p.get('tel'), alt=p.get('alt'), model=p.get('model'), look=p.get('look')))
    return out


def names():
    r = W()['root']
    b = root_box(1.5)
    els = osm.query('names', f"(node[natural~'^(peak|volcano)$'][name][ele]{b};node[place~'^(city|town|village)$'][name]{b};node[place=hamlet][name](around:6000,{line()});node[natural=saddle][name](around:3000,{line()});nwr[tourism~'^(alpine_hut|wilderness_hut)$'][name](around:5000,{line()}););out center tags;")
    peaks, out = [], []
    P = [(q['n'].lower(), q['x'], q['z']) for q in places_xy()]
    for e in els:
        t, q = e['tags'], e.get('center', e)
        x, n = to_xy(q['lon'], q['lat'])
        nm, el = name(t), number(t, 'ele')
        if any(math.hypot(x - a, -n - c) < 250 and (s in nm.lower() or nm.lower() in s or math.hypot(x - a, -n - c) < 40) for s, a, c in P):
            continue
        k = 'peak' if t.get('natural') in ('peak', 'volcano') else 'pass' if t.get('natural') == 'saddle' else 'town' if 'place' in t else 'hut'
        (peaks if k == 'peak' else out).append(dict(k=k, n=nm, x=round(x, 1), z=round(-n, 1), ele=el and round(el), r=0))
    peaks = [p for p in peaks if p['ele'] and p['ele'] < 8900]
    peaks.sort(key=lambda p: -p['ele'])
    X = np.array([[p['x'], p['z']] for p in peaks]).reshape(-1, 2)
    for i, p in enumerate(peaks):      # distance to the next higher summit decides who gets a label first
        p['r'] = round(float(np.hypot(*(X[:i] - X[i]).T).min())) if i else 60000
    peaks = sorted(peaks, key=lambda p: -p['r'])[:500]
    out = peaks + out
    if out:
        y = base(np.array([p['x'] for p in out]), -np.array([p['z'] for p in out]), 10)
        for p, v in zip(out, y):
            p['y'] = round(float(v), 1)
            p['ele'] = p['ele'] or round(float(v))
    (OUT / 'pois.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
    say(len(peaks), 'summits and', len(out) - len(peaks), 'other names; best known:', ', '.join(p['n'] for p in peaks[:6]))


def places():
    """places.json: everything the app needs to know about the stops, with levelled ground for huts and camps"""
    foot = json.loads((RAW / 'foot.json').read_text()) if (RAW / 'foot.json').exists() else {}
    J = json.loads((OUT / 'journey.json').read_text())['legs']
    path = np.concatenate([np.c_[l['x'], l['z']] for l in J if l['kind'] == 'walk'])
    T, out = cKDTree(path), []
    for q in places_xy():
        q['y'] = round(float(base(np.array([q['x']]), -np.array([q['z']]), 4)[0]), 1)
        if q['k'] in ('stay', 'hut', 'camp') and q['model'] != 'none':
            f = foot.get(f"{q['x']},{q['z']}")
            q['model'] = q['model'] or ('camp' if q['k'] == 'camp' else 'hut')
            if f and q['model'] != 'camp':
                q['x'], q['z'], l, w, a, lv = *(round(v, 1) for v in f[:4]), f[4], f[5]
            else:      # nothing mapped: stand beside the path, facing it
                l, w, lv = (9, 7, None) if q['model'] == 'camp' else (15, 9, None)
                d, i = T.query([q['x'], q['z']])
                a = math.atan2(*(path[min(i + 3, len(path) - 1)] - path[max(0, i - 3)])[::-1])
                if d < w / 2 + 3:
                    v = np.array([-math.sin(a), math.cos(a)]) * (w / 2 + 4)
                    s = min((1, -1), key=lambda s: abs(float(base(np.array([q['x'] + v[0] * s]), -np.array([q['z'] + v[1] * s]), 4)[0]) - q['y']))
                    q['x'], q['z'] = round(q['x'] + v[0] * s, 1), round(q['z'] + v[1] * s, 1)
            g = np.array([[u * l / 2 * math.cos(a) - v * w / 2 * math.sin(a) + q['x'], u * l / 2 * math.sin(a) + v * w / 2 * math.cos(a) + q['z']] for u in (-1, 0, 1) for v in (-1, 0, 1)])
            y = float(np.median(surface(g[:, 0], -g[:, 1], 1)))
            p = path[T.query([q['x'], q['z']])[1]]      # the front looks at the path
            if (p[0] - q['x']) * -math.sin(a) + (p[1] - q['z']) * math.cos(a) < 0:
                a += math.pi
            q.update(y=round(y, 2), l=round(l, 1), w=round(w, 1), a=round(a, 4), levels=lv)
        out.append({k: v for k, v in q.items() if v not in (None, '')})
    (OUT / 'places.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
    say(len(out), 'places')
