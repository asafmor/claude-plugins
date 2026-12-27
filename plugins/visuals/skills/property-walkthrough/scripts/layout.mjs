// Is this furniture layout possible, and would anybody want to live in it?
//   node layout.mjs PLAN.js [OUT.svg]        exit code 1 when something is wrong
//   node layout.mjs --self-test
// PLAN.js exports WALLS, OPENINGS, LAYOUT, SIZE and ROUTES as in example/src/plan.js.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const G = 0.04; // grid of the route search, metres
/** a turned box or a circle on the floor */
export const footprint = (i, s) => ({
  k: i.k,
  x: i.x,
  z: i.z,
  hx: s.r ?? s.w / 2,
  hz: s.r ?? s.d / 2,
  c: Math.cos(i.r || 0),
  s: Math.sin(i.r || 0),
  round: !!s.r,
  ...s,
  r: undefined,
});
/** distance from a point to a footprint, negative inside */
export function dist(b, x, z) {
  const dx = x - b.x,
    dz = z - b.z;
  if (b.round) return Math.hypot(dx, dz) - b.hx;
  const lx = Math.abs(dx * b.c - dz * b.s) - b.hx,
    lz = Math.abs(dx * b.s + dz * b.c) - b.hz;
  return Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(0, Math.max(lx, lz));
}
function outline(b) {
  if (b.round) return Array.from({ length: 32 }, (_, i) => [b.x + b.hx * Math.cos((i * Math.PI) / 16), b.z + b.hx * Math.sin((i * Math.PI) / 16)]);
  const c = [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([p, q]) => [b.x + p * b.hx * b.c + q * b.hz * b.s, b.z - p * b.hx * b.s + q * b.hz * b.c]);
  return c.flatMap(([x, z], i) =>
    Array.from({ length: 16 }, (_, t) => [x + ((c[(i + 1) % 4][0] - x) * t) / 16, z + ((c[(i + 1) % 4][1] - z) * t) / 16]),
  );
}
/** clear distance between two footprints, negative when they overlap */
export const gap = (a, b) =>
  Math.min(dist(a, b.x, b.z), dist(b, a.x, a.z), ...outline(a).map((p) => dist(b, ...p)), ...outline(b).map((p) => dist(a, ...p)));

/** walls without their doorways. A glazed opening counts as closed: give it to ROUTES with a point in front of it */
export function wallBoxes(WALLS, OPENINGS) {
  return Object.entries(WALLS).flatMap(([id, [x0, x1, z0, z1]]) => {
    const alongX = x1 - x0 > z1 - z0,
      end = alongX ? x1 : z1,
      out = [];
    let at = alongX ? x0 : z0;
    for (const o of [...OPENINGS.filter((q) => q.wall === id && !q.y0 && !q.glass).sort((p, q) => p.a - q.a), { a: end, b: end }]) {
      if (o.a > at) out.push([at, o.a]);
      at = o.b;
    }
    return out
      .map(([a, b]) => (alongX ? [a, b, z0, z1] : [x0, x1, a, b]))
      .map(([a, b, c, d]) => ({ k: 'wall ' + id, x: (a + b) / 2, z: (c + d) / 2, hx: (b - a) / 2, hz: (d - c) / 2, c: 1, s: 0 }));
  });
}

/** widest circle that can roll from one point to another: a flood fill over all places where it fits, and a search for the largest that arrives */
export function width(solid, from, to, [x0, x1, z0, z1]) {
  const nx = Math.ceil((x1 - x0) / G),
    nz = Math.ceil((z1 - z0) / G),
    F = new Float32Array(nx * nz),
    cell = ([x, z]) => Math.floor((z - z0) / G) * nx + Math.floor((x - x0) / G);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) F[j * nx + i] = Math.min(...solid.map((b) => dist(b, x0 + (i + 0.5) * G, z0 + (j + 0.5) * G)));
  const arrives = (r) => {
    const q = [cell(from)],
      seen = new Uint8Array(nx * nz),
      goal = cell(to);
    if (F[q[0]] < r) return false;
    seen[q[0]] = 1;
    while (q.length) {
      const k = q.pop(),
        i = k % nx;
      if (k === goal) return true;
      for (const m of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx])
        if (m >= 0 && m < F.length && !seen[m] && F[m] >= r) {
          seen[m] = 1;
          q.push(m);
        }
    }
    return false;
  };
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 8; i++) {
    const m = (lo + hi) / 2;
    arrives(m) ? (lo = m) : (hi = m);
  }
  return 2 * lo;
}
/** free depth in a direction (1 in front, -1 behind), over the width of the piece */
export function free(b, others, side, max = 4) {
  let m = max;
  for (const u of [-0.8, 0, 0.8])
    for (let t = 0.02; t < m; t += 0.02) {
      const lx = u * b.hx,
        lz = side * (b.hz + t);
      if (others.some((o) => dist(o, b.x + lx * b.c + lz * b.s, b.z - lx * b.s + lz * b.c) < 0)) m = t;
    }
  return m;
}

export function check({ WALLS, OPENINGS, LAYOUT, SIZE, ROUTES = [] }) {
  const bad = [],
    notes = [],
    walls = wallBoxes(WALLS, OPENINGS),
    V = Object.values(WALLS),
    room = [Math.min(...V.map((w) => w[0])), Math.max(...V.map((w) => w[1])), Math.min(...V.map((w) => w[2])), Math.max(...V.map((w) => w[3]))];
  for (const i of LAYOUT) if (!SIZE[i.k]) bad.push(i.k + ' has no SIZE');
  const all = LAYOUT.filter((i) => SIZE[i.k] && !SIZE[i.k].flat).map((i) => footprint(i, SIZE[i.k])),
    name = (b) => b.k + ' at ' + b.x + ',' + b.z;
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1))
      if (!(a.pull !== b.pull && (a.under || b.under)) && gap(a, b) < -0.02)
        bad.push(name(a) + ' overlaps ' + name(b) + ' by ' + (-gap(a, b)).toFixed(2));
    for (const w of walls) if (gap(a, w) < -0.02) bad.push(name(a) + ' is ' + (-gap(a, w)).toFixed(2) + ' into ' + w.k);
    const rest = [...all.filter((b) => b !== a), ...walls];
    if (a.seat) {
      const f = free(a, walls, 1);
      notes.push(name(a) + ': wall ' + (f >= 4 ? 'over 4' : f.toFixed(2)) + ' m in front');
      if (f < 1) bad.push(name(a) + ' faces a wall ' + f.toFixed(2) + ' m away');
      const s = free(a, a.pull ? rest.filter((b) => !b.under) : rest, 1); // at a dining table the legs go under it
      if (s < 0.3) bad.push(name(a) + ': only ' + s.toFixed(2) + ' m for legs');
    }
    if (a.pull) {
      const p = free(a, rest, -1);
      notes.push(name(a) + ': slides back ' + p.toFixed(2) + ' m');
      if (p < 0.45) bad.push(name(a) + ' slides back only ' + p.toFixed(2) + ' m');
    }
  });
  for (const r of ROUTES) {
    const w = width([...walls, ...all], r.from, r.to, room);
    notes.push(r.name + ': ' + (w ? w.toFixed(2) + ' m wide' : 'closed'));
    if (w < r.min) bad.push(r.name + ': ' + w.toFixed(2) + ' m, needs ' + r.min);
  }
  return { bad, notes, all, walls, room };
}

export function svg({ all, walls, room: [x0, x1, z0, z1] }, LAYOUT, SIZE, OPENINGS, WALLS) {
  const S = 120,
    T = ([x, z]) => ((x - x0) * S).toFixed(1) + ',' + ((z - z0) * S).toFixed(1),
    poly = (b, fill) => '<polygon points="' + outline(b).map(T).join(' ') + '" fill="' + fill + '" stroke="#222"/>';
  const rugs = LAYOUT.filter((i) => SIZE[i.k]?.flat).map((i) => poly(footprint(i, SIZE[i.k]), '#efe6da')),
    front = (b) =>
      '<path d="M' + T([b.x, b.z]) + 'L' + T([b.x + b.s * (b.hz + 0.15), b.z + b.c * (b.hz + 0.15)]) + '" stroke="#d00" stroke-width="3"/>';
  const glass = OPENINGS.filter((o) => o.glass).map((o) => {
    const [a, b, c, d] = WALLS[o.wall],
      X = b - a > d - c;
    return poly(
      X
        ? { x: (o.a + o.b) / 2, z: (c + d) / 2, hx: (o.b - o.a) / 2, hz: 0.04, c: 1, s: 0 }
        : { x: (a + b) / 2, z: (o.a + o.b) / 2, hx: 0.04, hz: (o.b - o.a) / 2, c: 1, s: 0 },
      '#8cf',
    );
  });
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    (x1 - x0) * S +
    '" height="' +
    (z1 - z0) * S +
    '"><rect width="100%" height="100%" fill="#fff"/>' +
    walls.map((w) => poly(w, '#555')).join('') +
    glass.join('') +
    rugs.join('') +
    all
      .map(
        (b) =>
          poly(b, '#ddd') +
          (b.round ? '' : front(b)) +
          '<text x="' +
          T([b.x, b.z]).split(',')[0] +
          '" y="' +
          T([b.x, b.z]).split(',')[1] +
          '" font-size="13" font-family="sans-serif" text-anchor="middle">' +
          b.k +
          '</text>',
      )
      .join('') +
    '</svg>'
  );
}

function selfTest() {
  const box = { a: [-0.1, 0, 0, 4, [-1, 0]], b: [4, 4.1, 0, 4, [1, 0]], c: [0, 4, -0.1, 0, [0, -1]], d: [0, 4, 4, 4.1, [0, 1]] },
    SIZE = { t: { w: 1, d: 1 }, dining: { r: 0.45, under: true }, chair: { w: 0.5, d: 0.5, seat: true, pull: true } };
  const run = (LAYOUT, ROUTES) => check({ WALLS: box, OPENINGS: [], LAYOUT, SIZE, ROUTES }),
    ok = (v, m) => {
      if (!v) throw new Error('self-test: ' + m);
    };
  ok(run([{ k: 't', x: 2, z: 2 }]).bad.length === 0, 'a free table is fine');
  ok(
    /overlaps/.test(
      run([
        { k: 't', x: 2, z: 2 },
        { k: 't', x: 2.8, z: 2.8, r: 0.7 },
      ]).bad[0],
    ),
    'overlap',
  );
  ok(/into wall/.test(run([{ k: 't', x: 0.4, z: 2 }]).bad[0]), 'into wall');
  ok(/faces a wall/.test(run([{ k: 'chair', x: 2, z: 3.4 }]).bad.join()), 'faces a wall');
  ok(/slides back/.test(run([{ k: 'chair', x: 2, z: 0.4 }]).bad.join()), 'no room behind');
  ok(
    run([
      { k: 'dining', x: 2, z: 2 },
      { k: 'chair', x: 2, z: 1.4 },
    ]).bad.length === 0,
    'a chair at its table is fine',
  );
  const w = width([...wallBoxes(box, []), footprint({ k: 't', x: 2, z: 2 }, { w: 2.4, d: 1 })], [2, 0.5], [2, 3.5], [0, 4, 0, 4]);
  ok(Math.abs(w - 0.8) < 0.06, 'passage of 0.8 m, got ' + w);
  console.log('self-test ok');
}

if (process.argv[2] === '--self-test') selfTest();
else if (process.argv[2]) {
  const P = await import(pathToFileURL(process.argv[2])),
    R = check(P);
  console.log(R.notes.join('\n'));
  if (process.argv[3]) writeFileSync(process.argv[3], svg(R, P.LAYOUT, P.SIZE, P.OPENINGS, P.WALLS));
  console.log(
    R.bad.length
      ? '\nWRONG:\n' + R.bad.join('\n')
      : '\nnothing wrong found. Now look at the picture: numbers do not notice a chair with its back to the room',
  );
  process.exitCode = R.bad.length ? 1 : 0;
}
