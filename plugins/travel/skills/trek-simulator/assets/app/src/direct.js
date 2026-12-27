import { MathUtils } from 'three';
import { TREK, WORLD, dist, alt, dm } from './config.js';
/**
 * Plans the film: looks for places along the route with a good picture (relief behind the hiker, water, side light, a free line of sight) and turns them into a shot list for film.js.
 * Print the list with `npm run shots`, change what looks weak and put it under `film:` in trek.yaml; that list is then used instead.
 * Headings here are [sin a, cos a] in x, z: 0 is south, 90 degrees is east.
 */
const D = Math.PI / 180,
  { smoothstep: ss, clamp } = MathUtils,
  r1 = n => Math.round(n * 10) / 10;

/** J: journey; H(x, z): height of the overview map; lakes, places: from the data build; sun(date): direction; crowd(x, z, r): trees around a point; roof(x, z): top of the building there */
export function direct({ J, H, lakes, places, sun, crowd, roof }) {
  const water = lakes.filter(l => l.a > 3000).slice(0, 250),
    shots = [],
    at = (l, s) => {
      const i = clamp(Math.round(s / l.step), 0, l.n - 1);
      return [l.x[i], l.y[i], l.z[i], l.t[i]];
    };
  /** worth of the picture from an eye at x, y, z along heading a; edge: how high the frame reaches, in degrees above the horizon */
  const view = (x, y, z, a, S, edge = 22) => {
    let v = 0;
    for (const o of [-16, -5, 5, 16]) {
      const dx = Math.sin(a + o * D),
        dz = Math.cos(a + o * D);
      let top = -9,
        layers = 0,
        sky = y,
        close = -9;
      for (let t = 60; t < 24000; t *= 1.22) {
        const e = (H(x + dx * t, z + dz * t) - y) / t;
        if (e > top) {
          top = e;
          sky = y + e * t;
          if (t > 700) layers++;
          else close = e;
        }
      }
      const el = Math.atan(top) / D;
      v +=
        (ss(el, 0.5, 10) -
          1.6 * ss(el, edge - 4, edge + 6) +
          0.09 * Math.min(9, layers) +
          0.9 * ss((sky - y) / (WORLD.top - y), 0.2, 0.8) -
          0.8 * ss(Math.atan(close) / D, -5, 8)) /
        4; // big mountains count most, a slope in front of the lens spoils it
    }
    let w = 0;
    for (const l of water) {
      const dx = l.x - x,
        dz = l.z - z,
        d = Math.max(30, Math.hypot(dx, dz) - l.rad);
      if (d > 7000 || y < l.y) continue;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - a), Math.cos(Math.atan2(dx, dz) - a)));
      if (off > 0.42 || [0.3, 0.55, 0.8].some(u => H(x + dx * u, z + dz * u) > y + (l.y - y) * u + 4)) continue;
      w = Math.max(w, clamp((l.rad / d) * 1.6, 0, 1) * clamp(((y - l.y) / d) * 14, 0.15, 1));
    }
    const c = Math.sin(a) * S.x + Math.cos(a) * S.z; // 1: straight into the sun
    return v + 0.6 * w + (S.y < 0.05 ? -2 : 0.55 * (1 - 1.1 * Math.abs(c + 0.4)));
  };
  /** what stands between a camera on heading a, el up, r away, and the hiker */
  const blocked = (p, a, el, r) => {
    const h = Math.cos(el) * r;
    let bad = 0;
    for (const u of [0.3, 0.6, 1])
      bad = Math.max(bad, (H(p[0] + Math.sin(a) * h * u, p[2] + Math.cos(a) * h * u) + r * 0.05 * u - p[1] - Math.sin(el) * r * u) / r);
    if (r < 100)
      for (let u = 0.15; u < 1.3; u += 0.1)
        for (const o of [-0.25, 0, 0.25])
          if (roof(p[0] + Math.sin(a + o) * h * u, p[2] + Math.cos(a + o) * h * u) > p[1] + Math.sin(el) * r * u - 1) bad = Math.max(bad, 0.5);
    return Math.max(0, bad);
  };
  const S = c => sun(J.date(c)),
    days = J.days.map(l => J.legs.filter(q => q.trek && q.day === l.day).sort((a, b) => b.len - a.len)[0]),
    title = days.map(l => ({
      l,
      cap: [
        l.title,
        `${dm(J.date(l.t0))}. ${l.frm} to ${l.to}, ${dist(J.legs.filter(q => q.trek && q.day === l.day).reduce((s, q) => s + q.km, 0))}`,
      ],
    })),
    named = places.filter(p => p.k === 'pass' || p.k === 'spot');
  let pano = { v: -9 },
    turn = 1,
    last = 0;
  const plan = title.map(({ l, cap }) => {
    const n = clamp(Math.round(l.len / 160), 12, 70),
      top = l.y.reduce((b, y, i) => (y > l.y[b] ? i : b), 0) * l.step,
      all = [];
    for (let i = 1; i < n; i++) {
      const s = (i / n) * l.len,
        p = at(l, s),
        sn = S(p[3]),
        extra = (Math.abs(s - top) < 200 ? 0.3 : 0) + (named.some(q => Math.hypot(q.x - p[0], q.z - p[2]) < 160) ? 0.35 : 0),
        wood = crowd(p[0], p[2], 24);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2,
          fresh = 0.2 * Math.min(1, Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))) / 1.2);
        for (const [kind, r, el] of [
          ['near', 16, 9 * D],
          ['wide', 420, 9 * D],
          ['wide', 620, 14 * D],
          ['wide', 950, 19 * D],
        ]) {
          const C = [p[0] + Math.sin(a) * Math.cos(el) * r, p[1] + Math.sin(el) * r, p[2] + Math.cos(a) * Math.cos(el) * r];
          all.push({
            kind,
            s,
            a,
            r,
            el,
            p,
            v:
              view(...C, a + Math.PI, sn, 22 - el / D) +
              extra +
              fresh -
              5 * blocked(p, a, el, r) -
              (kind === 'near' ? Math.min(1.5, wood * 0.12) : 0),
          });
        }
        for (const up of [14, 90]) {
          const y = Math.max(p[1], H(p[0], p[2])) + up,
            t = view(p[0], y, p[2], a, S(Math.floor(p[3] / 1440) * 1440 + l0(l))) - (up < 50 ? Math.min(1, wood * 0.05) : 0);
          if (t > pano.v) pano = { v: t, l, s, a, p, y };
        }
      }
    }
    all.sort((a, b) => b.v - a.v);
    const one = all[0],
      two = all.find(q => q.kind !== one.kind && Math.abs(q.s - one.s) > l.len * 0.12) ?? null;
    last = one.a;
    return { l, cap, picks: [one, two].filter(Boolean) };
  });
  /** a bit after sunrise on the day of a leg, in minutes of that day */
  function l0(l) {
    l.dawn ??= (() => {
      const d = Math.floor(l.t0 / 1440) * 1440;
      for (let m = 180; m < 720; m += 10) if (S(d + m).y > 0.17) return m;
      return 720;
    })();
    return l.dawn;
  }
  {
    // opening: a slow flight over the best view of the whole route, early in the morning
    const { l, s, a, p, y } = pano,
      dx = Math.sin(a),
      dz = Math.cos(a),
      y1 = u => Math.round(Math.max(y, H(p[0] + dx * u, p[2] + dz * u) + 14, H(p[0] + dx * (u + 60), p[2] + dz * (u + 60)) + 10));
    shots.push({
      d: 8,
      leg: l.id,
      s: [Math.round(s), Math.round(s)],
      hour: [r1(l0(l) / 60), r1(l0(l) / 60 + 0.25)],
      fly: [
        [Math.round(p[0] - dx * 70), Math.round(p[2] - dz * 70), 'y' + (y1(-70) + 6)],
        [Math.round(p[0] + dx * 70), Math.round(p[2] + dz * 70), 'y' + y1(70)],
      ],
      look: [
        [Math.round(p[0] + dx * 1600), Math.round(p[2] + dz * 1600), 'y' + (y1(0) - 40)],
        [Math.round(p[0] + dx * 1700), Math.round(p[2] + dz * 1700), 'y' + (y1(0) - 40)],
      ],
      fov: 48,
      line: 0,
      title: 1,
    });
  }
  const ride = l => {
    if (!l || l.kind === 'walk') return;
    const v = { bus: 14, car: 14, train: 22, boat: 6, gondola: 5 }[l.kind],
      r = { bus: 34, car: 24, train: 80, boat: 60, gondola: 23 }[l.kind],
      d = 4.5;
    let b = { v: -9 };
    for (let i = 2; i < 14; i++) {
      const s = (i / 15) * l.len,
        p = at(l, s);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2,
          q = view(p[0], p[1] + r * 0.2, p[2], a + Math.PI, S(p[3]), 12) - 6 * blocked(p, a, 11 * D, r) - Math.min(1.5, crowd(p[0], p[2], 30) * 0.06);
        if (q > b.v) b = { v: q, s, a };
      }
    }
    const z = Math.round(b.a / D);
    shots.push({
      d,
      leg: l.id,
      s: [Math.round(b.s), Math.round(Math.min(l.len, b.s + v * d))],
      orb: { az: [z - 4, z + 5], el: [10, 12], r: [r, Math.round(r * 1.15)] },
      up: l.kind === 'gondola' ? -1.2 : 1.6,
      fov: 45,
      line: l.kind === 'gondola' ? 0 : 1,
      cap: [l.title, `${dm(J.date(l.t0))}. ${l.frm} to ${l.to}`],
    });
  };
  const first = J.legs.findIndex(l => l.trek),
    lastWalk = J.legs.findLastIndex(l => l.trek),
    few = plan.length > 7;
  ride(J.legs.slice(0, first).at(-1));
  // one evening at a hut with its windows lit
  let eve = { v: -9 };
  for (const l of J.legs) {
    if (!l.night) continue;
    const q = places.find(p => p.model && Math.hypot(p.x - l.x[l.n - 1], p.z - l.z[l.n - 1]) < 60 && (p.l ?? 0) > 0 && p.k !== 'camp');
    if (!q) continue;
    const day = Math.floor(l.t1 / 1440) * 1440;
    let set = null;
    for (let m = 1435; m > 720; m -= 5)
      if (S(day + m).y > -0.01) {
        set = m;
        break;
      }
    if (!set || set > 1390) continue;
    for (const o of [-50, -30, 30, 50]) {
      const a = Math.atan2(-Math.sin(q.a), Math.cos(q.a)) + o * D,
        r = q.l * 1.5 + 16,
        C = [q.x + Math.sin(a) * r, 0, q.z + Math.cos(a) * r],
        up = H(C[0], C[2]) - q.y,
        v =
          view(C[0], q.y + 6, C[2], a + Math.PI, { x: 0, y: 1, z: 0 }) -
          Math.abs(up) * 0.12 -
          Math.min(2, crowd((C[0] + q.x) / 2, (C[2] + q.z) / 2, r * 0.45) * 0.2);
      if (v > eve.v) eve = { v, l, q, C, a, set };
    }
  }
  plan.forEach(({ l, cap, picks }, i) => {
    const use = (few ? [picks.find(p => p.kind === (i & 1 ? 'near' : 'wide')) ?? picks[0]] : picks).sort((a, b) => a.s - b.s);
    for (const p of use) {
      const near = p.kind === 'near',
        d = near ? 5 : 6,
        z = Math.round(p.a / D),
        go = near ? 1.45 * d : Math.min(420, l.len * 0.05);
      turn = -turn;
      shots.push({
        d,
        leg: l.id,
        s: [Math.round(Math.max(0, p.s - go / 2)), Math.round(Math.min(l.len, p.s + go / 2))],
        orb: {
          az: [z - (near ? 10 : 13) * turn, z + (near ? 10 : 13) * turn],
          el: near ? [8, 10] : [Math.round(p.el / D), Math.round(p.el / D) + 3],
          r: near ? [14, 18] : [p.r, Math.round(p.r * 0.86)],
        },
        fov: near ? 46 : 45,
        labels: near ? 0 : 5,
        cap,
      });
    }
    if (eve.l === J.legs.filter(q => q.trek && q.day === l.day).at(-1)) {
      const { q, C, a, set } = eve,
        y = Math.max(q.y, H(C[0], C[2])),
        sx = Math.cos(a),
        sz = -Math.sin(a);
      shots.push({
        d: 7,
        leg: eve.l.id,
        s: [Math.round(eve.l.len), Math.round(eve.l.len)],
        hour: [r1(set / 60 + 0.1), r1(set / 60 + 0.8)],
        fly: [
          [r1(C[0]), r1(C[2]), 'y' + r1(y + 3.4)],
          [r1(C[0] + sx * 5), r1(C[2] + sz * 5), 'y' + r1(y + 3)],
        ],
        look: [
          [q.x, q.z, 'y' + r1(q.y + 4)],
          [q.x, q.z, 'y' + r1(q.y + 5)],
        ],
        fov: 50,
        line: 0,
        cap: [q.n, [q.sub, alt(q.y)].filter(Boolean).join(', ')],
      });
    }
  });
  ride(J.legs[lastWalk + 1]);
  {
    // closing: climb until the whole route is in the picture, seen from the sunny side
    const { x, z, y, half } = J.frame,
      l = J.legs.at(-1),
      c = Math.floor(l.t1 / 1440) * 1440 + 14.5 * 60,
      sn = S(c),
      a = Math.atan2(sn.x, sn.z),
      P = (k, h, o = 0) => [
        Math.round(x + Math.sin(a + o) * half * k),
        Math.round(z + Math.cos(a + o) * half * k),
        'y' + Math.round(Math.max(y + half * h, H(x + Math.sin(a + o) * half * k, z + Math.cos(a + o) * half * k) + 400)),
      ];
    shots.push({
      d: 10,
      leg: l.id,
      s: [Math.round(l.len * 0.6), Math.round(l.len)],
      hour: [14.5, 15.2],
      fly: [P(1.15, 0.62, 0.35), P(2, 1.35, 0.1), P(2.35, 1.7)],
      look: [P(0.1, 0.02), P(-0.05, 0), P(-0.08, 0)],
      fov: 46,
      labels: 12,
      end: 1,
    });
  }
  return shots;
}

/** words over the first and last shot */
export function words(J) {
  const w = J.legs.filter(l => l.trek),
    sum = k => w.reduce((s, l) => s + l[k], 0),
    d = J.days.at(-1).day - J.days[0].day + 1, // with the rest days
    nights = Math.floor(J.legs.at(-1).t0 / 1440) - Math.floor(J.legs[0].t0 / 1440);
  return {
    title: [TREK.title ?? 'Trek', TREK.subtitle ?? ''],
    end: [
      `${d} day${d > 1 ? 's' : ''},\n${nights ? nights + ' night' + (nights > 1 ? 's' : '') : dist(sum('km'))}`,
      `${dist(sum('km'))} on foot, ${alt(sum('up'))} up, ${alt(sum('down'))} down`,
    ],
  };
}
