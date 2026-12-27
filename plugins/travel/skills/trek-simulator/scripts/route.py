"""trek.yaml -> public/data/journey.json (every leg with clock times), places and world.json"""
import heapq, json, math
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import numpy as np
from scipy.ndimage import gaussian_filter1d
import osm, sources as src, world
from world import CFG, HOME, OUT, RAW, say, to_xy

FOOT = dict(footway=1, path=1, pedestrian=1, living_street=1, residential=1.05, service=1.15, cycleway=1.1, unclassified=1.1, tertiary=1.25, secondary=1.5, steps=1.1, track=1.2, bridleway=1.1, primary=3)
ROAD = dict(motorway=.6, trunk=.7, primary=.8, secondary=.9, tertiary=1, unclassified=1.3, residential=1.5, service=2, living_street=1.6, track=4, motorway_link=.7, trunk_link=.8, primary_link=.9, secondary_link=1, tertiary_link=1)
SPEED = dict(bus=35, car=40, train=60, boat=18, gondola=18)      # km/h, when the trek file gives no minutes
PLACES = {p['name']: p for p in CFG.get('places', [])}


def spot(name):
    """(lon, lat) of a place"""
    if isinstance(name, (list, tuple)):
        return float(name[1]), float(name[0])
    if name not in PLACES or 'at' not in PLACES[name]:
        raise SystemExit(f'trek.yaml: "{name}" is used in a leg but has no entry with "at: [lat, lon]" under places')
    return float(PLACES[name]['at'][1]), float(PLACES[name]['at'][0])


def gpx():
    """{name: lon/lat array} of all tracks and routes"""
    out = {}
    for f in np.atleast_1d(CFG.get('gpx') or []):
        for t in ET.parse(HOME / str(f)).getroot().iter():
            if t.tag.rsplit('}')[-1] in ('trk', 'rte'):
                p = [(float(q.get('lon')), float(q.get('lat'))) for q in t.iter() if q.tag.rsplit('}')[-1] in ('trkpt', 'rtept')]
                nm = next((q.text for q in t if q.tag.rsplit('}')[-1] == 'name'), None) or f'track {len(out) + 1}'
                if len(p) > 1:
                    out[nm if nm not in out else f'{nm} {len(out) + 1}'] = np.array(p)
    return out


TRACKS = gpx()


def ends(l):
    return [spot(l['from'])] + [spot(v) for v in l.get('via', [])] + [spot(l['to'])]


def extent():
    """centre and size of the world, and the services that cover it"""
    pts = [q for l in CFG['legs'] for q in ends(l)] + [spot(p['name']) for p in CFG['places'] if 'at' in p]
    for l in CFG['legs']:
        if 'track' in l:
            pts += [tuple(q) for q in track(l['track'])[::20]]
    a = np.array(pts)
    lat, lon = (a[:, 1].min() + a[:, 1].max()) / 2, (a[:, 0].min() + a[:, 0].max()) / 2
    half = max(np.ptp(a[:, 1]) * 111320, np.ptp(a[:, 0]) * 111320 * math.cos(math.radians(lat))) / 2
    scale = next((s for s in (1, 2, 4) if half + 5000 < 16384 * s), None)
    if not scale:
        raise SystemExit(f'The trek spans {half * 2 / 1000:.0f} km. One map holds about 120 km: split it into sections, or drop far transfers.')
    walk = [q for l in CFG['legs'] if l.get('mode', 'walk') == 'walk' for q in ends(l)]
    s = CFG.get('sources') or {}
    w = dict(lat=round(float(lat), 6), lon=round(float(lon), 6), scale=scale, root=16384 * scale, far=65536 * scale, lmax=10 + int(math.log2(scale)),
             height=src.choose('height', walk, s.get('height')), photo=src.choose('photo', walk, s.get('photo')))
    RAW.mkdir(parents=True, exist_ok=True)
    (RAW / 'world.json').write_text(json.dumps(w))
    say('world', w)
    return w


def track(name):
    if name in TRACKS:
        return TRACKS[name]
    raise SystemExit(f'No GPX track "{name}". There are: {list(TRACKS)}')


# ---------- routing on OpenStreetMap ----------
def graph(ways, cost):
    g, pos = defaultdict(list), {}
    for w in ways:
        c = cost(w.get('tags', {}))
        if c is None or 'geometry' not in w:
            continue
        xy = [to_xy(p['lon'], p['lat']) for p in w['geometry']]
        ids = w['nodes']
        for i, k in enumerate(ids):
            pos[k] = xy[i]
        for i in range(1, len(ids)):
            d = math.dist(xy[i - 1], xy[i]) * c
            g[ids[i - 1]].append((ids[i], d))
            g[ids[i]].append((ids[i - 1], d))
    part, n = {}, 0      # connected pieces: start and end must lie on the same one
    for k in pos:
        if k in part:
            continue
        n += 1
        todo = [k]
        part[k] = n
        while todo:
            for v, _ in g[todo.pop()]:
                if v not in part:
                    part[v] = n
                    todo.append(v)
    keys = list(pos)
    return g, pos, keys, np.array([pos[k] for k in keys]).reshape(-1, 2), np.array([part[k] for k in keys])


def shortest(G, pts):
    """polyline through pts on the network"""
    g, pos, keys, P, part = G
    if not len(keys):
        raise SystemExit('No paths found here in OpenStreetMap: give the leg a GPX "track", or more "via" points')
    d = np.array([np.hypot(*(P - q).T) for q in pts])
    best = min(np.unique(part), key=lambda c: sum(np.where(part == c, x, 1e9).min() for x in d)) if part.max() > 1 else 1
    near = [keys[int(np.where(part == best, x, 1e9).argmin())] for x in d]
    off = [float(np.where(part == best, x, 1e9).min()) for x in d]
    if max(off) > 250:
        say('   warning: a point lies', round(max(off)), 'm from the nearest path')
    out = [pts[0]]
    for s, t in zip(near, near[1:]):
        D, prev, h = {s: 0}, {}, [(0, s)]
        while h:
            x, u = heapq.heappop(h)
            if u == t:
                break
            if x > D[u]:
                continue
            for v, w in g[u]:
                if x + w < D.get(v, 1e18):
                    D[v] = x + w
                    prev[v] = u
                    heapq.heappush(h, (x + w, v))
        p = [t]
        while p[-1] != s:
            p.append(prev[p[-1]])
        out += [pos[k] for k in p[::-1]]
    return np.array(out + [pts[-1]])


_G = {}


def geometry(l):
    """east/north polyline of a leg"""
    mode, ll = l.get('mode', 'walk'), ends(l)
    pts = [np.array(to_xy(*q)) for q in ll]
    if 'track' in l:
        t = track(l['track'])
        p = np.c_[to_xy(t[:, 0], t[:, 1])]
        if math.dist(p[0], pts[0]) < 300 and math.dist(p[-1], pts[-1]) < 300:
            return p
        if math.dist(p[-1], pts[0]) < 300 and math.dist(p[0], pts[-1]) < 300:
            return p[::-1]
        i, j = (int(np.hypot(*(p - q).T).argmin()) for q in (pts[0], pts[-1]))      # a stage cut from a longer track
        return p[i:j + 1] if i < j else p[j:i + 1][::-1]
    lo, la = [q[0] for q in ll], [q[1] for q in ll]
    m = .03 if mode in ('walk', 'gondola') else .06
    box = f'({min(la) - m:.3f},{min(lo) - m * 1.4:.3f},{max(la) + m:.3f},{max(lo) + m * 1.4:.3f})'
    if 'relation' in l:
        key, body, cost = ('rel', l['relation']), f"relation({int(l['relation'])});way(r);out geom;", lambda t: 1
    elif mode == 'gondola':
        key, body, cost = ('aer', box), f'way[aerialway]{box};out geom;', lambda t: 1
    elif mode == 'train':
        key, body, cost = ('rail', box), f'way[railway~"^(rail|narrow_gauge|light_rail|funicular)$"]{box};out geom;', lambda t: 1
    elif mode == 'boat':
        key, body, cost = ('ferry', box), f'way[route=ferry]{box};out geom;', lambda t: 1
        G = _G.setdefault(key, graph(osm.query('ferry', body), cost))
        far = [np.hypot(*(G[3] - q).T).min() if len(G[2]) else 1e9 for q in pts]
        if max(far) > 1500:      # no ferry line on the map: straight between the points given
            return np.array(pts)
    elif mode == 'walk':
        key, body, cost = ('foot', box), f'way[highway]{box};out geom;', lambda t: FOOT.get(t.get('highway'))
    else:
        key, body, cost = ('road', box), f'way[highway~"^({"|".join(ROAD)})$"]{box};out geom;', lambda t: ROAD.get(t.get('highway'))
    if key not in _G:
        _G[key] = graph(osm.query(key[0], body), cost)
    return shortest(_G[key], pts)


def resample(p, step, soft):
    p = np.asarray(p, float)
    p = p[np.r_[True, np.hypot(*np.diff(p, axis=0).T) > .05]]
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = np.linspace(0, s[-1], max(8, round(s[-1] / step) + 1))
    q = np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]
    k = gaussian_filter1d(q, soft / step, axis=0, mode='nearest')
    w = np.clip(np.minimum(t, t[-1] - t) / (3 * soft), 0, 1)[:, None]      # the ends stay where they are
    return k * w + q * (1 - w)


def settle(q, step):
    """A mapped path is a few metres off. On a steep slope that means metres up and down, so shift it sideways (8 m at most) to where it runs evenly, which is the bench the real path was cut into."""
    O = np.arange(-8, 9.)
    d = np.gradient(q, axis=0)
    d = gaussian_filter1d(d, 4, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]
    side = np.c_[-d[:, 1], d[:, 0]]
    P = q[:, None] + side[:, None] * O[None, :, None]
    Z = world.base(P[..., 0], P[..., 1], 2)
    tilt = np.abs(np.gradient(Z, axis=1))
    own = .05 * (O / 8) ** 2 + .06 * np.minimum(tilt, 1.5)
    ends = np.minimum(np.arange(len(q)), np.arange(len(q))[::-1])[:, None] * step      # both ends stay
    own = own + np.where(np.abs(O) > ends * .3, 9, 0)
    move = .3 * ((O[:, None] - O[None]) / step) ** 2
    best, back = own[0].copy(), np.zeros((len(q), len(O)), 'int8')
    for i in range(1, len(q)):
        g = np.abs(Z[i][:, None] - Z[i - 1][None]) / step
        c = best[None] + move + .3 * g * g + 4 * np.maximum(0, g - .3) ** 2
        back[i] = c.argmin(1)
        best = c.min(1) + own[i]
    k = [int(best.argmin())]
    for i in range(len(q) - 1, 0, -1):
        k.append(int(back[i][k[-1]]))
    o = gaussian_filter1d(O[k[::-1]], 3)
    return q + side * o[:, None], float(np.abs(o).mean())


def pace(s, z):
    """minutes per piece of path: 4 km/h, 300 m/h up, 500 m/h down, the longer plus half the shorter (DIN 33466)"""
    h, dz = np.diff(s) / 4000 * 60, np.diff(gaussian_filter1d(z, 8))
    v = np.where(dz > 0, dz / 300, -dz / 500) * 60
    return np.maximum(h, v) + np.minimum(h, v) / 2


def climbs(z):
    d = np.diff(gaussian_filter1d(z, 9))
    return float(d[d > 0].sum()), float(-d[d < 0].sum())


def build():
    tz = ZoneInfo(CFG.get('timezone', 'UTC'))
    J, now, date, t0, nth = [], None, None, None, defaultdict(int)
    for l in CFG['legs']:
        mode = l.get('mode', 'walk')
        if mode not in ('walk', *SPEED):
            raise SystemExit(f'mode "{mode}": use walk, {", ".join(SPEED)}')
        if l.get('start'):
            st = str(l['start']) if not isinstance(l['start'], int) else f"{l['start'] // 60}:{l['start'] % 60:02d}"      # YAML reads 8:30 as a base-60 number
            if ' ' in st or 'T' in st:
                now = datetime.fromisoformat(st).replace(tzinfo=tz)
            else:
                h, m = map(int, st.split(':')[:2])
                n = now.replace(hour=h, minute=m, second=0)
                now = n if n >= now else now if n > now - timedelta(hours=3) else n + timedelta(days=1)
                if now != n and now.day == n.day:
                    say(f"   warning: {l['from']} to {l['to']} should start {h}:{m:02d}, but the leg before ends later. Give that one fewer minutes")
        elif now is None:
            raise SystemExit('The first leg needs a start such as 2027-01-10 14:00')
        else:
            now += timedelta(minutes=5)
        t0 = t0 or now.replace(hour=0, minute=0)
        q = resample(geometry(l), 2, 2.5 if mode == 'walk' else .1 if mode == 'gondola' else 5)
        k = float(np.mean(world.coarse(q[:, 0], q[:, 1])))
        if mode == 'walk' and k < .5:
            q, off = settle(q, 2)
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
        z = gaussian_filter1d(world.base(q[:, 0], q[:, 1], 2), (25 if k > .5 else 5) / 2 if mode != 'gondola' else .5, mode='nearest')
        if mode == 'boat':
            on = z - np.percentile(z, 10) < 6
            if on.mean() < .9:
                say(f"   warning: {1 - on.mean():.0%} of this crossing runs over land. Add \"via\" points on the water")
            z[:] = np.percentile(z, 10)
        day, trek = l.get('day', 0), mode == 'walk' and bool(l.get('day'))
        nth[day] += 1
        up, down = climbs(z) if mode != 'gondola' else (max(0, z[-1] - z[0]), max(0, z[0] - z[-1]))
        stops, rest = [], 0
        for x in l.get('stops', []):
            e, n = to_xy(*spot(x['at']))
            d = np.hypot(q[:, 0] - e, q[:, 1] - n)
            i = int(d.argmin())
            stops.append((i, x.get('label', x['at'] if isinstance(x['at'], str) else 'Break'), x.get('minutes', 15)))
            rest += stops[-1][2]
            say(f"   stop {stops[-1][1]}: {d[i]:.0f} m off the path, km {s[i] / 1000:.1f}, {z[i]:.0f} m")
        if mode == 'walk':
            m = pace(s, z)
            total = l.get('minutes') or m.sum() / CFG.get('pace', 1) + rest
            if total <= rest:
                raise SystemExit(f"{l['from']} to {l['to']}: the stops take longer than the whole leg")
            m *= (total - rest) / m.sum()
        else:
            total = l.get('minutes') or s[-1] / 1000 / SPEED[mode] * 60 + 2
            a, e = s / s[-1], .04      # pull away and slow down gently
            a = np.where(a < e, a * a / (2 * e), np.where(a > 1 - e, 1 - e - (1 - a) ** 2 / (2 * e), a - e / 2))
            m = np.diff((a - a[0]) / (a[-1] - a[0])) * total
        begin = (now - t0).total_seconds() / 60
        t = begin + np.r_[0, np.cumsum(m)]
        done = []
        for i, label, mins in sorted(stops):
            t[i + 1:] += mins
            done.append(dict(i=i, label=label, min=mins))
        km = l.get('km') or s[-1] / 1000
        say(f"{mode:8}{l['from']} -> {l['to']}: {s[-1] / 1000:.1f} km, {up:.0f} m up, {down:.0f} m down, {z.min():.0f} to {z.max():.0f} m, {now:%a %d %b %H:%M}, {total:.0f} min")
        J.append(dict(id=f'd{day}-{nth[day]}', kind=mode, trek=trek, day=day, title=l.get('title') or (f'Day {day}' if trek else mode.capitalize() if mode != 'walk' else f"To {l['to']}"),
                      frm=l['from'], to=l['to'], step=round(float(s[-1] / (len(t) - 1)), 5), km=round(km, 1), up=round(l.get('up') or up), down=round(l.get('down') or down), stops=done,
                      x=np.round(q[:, 0], 2).tolist(), z=np.round(-q[:, 1], 2).tolist(), y=np.round(z, 2).tolist(), t=np.round(t, 3).tolist()))
        now += timedelta(minutes=float(total))
    OUT.mkdir(parents=True, exist_ok=True)
    pylons(J)
    (OUT / 'journey.json').write_text(json.dumps(dict(t0=int(t0.timestamp() * 1000), tz=str(tz), legs=J), separators=(',', ':'), ensure_ascii=False))
    world._trail.cache_clear()


def pylons(J):
    for l in J:
        if l['kind'] != 'gondola':
            continue
        q = np.c_[l['x'], -np.array(l['z'])]
        lon, lat = world.to_ll(q[::40, 0], q[::40, 1])
        ps = [to_xy(n['lon'], n['lat']) for n in osm.query('pylons', f'node[aerialway=pylon](around:60,{osm.line(zip(lon, lat), 60)});out;')]
        at = [(np.hypot(*(q - p).T).argmin(), np.hypot(*(q - p).T).min()) for p in ps]
        l['pylons'] = sorted({round(float(i * l['step']), 1) for i, d in at if d < 6}) or [round(float(x), 1) for x in np.arange(150, l['step'] * len(q) - 100, 180)]


def line_ll(walk=False, step=1):
    """lon/lat points along the whole route"""
    J = json.loads((OUT / 'journey.json').read_text())['legs']
    q = np.concatenate([np.c_[l['x'], -np.array(l['z'])][::step] for l in J if not walk or l['kind'] == 'walk'])
    return np.c_[world.to_ll(q[:, 0], q[:, 1])]
