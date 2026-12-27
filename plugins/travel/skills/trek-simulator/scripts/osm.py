"""OpenStreetMap through Overpass, cached under data-raw/osm (ODbL).

  uv run tools/build.py find "Refugio Grey" -51.0 -73.1 30      look for a named thing within 30 km: id, position, tags
"""
import hashlib, json, math, os, re, time
import requests
from sources import RAW, UA

# both invite use by any project; overpass-api.de is meant for the OpenStreetMap community. OVERPASS_URL sets your own
SERVERS = [os.environ['OVERPASS_URL']] if 'OVERPASS_URL' in os.environ else ['https://overpass.private.coffee/api/interpreter', 'https://maps.vk.com/osm/tools/overpass/api/interpreter']


def query(name, body, tries=8, wait=240):
    """elements for an Overpass QL body; the answer is kept until the question changes"""
    ql = f'[out:json][timeout:{wait}];{body}'
    p = RAW / 'osm' / f'{name}_{hashlib.sha1(ql.encode()).hexdigest()[:10]}.json'
    if p.exists():
        return json.loads(p.read_text())['elements']
    p.parent.mkdir(parents=True, exist_ok=True)
    for k in range(tries):
        try:
            r = requests.post(SERVERS[k % len(SERVERS)], data={'data': ql}, headers=UA, timeout=wait + 30)
            if r.status_code == 400:
                raise SystemExit('Overpass does not understand: ' + ql + re.sub('<[^>]+>', ' ', r.text)[:600])
            r.raise_for_status()
            d = r.json()
            if 'runtime error' in d.get('remark', ''):      # timeouts come back as an incomplete answer with status 200
                raise requests.RequestException(d['remark'])
            p.write_text(json.dumps(d, ensure_ascii=False))
            print('osm', name, len(d['elements']), 'elements', flush=True)
            time.sleep(1)
            return d['elements']
        except (requests.RequestException, ValueError) as e:
            print('osm', name, 'waiting:', str(e)[:120], flush=True)
            if k % len(SERVERS) == len(SERVERS) - 1:      # everybody was asked once
                time.sleep(10 + 10 * k)
    raise SystemExit(f'Overpass gave no answer for {name}. Everything so far is cached: run the same command again later, or set OVERPASS_URL to another server (references/data-sources.md)')


def line(pts, step=700):
    """'lat,lon,lat,lon' of a thinned line (lon, lat pairs) for around filters"""
    out, last = [], None
    for lon, lat in pts:
        if last is None or abs(lon - last[0]) * 7e4 + abs(lat - last[1]) * 1.1e5 > step:
            out.append(f'{lat:.4f},{lon:.4f}')
            last = lon, lat
    return ','.join(out)


def find(text, lat, lon, km=30):
    t = re.sub(r'[^\w |]', '.', text)
    lat, lon, km = float(lat), float(lon), float(km)
    a, b = km / 111.32, km / 111.32 / math.cos(math.radians(lat))      # a box: servers time out on "around" with a name pattern
    els = query('find', f'nwr[~"^(name|name:en|alt_name|int_name|official_name)$"~"{t}",i]({lat - a:.5f},{lon - b:.5f},{lat + a:.5f},{lon + b:.5f});out center tags;', wait=60)
    if len(els) > 60:
        print(f'{len(els)} found, showing 60: use a longer name or fewer km')
    for e in els[:60]:
        q = e.get('center', e)
        g = e.get('tags', {})
        keep = {k: v for k, v in g.items() if re.match('name$|name:en|alt_name|ele|phone|contact:phone|website|tourism|natural|highway|building|place|route|type|amenity|railway|aerialway|network|distance', k)}
        print(f"{e['type']}/{e['id']}", f"[{q.get('lat', 0):.5f}, {q.get('lon', 0):.5f}]", json.dumps(keep, ensure_ascii=False))
