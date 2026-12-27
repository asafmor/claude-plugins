"""Scanned ground materials and sky files -> public/data (nothing here depends on the trek)"""
import shutil, zlib
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from sources import RAW, fetch
from world import HOME, OUT, say

# the layer order is fixed: src/ground.js and src/built.js read them by number
LAYERS = ['leafy_grass', 'rocks_ground_01', 'rock_face_03', 'forrest_ground_01', 'rocky_trail', 'mossy_rock', 'weathered_plank_siding', 'roof_slates_02', 'aerial_rocks_02', 'aerial_grass_rock']
PH = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{n}/{n}_{m}_1k.jpg'
NOISE = 'https://media.githubusercontent.com/media/takram-design-engineering/three-geospatial/9627216cc50057994c98a2118f3c4a23765d43b9/packages/core/assets/stbn.bin'


def materials(S=1024):
    if (OUT / 'detail.bin').exists():
        return
    A, B = [], []
    for n in LAYERS:
        diff, disp, nor = (Image.open(fetch(PH.format(n=n, m=m), RAW / 'polyhaven' / f'{n}_{m}.jpg')) for m in ('diff', 'disp', 'nor_gl'))
        d = np.asarray(diff.convert('RGB').resize((S, S))).astype('float32')
        lo = np.stack([gaussian_filter(d[..., i], S / 7, mode='wrap') for i in range(3)], 2)      # keep the grain, leave the colour to the photo
        r = np.clip(d / np.maximum(lo, 8) * 127.5, 0, 255)
        if n.startswith('aerial'):
            r = r * .4 + r.mean(2, keepdims=True) * .6
        h = np.asarray(disp.convert('F').resize((S, S)), 'float32')
        h = np.clip((h - np.percentile(h, .5)) / np.ptp(np.percentile(h, [.5, 99.5])), 0, 1) * 255
        A.append(np.dstack([r, h]).astype('uint8'))
        B.append(np.asarray(nor.convert('RGB').resize((S, S)))[..., :2])
    (OUT / 'detail.bin').write_bytes(zlib.compress(np.stack(A).tobytes() + np.stack(B).tobytes(), 6))
    say('materials', (OUT / 'detail.bin').stat().st_size // 2 ** 20, 'MB (Poly Haven, CC0)')


def sky():
    d, pk = OUT / 'sky', HOME / 'node_modules/@takram'
    d.mkdir(parents=True, exist_ok=True)
    if not (pk / 'three-atmosphere/assets').exists():
        raise SystemExit('Run npm install first: the sky tables come with the npm packages')
    for p in [*(pk / 'three-atmosphere/assets').glob('*.bin'), *(pk / 'three-clouds/assets').glob('*.*')]:
        shutil.copy(p, d / p.name)
    if (d / 'stbn.bin').exists() and (d / 'stbn.bin').stat().st_size == 2 ** 20:
        return
    shutil.copy(fetch(NOISE, RAW / 'cache/stbn.bin'), d / 'stbn.bin')
    say('sky files', len(list(d.iterdir())))
