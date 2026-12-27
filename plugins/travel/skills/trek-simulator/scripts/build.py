# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow", "pyyaml", "pyproj", "requests", "shapely>=2.1", "rasterio", "tzdata"]
# ///
"""trek.yaml -> public/data. Every step can be run again by itself, and downloads are kept.

  uv run tools/build.py                    everything that is missing, in order
  uv run tools/build.py route places       only these steps, again
  uv run tools/build.py tiles --redo       the map tiles again from scratch, after changing tiles.py or world.py
  uv run tools/build.py sources            which height and photo services cover this trek, without building anything
  uv run tools/build.py find "Refugio Grey" -51.0 -73.1 30      search OpenStreetMap by name around a point

Steps: extent photo route water overview buildings trees streams names places tiles assets
"""
import hashlib, json, shutil, sys, time
from sources import RAW

STEPS = ['extent', 'photo', 'route', 'water', 'overview', 'buildings', 'trees', 'streams', 'names', 'places', 'tiles', 'assets']


def print_of(*what):
    return hashlib.sha1(json.dumps(what, sort_keys=True, default=str).encode()).hexdigest()


def main(args):
    if args[:1] == ['find']:
        import osm
        return osm.find(*args[1:])
    import world
    if not world.CFG.get('legs') or not world.CFG.get('places'):
        raise SystemExit(f'{world.HOME}/trek.yaml needs places and legs')
    import nature, route, sentinel, tiles, assets
    if args == ['sources']:
        w = route.extent()
        for k in ('height', 'photo'):
            print(k + ':', ' > '.join(w[k]))
        at = [p['at'] for p in world.CFG['places'] if 'at' in p]
        print(f"{world.lidar(*world.to_xy([float(a[1]) for a in at], [float(a[0]) for a in at])):.0%} of the places have detailed heights (lidar or similar), the others a 30 m model")
        return
    wrong = set(args) - set(STEPS) - {'--redo'}
    if wrong:
        raise SystemExit(f'Unknown step {wrong}. Steps: {" ".join(STEPS)}')
    world.OUT.mkdir(parents=True, exist_ok=True)
    stamp = RAW / 'stamps.json'
    done = json.loads(stamp.read_text()) if stamp.exists() else {}
    run = dict(extent=lambda: (route.extent(), world.W.cache_clear(), world._tm.cache_clear(), nature.summits()), photo=sentinel.build, route=route.build, water=nature.water, overview=tiles.overview, buildings=nature.buildings, trees=nature.trees, streams=nature.streams,
               names=nature.names, places=nature.places, tiles=tiles.export, assets=lambda: (assets.materials(), assets.sky()))
    look = {k: v for k, v in world.CFG.get('look', {}).items()}

    def needs(s):
        """what a step depends on; it runs again when this changes"""
        c = world.CFG
        if s == 'extent':
            return print_of([[l.get(k) for k in ('from', 'to', 'via', 'track')] for l in c['legs']], [p.get('at') for p in c['places']], c.get('sources'))
        w = [json.loads((RAW / f).read_text()) if (RAW / f).exists() else None for f in ('world.json', 'summits.json')]
        if s == 'photo':
            return print_of(w[0], str(sentinel.when()))
        if s == 'route':
            return print_of(w, c['legs'], c['places'], c.get('pace'), c.get('timezone'))
        J = json.loads((world.OUT / 'journey.json').read_text())['legs']
        way = print_of(w, sentinel.when().month, [[l['kind'], l['x'][::25], l['z'][::25]] for l in J])
        spots = [[p.get(k) for k in ('name', 'at', 'kind', 'model')] for p in c['places']]
        return print_of(way, {'places': c['places'], 'buildings': [spots, look.get('roofs'), look.get('flat_roofs')], 'trees': [look.get('trees'), look.get('max_trees')], 'names': [spots, c.get('language')], 'assets': 1}.get(s)) if s != 'assets' else 'v1'

    t0 = time.time()
    for s in STEPS:
        if args and s not in args and args != ['--redo']:
            continue
        key = needs(s)
        if not args and done.get(s) == key:
            continue
        print(f'--- {s}', flush=True)
        t = time.time()
        if s == 'tiles' and ('--redo' in args or done.get('tiles started', done.get(s, key)) != key):
            shutil.rmtree(world.OUT / 'tiles', ignore_errors=True)
            done.pop(s, None)      # so that a stopped run goes on with the missing files
        if s == 'tiles':
            done['tiles started'] = key
            stamp.write_text(json.dumps(done))
        if s == 'overview' and ('--redo' in args or done.get(s, key) != key):
            for f in RAW.glob('over_*.npy'):
                f.unlink()
        run[s]()
        world.W.cache_clear(), world._tm.cache_clear()
        done[s] = needs(s)
        stamp.write_text(json.dumps(done))
        print(f'    {time.time() - t:.0f} s', flush=True)
    if not (RAW / 'over.json').exists():
        return
    app = {k: world.CFG.get(k) for k in ('title', 'subtitle', 'intro', 'note', 'timezone', 'units', 'look', 'film') if world.CFG.get(k) is not None}
    app['look'] = dict(app.get('look') or {}, treeline=nature.treeline())
    w, o = json.loads((RAW / 'world.json').read_text()), json.loads((RAW / 'over.json').read_text())
    credits = [tiles.src.PRESETS[n][5] for n in w['height'] + w['photo']] + ['© OpenStreetMap contributors, ODbL', 'Tree heights: Meta and World Resources Institute, CC BY 4.0', 'Land cover: ESA WorldCover 2021, CC BY 4.0']
    (world.OUT / 'trek.json').write_text(json.dumps(dict(app, world=dict({k: w[k] for k in ('lat', 'lon', 'root', 'far', 'lmax')}, **o), credits=credits), ensure_ascii=False))
    print(f'done in {(time.time() - t0) / 60:.1f} min')


if __name__ == '__main__':
    main(sys.argv[1:])
