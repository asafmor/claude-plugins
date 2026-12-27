import * as THREE from 'three';
import { M } from './built.js';
/**
 * Buildings and markers for the places in trek.yaml, by `model:` name. Each is drawn in metres on level ground at y = 0:
 * x runs along the longer side, z+ is the front, which looks at the path. o: l, w (from the real footprint), levels, wall and roof colours if the place sets them, rnd.
 * Return the height, so that the camera stays outside. To rebuild one lodge from photographs, add a function under the id of its place: it wins over the model.
 */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  span = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * (n === 1 ? 0.5 : i / (n - 1))),
  pick = (o, a) => a[Math.floor(o.rnd() * a.length)],
  row = (len, step) => (len < 2.4 ? [] : span(-len / 2 + 1.2, len / 2 - 1.2, Math.max(1, Math.round((len - 2.4) / step) + 1)));

function house(k, o, s) {
  const lv = o.levels ?? (o.l * o.w > 170 ? 2 : 1),
    st = s.st ?? 0.5,
    e = st + lv * 2.55,
    r = e + Math.min(o.w * s.pitch, 5),
    h = k.house({ l: o.l, w: o.w, y0: -4, st, e, r, ox: s.eave, oz: s.eave, hip: s.hip ?? 0, gable: s.gable, gm: s.gm, ...s.skin });
  for (let i = 0; i < lv; i++) {
    const y = st + 0.85 + i * 2.55;
    for (const side of ['z+', 'z-'])
      k.windows(h, side, y, side === 'z+' && !i ? row(o.l, 2.3).filter(x => Math.abs(x - 0.2) > 1.1) : row(o.l, 2.3), 0.85, 1.05, s.win);
    for (const side of ['x+', 'x-']) k.windows(h, side, y, row(o.w, 2.5), 0.85, 1.05, s.win);
  }
  if (r - e > 2.6) for (const side of ['x+', 'x-']) k.windows(h, side, e + 0.45, [0], 0.75, 0.85, s.win);
  k.box(0.2, 0, o.w / 2 + 0.7, 1.8, st * 0.55, 1.2, '#8d8a84', M.stone);
  k.door(h, 'z+', st, 0.2, 1.05, 2.05, s.door);
  return { ...h, lv, st };
}

/** prayer flags on a line */
function flags(k, a, b, sag = 0.6) {
  const c = ['#2f62b5', '#e9e6dc', '#b8322a', '#2f8a4a', '#dcaa2c'],
    n = Math.round(a.distanceTo(b) / 0.42),
    at = t =>
      a
        .clone()
        .lerp(b, t)
        .add(V(0, -4 * sag * t * (1 - t), 0));
  for (let i = 0; i < n; i++) {
    const p = at(i / n),
      q = at((i + 1) / n);
    k.beam(p, q, 0.02, '#c9c4b8');
    k.poly(
      [
        p,
        p.clone().lerp(q, 0.85),
        p
          .clone()
          .lerp(q, 0.85)
          .add(V(0, -0.34, 0.04)),
        p.clone().add(V(0, -0.34, 0.04)),
      ],
      c[i % 5],
      M.plain,
    );
  }
}

function tent(k, x, z, r, col, h = r * 0.82) {
  // a dome of cloth panels over crossed poles, with a dark door
  const n = 12,
    rings = [
      [1, 0],
      [0.93, 0.42],
      [0.68, 0.78],
      [0.34, 0.96],
      [0.02, 1],
    ],
    P = (i, j) => {
      const a = ((i % n) / n) * Math.PI * 2,
        pole = i % 3 ? 0.95 : 1;
      return V(x + Math.cos(a) * r * rings[j][0] * pole, h * rings[j][1] * (j && j < 4 ? pole : 1), z + Math.sin(a) * r * 0.82 * rings[j][0] * pole);
    };
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < n; i++)
      k.poly([P(i + 1, j), P(i, j), P(i, j + 1), P(i + 1, j + 1)], !j && (i === 2 || i === 3) ? '#2a2c2c' : i % 6 < 3 ? col : '#d9d4c4', M.plain);
}

export const MODELS = {
  /** timber mountain hut on a stone base, with a terrace */
  hut(k, o) {
    const wall = o.wall ?? pick(o, ['#5f4430', '#6b4a32', '#4e4038', '#7a5636']),
      roof = o.roof ?? pick(o, ['#6c6761', '#7d7f7e', '#5d6a78', '#5a4a40']),
      frame = '#ece6d8',
      h = house(k, o, {
        pitch: 0.42,
        eave: 0.9,
        st: 0.6,
        hip: o.w > 9 ? 0.28 : 0,
        skin: { wall, wm: pick(o, [M.logs, M.planks]), roof, rm: M.roof },
        win: { frame, shut: pick(o, ['#23694a', '#8e2f24', '#e4dcc6', '#6f4a2c']) },
        door: '#7a2f22',
      });
    if (o.l > 9)
      k.deck(-o.l * 0.46, o.l * 0.46, o.w / 2 + 1.3, o.w / 2 + 4.6, 0.16, { tables: Math.max(2, Math.round(o.l / 4)), para: null, rail: [0, 0, 0] });
    k.chimney(o.l * 0.2, -o.w * 0.14, h.r - 1.4, h.r + 0.9);
    return h.r;
  },
  /** rubble walls and a sheet metal roof: refuges, bothies, shepherds' huts */
  stone(k, o) {
    const h = house(k, o, {
      pitch: 0.36,
      eave: 0.35,
      st: 0.4,
      skin: { wall: o.wall ?? '#8f8a80', wm: M.stone, roof: o.roof ?? pick(o, ['#7e8385', '#7a4136', '#5f6468']), rm: M.seam },
      win: { frame: '#5c6b62' },
      door: '#34584a',
    });
    k.chimney(-o.l * 0.36, 0, h.r - 1, h.r + 0.7, 0.6);
    return h.r;
  },
  /** tea house or lodge: long, painted, metal roof, prayer flags over the yard */
  lodge(k, o) {
    const h = house(k, o, {
      pitch: 0.24,
      eave: 0.7,
      st: 0.35,
      skin: {
        wall: o.wall ?? pick(o, ['#e6e0d0', '#cfc4ab', '#b9b2a4']),
        wm: M.plaster,
        stone: '#8f8a80',
        roof: o.roof ?? pick(o, ['#2f6f9f', '#2f7d55', '#8c3a30']),
        rm: M.seam,
      },
      win: { frame: pick(o, ['#2c5f8a', '#7a3a26', '#2f6b4c']) },
      door: '#7a3a26',
    });
    const z = o.w / 2 + 5.5;
    for (const x of [-o.l / 2, o.l / 2]) k.box(x, 0, z, 0.1, 4.6, 0.1, '#8a7a62', M.planks);
    flags(k, V(-o.l / 2, 4.5, z), V(o.l / 2, 4.5, z), 0.9);
    flags(k, V(o.l / 2, 4.5, z), V(o.l / 2, h.e, o.w / 2), 0.4);
    return h.r;
  },
  /** plain wooden building with a big porch: lodges and ranger stations in North America */
  cabin(k, o) {
    const h = house(
      k,
      { ...o, w: o.w * 0.78 },
      {
        pitch: 0.4,
        eave: 0.6,
        st: 0.45,
        skin: { wall: o.wall ?? '#6a4a30', wm: M.logs, roof: o.roof ?? pick(o, ['#3f5a48', '#5b5650', '#6b3a2e']), rm: M.seam },
        win: { frame: '#d8cdb4' },
        door: '#3e5a48',
      },
    );
    const z0 = h.W,
      z1 = z0 + o.w * 0.24;
    k.box(0, 0.25, (z0 + z1) / 2, o.l, 0.2, z1 - z0, '#8a6844', M.planks);
    for (const x of span(-o.l / 2 + 0.3, o.l / 2 - 0.3, 4)) k.box(x, 0.4, z1 - 0.15, 0.2, 2.3, 0.2, '#6a4a30', M.logs);
    k.slab(
      [V(-o.l / 2 - 0.3, 2.7, z1 + 0.3), V(o.l / 2 + 0.3, 2.7, z1 + 0.3), V(o.l / 2 + 0.3, 3.3, z0), V(-o.l / 2 - 0.3, 3.3, z0)],
      0.12,
      '#5b5650',
      M.seam,
    );
    return h.r;
  },
  /** three walls and a sloping roof */
  shelter(k, o) {
    const l = Math.min(o.l, 6),
      w = Math.min(o.w, 3.6),
      c = o.wall ?? '#6f5238';
    k.box(0, 0.25, 0, l, 0.15, w, '#8a6844', M.planks);
    k.box(0, 0, -w / 2, l, 1.7, 0.2, c, M.logs);
    for (const s of [-1, 1]) {
      k.poly([V((s * l) / 2, 0, w / 2), V((s * l) / 2, 0, -w / 2), V((s * l) / 2, 1.8, -w / 2), V((s * l) / 2, 2.7, w / 2)], c, M.logs);
      k.box(s * (l / 2 - 0.1), 0, w / 2, 0.2, 2.7, 0.2, c, M.logs);
    }
    k.slab(
      [
        V(-l / 2 - 0.3, 2.85, w / 2 + 0.8),
        V(l / 2 + 0.3, 2.85, w / 2 + 0.8),
        V(l / 2 + 0.3, 1.75, -w / 2 - 0.3),
        V(-l / 2 - 0.3, 1.75, -w / 2 - 0.3),
      ],
      0.12,
      o.roof ?? '#5b5650',
      M.shingle,
    );
    return 2.4;
  },
  /** tents of other walkers around a table */
  camp(k, o) {
    const n = Math.max(4, Math.min(12, Math.round((o.l * o.w) / 12))),
      cols = ['#c8682c', '#3f7a5a', '#c9a23a', '#3c6d94', '#a33a30', '#7d8a4a'];
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + 0.6,
        d = 1.6 + 2.1 * Math.sqrt(i + 1);
      tent(k, Math.cos(a) * d * 1.15, Math.sin(a) * d, 1.15 + o.rnd() * 0.35, cols[(i + Math.floor(o.rnd() * 3)) % 6]);
    }
    k.box(0, 0.7, 0, 1.8, 0.06, 0.7, '#8a6844', M.planks);
    for (const s of [-1, 1]) {
      k.box(0, 0.42, s * 0.62, 1.8, 0.05, 0.26, '#8a6844', M.planks);
      k.box(s * 0.7, 0, 0, 0.08, 0.7, 1.4, '#6a4a30', M.planks);
    }
    return 1.6;
  },
  cairn(k, o) {
    let y = -0.2;
    for (let i = 0; i < 9; i++) {
      const s = 0.95 * (1 - i / 11),
        h = 0.2 + 0.08 * o.rnd(),
        t = new THREE.Matrix4().makeRotationY(o.rnd() * 3);
      k.T.copy(t).setPosition((o.rnd() - 0.5) * 0.12, y, (o.rnd() - 0.5) * 0.12);
      k.box(0, 0, 0, s * (1 + 0.3 * o.rnd()), h, s, i & 1 ? '#8b8780' : '#77736c', M.stone);
      k.T.identity();
      y += h * 0.95;
    }
    return 1.8;
  },
  /** summit cross, held by wire ropes */
  cross(k) {
    const w = '#8a7d6c';
    k.box(0, -0.4, 0, 0.26, 4.6, 0.22, w, M.planks);
    k.box(0, 2.9, 0, 2.1, 0.24, 0.2, w, M.planks);
    for (const [x, z] of [
      [2.2, 1.6],
      [-2.2, 1.6],
      [0, -2.6],
    ])
      k.beam(V(0, 3.4, 0), V(x, -0.5, z), 0.02, '#8c8c8c');
    for (let i = 0; i < 9; i++)
      k.box(
        Math.cos(i * 2.4) * (0.25 + 0.1 * (i % 3)),
        -0.35 + (i % 3) * 0.12,
        Math.sin(i * 2.4) * (0.25 + 0.1 * (i % 3)),
        0.5,
        0.35,
        0.4,
        '#7d7a74',
        M.stone,
      );
    return 0;
  },
  /** whitewashed stupa with prayer flags */
  chorten(k) {
    const w = '#e4dfd2',
      n = 16;
    k.box(0, -0.6, 0, 4.6, 1.5, 4.6, '#a39c8e', M.stone);
    k.box(0, 0.9, 0, 3.6, 0.5, 3.6, w, M.plaster);
    k.box(0, 1.4, 0, 3, 0.45, 3, w, M.plaster);
    const R = [
      [1.15, 1.85],
      [1.4, 2.5],
      [1.3, 3.1],
      [0.85, 3.6],
      [0.3, 3.75],
    ];
    for (let j = 1; j < R.length; j++)
      for (let i = 0; i < n; i++) {
        const P = (q, r) => V(Math.cos((q / n) * 6.2832) * r[0], r[1], Math.sin((q / n) * 6.2832) * r[0]);
        k.poly([P(i + 1, R[j - 1]), P(i, R[j - 1]), P(i, R[j]), P(i + 1, R[j])], w, M.plaster);
      }
    k.box(0, 3.7, 0, 0.8, 0.6, 0.8, '#d9a92c', M.paint);
    for (let i = 0; i < 9; i++) k.box(0, 4.3 + i * 0.17, 0, 0.62 - i * 0.055, 0.12, 0.62 - i * 0.055, '#c9962a', M.paint);
    for (const [x, z] of [
      [7, 4],
      [-7, 4],
      [5, -6],
      [-5, -6],
    ])
      flags(k, V(0, 5.7, 0), V(x, 0.6, z), 0.7);
    return 0;
  },
};
