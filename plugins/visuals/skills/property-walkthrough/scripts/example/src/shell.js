// The empty property. Every flat face gets its own chart in one light map, so light never bleeds from one wall to the next.
import * as THREE from 'three';
import { H, WALLS, WALL_ID, OPENINGS, ROOMS, NEVER, CEILING, stretches } from './plan.js';

export const ATLAS_W = 1024;

/** is this point inside a wall? Such texels get no rays: the wall is hollow and open at the top, so they would see the sky. The filter fills them */
export const buried = ([x, y, z], e = 0) =>
  Object.entries(WALLS).some(
    ([id, [x0, x1, z0, z1]]) =>
      x > x0 - e &&
      x < x1 + e &&
      z > z0 - e &&
      z < z1 + e &&
      !OPENINGS.some((q) => {
        const a = x1 - x0 > z1 - z0 ? x : z;
        return q.wall === id && a > q.a + e && a < q.b - e && y > q.y0 + (q.y0 && e) && y < q.y1 - e;
      }),
  );

/** density: light map texels per metre. 40 to 60 is enough, because crisp sun edges come from a real-time shadow map */
export function buildShell(density = 40) {
  const faces = [],
    up = [0, 1, 0];
  /** origin, unit axes u and v (the normal is u x v), size, wall that hides it in the cutaway, holes [u0, u1, v0, v1] */
  const face = (mat, o, u, v, w, h, wall, holes = [], within) => faces.push({ mat, o, u, v, w, h, wall, holes, within }); // within: parts of the face outside this box (behind other walls, over a lowered ceiling) take the light of its edge
  const holesOf = (wall, flip) =>
    OPENINGS.filter((q) => q.wall === wall).map((q) => {
      const [a, b] = flip(q);
      return [Math.min(a, b), Math.max(a, b), q.y0, q.y1];
    });

  for (const r of ROOMS) {
    const [x0, x1] = r.x,
      [z0, z1] = r.z,
      w = x1 - x0,
      d = z1 - z0,
      paint = 'paint:' + r.paint;
    face(r.floor ?? 'floor', [x0, 0, z1], [1, 0, 0], [0, 0, -1], w, d, NEVER);
    face('ceiling', [x0, r.h ?? H, z0], [1, 0, 0], [0, 0, 1], w, d, CEILING);
    // a side can have several walls behind it (thin inner, thick outer): each gets its own piece of face, because each has its own height in the cutaway
    const walls = (s) => [].concat(r.sides[s]),
      span = (k, s) => ('ns'.includes(s) ? WALLS[k].slice(0, 2) : WALLS[k].slice(2, 4)),
      from = { n: x0, s: x0, w: z0, e: z0 },
      to = { n: x1, s: x1, w: z1, e: z1 };
    // walls reach half way behind an inner wall at their end: when that one is cut low from above, there would be a slit
    const more = (side, at, over) => {
      const k = walls(side).find((q) => span(q, side)[0] <= at && span(q, side)[1] >= at),
        [p0, p1] = 'we'.includes(side) ? WALLS[k].slice(0, 2) : WALLS[k].slice(2, 4);
      if (WALLS[k][4]) return Math.max(0, Math.min(p1 - p0, over)); // an outer wall can go down in front of an inner one too: close its end
      return p1 - p0 > 0.3 || OPENINGS.some((o) => o.wall === k && at > o.a - 0.05 && at < o.b + 0.05) ? 0 : (p1 - p0) / 2;
    };
    for (const s of 'nswe') {
      const ends = 'ns'.includes(s) ? ['w', 'e'] : ['n', 's'],
        c = s === 'n' || s === 'w' ? 0.01 : -0.01,
        near = { n: z0, s: z1, w: x0, e: x1 }[s] + c;
      for (const k of walls(s)) {
        const [p, q] = span(k, s),
          a = p <= from[s] + 1e-6 ? from[s] - more(ends[0], near, from[s] - p) : p,
          b = q >= to[s] - 1e-6 ? to[s] + more(ends[1], near, q - to[s]) : q,
          back = s === 's' || s === 'w', // u runs against the axis
          put = (mat, off, y, h, a, b, holes) => {
            const o = { n: [a, y, z0 + off], s: [b, y, z1 - off], w: [x0 + off, y, b], e: [x1 - off, y, a] }[s],
              u = { n: [1, 0, 0], s: [-1, 0, 0], w: [0, 0, -1], e: [0, 0, 1] }[s];
            face(mat, o, u, up, b - a, h, WALL_ID.indexOf(k), holes, [
              [x0, x1],
              [0, r.h ?? H],
              [z0, z1],
            ]);
          };
        const holes = holesOf(k, (o) => (back ? [b - o.a, b - o.b] : [o.a - a, o.b - a]));
        put(r.feature?.[s] ? 'paint:' + r.feature[s] : paint, 0, 0, H, a, b, holes);
        if (r.floor !== 'tile')
          for (const [m, n] of stretches(k).alongX === 'ns'.includes(s) ? stretches(k, true).list : [span(k, s)])
            if (Math.min(n, to[s]) - Math.max(m, from[s]) > 0.03) put('trim', 0.012, 0, 0.07, Math.max(m, from[s]), Math.min(n, to[s]), []); // skirting
      }
    }
  }
  for (const q of OPENINGS) {
    // the four sides of each hole
    const [x0, x1, z0, z1] = WALLS[q.wall],
      id = WALL_ID.indexOf(q.wall),
      h = q.y1 - q.y0,
      m = 'trim';
    if (x1 - x0 > z1 - z0) {
      const t = z1 - z0,
        w = q.b - q.a;
      face(m, [q.a, q.y0, z1], [0, 0, -1], up, t, h, id);
      face(m, [q.b, q.y0, z0], [0, 0, 1], up, t, h, id);
      face(m, [q.a, q.y1, z0], [1, 0, 0], [0, 0, 1], w, t, id);
      face(q.y0 ? m : 'floor', [q.a, q.y0, z1], [1, 0, 0], [0, 0, -1], w, t, q.y0 ? id : NEVER);
    } else {
      const t = x1 - x0,
        w = q.b - q.a;
      face(m, [x0, q.y0, q.a], [1, 0, 0], up, t, h, id);
      face(m, [x1, q.y0, q.b], [-1, 0, 0], up, t, h, id);
      face(m, [x0, q.y1, q.a], [1, 0, 0], [0, 0, 1], t, w, id);
      face(q.y0 ? m : 'floor', [x0, q.y0, q.b], [1, 0, 0], [0, 0, -1], t, w, q.y0 ? id : NEVER);
    }
  }
  // outdoor sides, and the ends of outer walls that stand free: an L has them at every corner
  const inside = (x, z) => [...Object.values(WALLS), ...ROOMS.map((r) => [...r.x, ...r.z])].some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
  for (const [k, [x0, x1, z0, z1, n]] of Object.entries(WALLS)) {
    if (!n) continue;
    const mx = (x0 + x1) / 2,
      mz = (z0 + z1) / 2;
    for (const [dx, dz] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ]) {
      const main = dx === n[0] && dz === n[1];
      if (!main && ((dx === -n[0] && dz === -n[1]) || inside(dx ? (dx > 0 ? x1 : x0) + dx * 0.01 : mx, dz ? (dz > 0 ? z1 : z0) + dz * 0.01 : mz)))
        continue;
      const [o, u, w, at] =
        dz > 0
          ? [[x0, 0, z1], [1, 0, 0], x1 - x0, (c) => c - x0]
          : dz < 0
            ? [[x1, 0, z0], [-1, 0, 0], x1 - x0, (c) => x1 - c]
            : dx > 0
              ? [[x1, 0, z1], [0, 0, -1], z1 - z0, (c) => z1 - c]
              : [[x0, 0, z0], [0, 0, 1], z1 - z0, (c) => c - z0];
      face('outside', o, u, up, w, H, WALL_ID.indexOf(k), main ? holesOf(k, (q) => [at(q.a), at(q.b)]) : []);
    }
  }

  // pack the charts in shelves. The first and the last texel of a chart sit exactly on its edges, so neighbours need no gutter
  for (const f of faces) {
    f.cw = Math.max(2, Math.ceil(f.w * density) + 1);
    f.ch = Math.max(2, Math.ceil(f.h * density) + 1);
  }
  let x = 0,
    y = 0,
    shelf = 0;
  for (const f of [...faces].sort((a, b) => b.ch - a.ch)) {
    if (x + f.cw > ATLAS_W) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    f.cx = x;
    f.cy = y;
    x += f.cw;
    shelf = Math.max(shelf, f.ch);
  }
  const atlasH = y + shelf,
    pos = new Float32Array(ATLAS_W * atlasH * 4),
    nrm = new Float32Array(ATLAS_W * atlasH * 4),
    by = {};

  faces.forEach((f, id) => {
    const { o, u, v, w, h } = f,
      n = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).toArray(),
      at = (s, t) => [0, 1, 2].map((i) => o[i] + u[i] * s + v[i] * t);
    for (let j = 0; j < f.ch; j++)
      for (let i = 0; i < f.cw; i++) {
        const s = Math.min(w - 0.005, Math.max(0.005, (i / (f.cw - 1)) * w)),
          t = Math.min(h - 0.005, Math.max(0.005, (j / (f.ch - 1)) * h)),
          k = ((f.cy + j) * ATLAS_W + f.cx + i) * 4,
          p = at(s, t).map((c, q) => (f.within && !n[q] ? Math.min(f.within[q][1] - 0.005, Math.max(f.within[q][0] + 0.005, c)) : c)); // 5 mm in: on the edge itself the ray would start inside the next wall
        pos.set([...p, buried(p.map((c, q) => c + n[q] * 0.002)) ? 0 : 1], k);
        nrm.set([...n, id + 1], k); // w of the normal: which chart. The noise filter must not cross it
      }
    const g = (by[f.mat] ||= { p: [], n: [], uv: [], lm: [], wid: [], ix: [] }),
      cuts = (max, a, b) => [...new Set([0, max, ...f.holes.flatMap((q) => [q[a], q[b]]).filter((c) => c > 0 && c < max)])].sort((p, q) => p - q);
    const S = cuts(w, 0, 1),
      T = cuts(h, 2, 3),
      b = g.p.length / 3;
    for (const t of T)
      for (const s of S) {
        g.p.push(...at(s, t));
        g.n.push(...n);
        g.uv.push(s, t);
        g.lm.push(f.cx + 0.5 + (s / w) * (f.cw - 1), f.cy + 0.5 + (t / h) * (f.ch - 1));
        g.wid.push(f.wall);
      }
    for (let j = 0; j < T.length - 1; j++)
      for (let i = 0; i < S.length - 1; i++) {
        const s = (S[i] + S[i + 1]) / 2,
          t = (T[j] + T[j + 1]) / 2;
        if (f.holes.some((q) => s > q[0] && s < q[1] && t > q[2] && t < q[3])) continue;
        const a = b + j * S.length + i,
          c = a + S.length;
        g.ix.push(a, a + 1, c + 1, a, c + 1, c);
      }
  });
  const geos = Object.fromEntries(
    Object.entries(by).map(([k, g]) => {
      const q = new THREE.BufferGeometry(),
        set = (name, a, size) => q.setAttribute(name, new THREE.Float32BufferAttribute(a, size));
      set('position', g.p, 3);
      set('normal', g.n, 3);
      set('uv', g.uv, 2);
      set('lm', g.lm, 2);
      set('wid', g.wid, 1);
      q.setIndex(g.ix);
      return [k, q];
    }),
  );
  return { geos, pos, nrm, atlasH };
}
