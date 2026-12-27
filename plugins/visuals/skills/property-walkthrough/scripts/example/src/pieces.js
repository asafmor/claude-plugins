// Furniture. A piece with slots is replaced by the file of the same name from Blender (furniture.py build public/furniture) if there is one. The rules are the same for both:
// origin on the floor, front to +z, and no edge longer than about 10 cm, because the light is computed per vertex.
import * as THREE from 'three';

/** padded or sharp block: a box with a vertex every 10 cm and a few extra along its rounded edges, radius r */
function block(w, h, d, r, x, y, z) {
  const k = r > 0.015 ? 4 : 1, // steps in the rounding
    line = (l) => {
      const n = Math.max(1, Math.ceil((l - 2 * r) / 0.1)),
        a = Array.from({ length: k }, (_, i) => -l / 2 + r * (1 - Math.tan((Math.PI / 4) * (1 - i / k))));
      return [...a, ...Array.from({ length: n + 1 }, (_, i) => -l / 2 + r + ((l - 2 * r) * i) / n), ...a.map((v) => -v).reverse()];
    },
    L = [w, h, d].map(line),
    g = new THREE.BoxGeometry(1, 1, 1, ...L.map((l) => l.length - 1)),
    P = g.attributes.position,
    N = g.attributes.normal,
    p = new THREE.Vector3(),
    q = new THREE.Vector3(),
    half = [w / 2 - r, h / 2 - r, d / 2 - r];
  for (let i = 0; i < P.count; i++) {
    p.set(...L.map((l, a) => l[Math.round((P.getComponent(i, a) + 0.5) * (l.length - 1))]));
    q.set(...['x', 'y', 'z'].map((a, k) => Math.min(half[k], Math.max(-half[k], p[a]))));
    p.sub(q);
    if (p.lengthSq() > 1e-9) {
      p.normalize();
      N.setXYZ(i, p.x, p.y, p.z);
      p.multiplyScalar(r);
    }
    p.add(q);
    P.setXYZ(i, p.x, p.y, p.z);
  }
  return g.translate(x, y, z);
}
/** turned shape from [radius, height] points, bottom to top */
const turned = (points) => {
  const L = points.map((p) => new THREE.Vector2(...p)),
    P = [L[0]];
  for (let i = 1; i < L.length; i++) {
    const n = Math.max(1, Math.ceil(L[i].distanceTo(L[i - 1]) / 0.08));
    for (let k = 1; k <= n; k++) P.push(L[i - 1].clone().lerp(L[i], k / n));
  }
  return new THREE.LatheGeometry(P, 40);
};
const CLOTH = '#b9aa97',
  WOOD = '#a57f56',
  DARK = '#1d1c1b',
  LINEN = '#e9e4da',
  WHITE = '#eeede9',
  FRONT = '#e6e2d8',
  STONE = '#cdc3b4',
  STEEL = '#8d8f90',
  CERAMIC = '#f3f3f1';
const B = (color, rough, ...b) => ({ g: block(...b), color, rough }),
  T = (color, rough, points, depth = 1) => ({ g: turned(points).scale(1, 1, depth), color, rough });
const leaf = (w) => [
  B(WHITE, 0.45, w, 2.03, 0.04, 0.003, 0, 1.02, 0),
  ...[-1, 1].flatMap((s) => [
    B(DARK, 0.4, 0.13, 0.018, 0.018, 0.006, w / 2 - 0.12, 1.05, s * 0.06),
    B(DARK, 0.4, 0.018, 0.018, 0.045, 0.004, w / 2 - 0.06, 1.05, s * 0.04),
  ]),
];
const four = (x, z) => [
  [-x, -z],
  [x, -z],
  [-x, z],
  [x, z],
];
/** name -> parts(layout item) { g, color, rough, glow }. slots: [colour, roughness] for each material name in the file.
 *  solid: a radius for collisions instead of the bounding box. flat: no collision. light: a lamp, position and strength */
export const PIECES = {
  sofa: {
    slots: { fabric: [CLOTH, 0.95], metal: [DARK, 0.45] },
    parts: () => [
      B(CLOTH, 0.95, 1.96, 0.2, 0.84, 0.05, 0, 0.22, 0),
      ...[-1, 1].flatMap((s) => [
        B(CLOTH, 0.95, 0.85, 0.16, 0.66, 0.06, s * 0.43, 0.39, 0.08),
        B(CLOTH, 0.95, 0.85, 0.4, 0.17, 0.07, s * 0.43, 0.66, -0.23),
        B(CLOTH, 0.95, 0.15, 0.34, 0.9, 0.06, s * 0.925, 0.42, 0),
      ]),
      B(CLOTH, 0.95, 1.9, 0.56, 0.14, 0.06, 0, 0.47, -0.38),
      ...four(0.9, 0.36).map(([x, z]) => B(DARK, 0.45, 0.035, 0.13, 0.035, 0.005, x, 0.065, z)),
    ],
  },
  bed: {
    slots: { wood: [WOOD, 0.55], sheet: [LINEN, 0.95], duvet: ['#ddd6c9', 0.95], pillow: ['#f0ede6', 0.95], metal: [DARK, 0.45] },
    parts: () => [
      B(WOOD, 0.55, 1.66, 0.22, 2.04, 0.02, 0, 0.21, 0),
      B(WOOD, 0.55, 1.7, 1, 0.07, 0.01, 0, 0.5, -1.05),
      B(LINEN, 0.95, 1.6, 0.22, 2, 0.08, 0, 0.43, 0),
      B('#ddd6c9', 0.95, 1.7, 0.16, 1.45, 0.06, 0, 0.5, 0.29),
      ...[-0.4, 0.4].map((x) => B('#f0ede6', 0.95, 0.66, 0.14, 0.42, 0.065, x, 0.6, -0.72)),
      ...[-0.75, 0.75].map((x) => B(DARK, 0.45, 0.06, 0.11, 0.06, 0.005, x, 0.055, 0.9)),
    ],
  },
  table: {
    solid: 0.45,
    slots: { wood: [WOOD, 0.5], metal: [DARK, 0.45] },
    parts: () => [
      T(WOOD, 0.5, [
        [0, 0.712],
        [0.44, 0.712],
        [0.45, 0.724],
        [0.45, 0.735],
        [0.444, 0.74],
        [0, 0.74],
      ]),
      T(DARK, 0.45, [
        [0, 0],
        [0.24, 0],
        [0.24, 0.012],
        [0.06, 0.05],
        [0.035, 0.14],
        [0.035, 0.64],
        [0.09, 0.71],
        [0, 0.71],
      ]),
    ],
  },
  chair: {
    slots: { wood: [WOOD, 0.5], fabric: [CLOTH, 0.95] },
    parts: () => [
      B(CLOTH, 0.95, 0.44, 0.05, 0.43, 0.02, 0, 0.455, 0.015),
      B(WOOD, 0.5, 0.38, 0.17, 0.018, 0.006, 0, 0.73, -0.212),
      ...four(0.19, 0.2).map(([x, z]) => B(WOOD, 0.5, 0.028, z < 0 ? 0.82 : 0.44, 0.028, 0.012, x, z < 0 ? 0.41 : 0.22, z)),
    ],
  },
  kitchen: {
    parts: () => [
      B(DARK, 0.8, 2.38, 0.1, 0.5, 0.003, 0, 0.05, -0.04),
      B(FRONT, 0.6, 2.4, 0.76, 0.55, 0.003, 0, 0.48, -0.025),
      ...[-0.9, -0.3, 0.3, 0.9].map((x) => B(FRONT, 0.45, 0.597, 0.74, 0.02, 0.003, x, 0.47, 0.265)),
      B(DARK, 0.7, 2.39, 0.02, 0.01, 0.002, 0, 0.868, 0.252), // finger groove of the handleless fronts
      B(STONE, 0.35, 2.4, 0.02, 0.6, 0.003, 0, 0.89, 0),
      B(STEEL, 0.35, 0.5, 0.004, 0.4, 0.002, 0.6, 0.901, 0.02),
      B(DARK, 0.25, 0.44, 0.003, 0.34, 0.001, 0.6, 0.9035, 0.02),
      B(STEEL, 0.3, 0.025, 0.26, 0.025, 0.012, 0.6, 1.03, -0.23),
      B(STEEL, 0.3, 0.022, 0.022, 0.2, 0.01, 0.6, 1.15, -0.14),
      B(DARK, 0.2, 0.58, 0.005, 0.5, 0.002, -0.5, 0.9025, 0),
    ],
  },
  entrance: {
    parts: () => [
      B(WHITE, 0.45, 0.06, 2.11, 0.03, 0.003, -0.46, 1.055, 0),
      B(WHITE, 0.45, 0.06, 2.11, 0.03, 0.003, 0.46, 1.055, 0),
      B(WHITE, 0.45, 0.98, 0.06, 0.03, 0.003, 0, 2.11, 0),
      B('#8b8880', 0.5, 0.86, 2.06, 0.02, 0.003, 0, 1.045, 0),
      B(DARK, 0.4, 0.13, 0.018, 0.018, 0.006, 0.31, 1.05, 0.05),
      B(DARK, 0.4, 0.018, 0.018, 0.045, 0.004, 0.37, 1.05, 0.03),
    ],
  },
  leafBed: { parts: () => leaf(0.84) },
  leafBath: { parts: () => leaf(0.74) },
  basin: {
    parts: () => [
      B(CERAMIC, 0.25, 0.5, 0.14, 0.42, 0.03, 0, 0.8, 0),
      B('#c9c9c6', 0.3, 0.38, 0.004, 0.26, 0.002, 0, 0.871, 0.03),
      B(STEEL, 0.3, 0.025, 0.14, 0.025, 0.012, 0, 0.93, -0.15),
      B(STEEL, 0.3, 0.02, 0.02, 0.13, 0.009, 0, 0.99, -0.1),
      B(WHITE, 0.5, 0.46, 0.42, 0.38, 0.004, 0, 0.52, -0.02),
    ],
  },
  wc: {
    parts: () => [
      {
        g: turned([
          [0, 0.08],
          [0.09, 0.08],
          [0.13, 0.16],
          [0.17, 0.34],
          [0.175, 0.4],
          [0, 0.4],
        ]).scale(1, 1, 1.45),
        color: CERAMIC,
        rough: 0.25,
      },
      {
        g: turned([
          [0, 0.405],
          [0.18, 0.405],
          [0.183, 0.42],
          [0.175, 0.43],
          [0, 0.432],
        ]).scale(1, 1, 1.42),
        color: CERAMIC,
        rough: 0.3,
      },
      B(CERAMIC, 0.3, 0.3, 0.3, 0.12, 0.04, 0, 0.25, -0.21),
    ],
  },
  flush: { flat: true, parts: () => [B(STEEL, 0.35, 0.24, 0.16, 0.01, 0.003, 0, 1.0, 0)] },
  shower: {
    flat: true,
    parts: () => [
      B('#dcdad5', 0.5, 0.9, 0.025, 1.65, 0.006, 0, 0.0125, 0),
      B(STEEL, 0.3, 0.12, 0.005, 0.12, 0.002, 0, 0.027, 0),
      B(STEEL, 0.3, 0.02, 1.1, 0.02, 0.009, 0.42, 1.6, 0),
      B(STEEL, 0.3, 0.3, 0.02, 0.02, 0.009, 0.28, 2.14, 0),
      {
        g: turned([
          [0, 2.1],
          [0.1, 2.1],
          [0.1, 2.115],
          [0, 2.125],
        ]),
        color: STEEL,
        rough: 0.3,
      },
    ],
  },
  bathlamp: {
    flat: true,
    light: [0, 2.2, 0, 5],
    parts: () => [
      {
        g: turned([
          [0, 2.35],
          [0.14, 2.35],
          [0.15, 2.36],
          [0.15, 2.4],
        ]),
        color: '#fff3e2',
        rough: 0.8,
        glow: 1,
      },
    ],
  },
  // made to measure from the openings (plan.js, FITTINGS)
  window: {
    flat: true,
    parts: ({ w, y0, y1 }) => {
      const f = 0.06,
        h = y1 - y0,
        n = Math.ceil(w / 1.3), // A: number of leaves
        x = Array.from({ length: n + 1 }, (_, i) => -w / 2 + f / 2 + ((w - f) * i) / n);
      return [
        ...x.map((c) => B(WHITE, 0.5, f, h, 0.07, 0.004, c, y0 + h / 2, 0)),
        B(WHITE, 0.5, w, f, 0.066, 0.004, 0, y0 + f / 2, 0),
        B(WHITE, 0.5, w, f, 0.066, 0.004, 0, y1 - f / 2, 0),
      ];
    },
  },
  lining: {
    flat: true,
    parts: ({ w, y1, t }) =>
      [-1, 1].flatMap((s) =>
        [-1, 1]
          .map((q) => B(WHITE, 0.45, 0.06, y1 + 0.06, 0.012, 0.003, q * (w / 2 + 0.03), (y1 + 0.06) / 2, s * (t / 2 + 0.006)))
          .concat(B(WHITE, 0.45, w, 0.06, 0.012, 0.003, 0, y1 + 0.03, s * (t / 2 + 0.006))),
      ),
  },
};
