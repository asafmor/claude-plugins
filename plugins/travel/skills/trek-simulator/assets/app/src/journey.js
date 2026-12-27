import { Vector3, MathUtils } from 'three';
const TRANSFER = '#f4f1e8',
  DAYS = ['#ffb224', '#ff6b4a', '#ff4d9d', '#9a7bff', '#2ec4e6', '#7bd66f', '#ffd9a0', '#ff8f3a'];
export const dayColor = d => (d ? DAYS[(d - 1) % DAYS.length] : TRANSFER);
const lerp = MathUtils.lerp;

/** haul rope of a lift: straight between towers, with sag. The path then follows the cabin floor instead of the ground */
function hang(g) {
  const P = [0, ...g.pylons.filter(p => p > 60 && p < g.len - 60), g.len],
    top = P.map((p, i) => g.y[Math.round(p / g.step)] + (i && i < P.length - 1 ? 13 : 5.5));
  g.base = g.y;
  g.cable = g.y.map((y, i) => {
    const s = i * g.step;
    let k = 0;
    while (k < P.length - 2 && s > P[k + 1]) k++;
    const f = (s - P[k]) / (P[k + 1] - P[k]);
    return Math.max(y + 5.2, lerp(top[k], top[k + 1], f) - 4 * f * (1 - f) * (P[k + 1] - P[k]) * 0.022);
  });
  g.y = g.cable.map(y => y - 4.25);
}

/** The whole trip as a function of clock time (minutes since midnight before the first leg). */
export class Journey {
  constructor(d) {
    this.legs = d.legs;
    this.t0 = d.t0;
    let w = 0;
    this.stops = [];
    d.legs.forEach((l, i) => {
      l.i = i;
      l.n = l.t.length;
      l.t0 = l.t[0];
      l.t1 = l.t[l.n - 1];
      l.len = l.step * (l.n - 1);
      l.color = l.trek ? dayColor(l.day) : TRANSFER;
      const prev = d.legs[i - 1];
      l.gap = prev ? l.t0 - prev.t1 : 0;
      if (prev) prev.night = Math.floor(prev.t1 / 1440) < Math.floor(l.t0 / 1440); // ponytail: local days of 1440 minutes, so a trek across a clock change is an hour off after it
      w += l.gap > 120 ? 0.55 : i ? 0.12 : 0; // timeline width: trek legs by distance, transfers compressed
      l.w0 = w;
      w += l.trek ? l.km : l.kind === 'gondola' ? 0.9 : l.kind === 'bus' ? 1.3 : 0.7;
      l.w1 = w;
      for (const s of l.stops) {
        s.leg = l;
        s.t0 = l.t[s.i];
        s.t1 = l.t[Math.min(l.n - 1, s.i + 1)];
        this.stops.push(s);
      }
    });
    for (const g of d.legs) if (g.kind === 'gondola') hang(g);
    /** one leg per walking day: its last, which ends where the night is */
    this.days = [...new Map(d.legs.filter(l => l.trek).map(l => [l.day, l])).values()];
    for (const l of d.legs) l.before = d.legs.slice(0, l.i).reduce((s, q) => s + (q.trek && l.trek && q.day === l.day ? q.km : 0), 0);
    /** middle and half size of the walked route, for the whole-trek view */
    const w_ = d.legs.filter(l => l.trek),
      lim = k => w_.reduce(([a, b], l) => l[k].reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [a, b]), [1e9, -1e9]),
      [x0, x1] = lim('x'),
      [z0, z1] = lim('z'),
      [y0, y1] = lim('y');
    this.frame = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: (y0 + y1) / 2, lo: y0, hi: y1, half: Math.max(2000, (x1 - x0) / 2, (z1 - z0) / 2) };
    this.W = w;
    this.start = d.legs[0].t0;
    this.end = d.legs.at(-1).t1;
    this.clock = this.start;
  }
  date(c = this.clock) {
    return new Date(this.t0 + c * 60000);
  }
  legAt(c) {
    let i = 0;
    while (i < this.legs.length - 1 && c >= this.legs[i + 1].t0) i++;
    return this.legs[i];
  }
  /** where the traveller is at clock c */
  at(c, out = { p: new Vector3(), h: new Vector3() }) {
    const l = this.legAt(c);
    let a = 0,
      b = l.n - 1;
    if (c >= l.t1) a = b = l.n - 1;
    else {
      while (b - a > 1) {
        const m = (a + b) >> 1;
        l.t[m] <= c ? (a = m) : (b = m);
      }
    }
    const f = b > a ? MathUtils.clamp((c - l.t[a]) / Math.max(1e-6, l.t[b] - l.t[a]), 0, 1) : 0,
      rest = l.stops.find(s => s.i === a && c < l.t1),
      g = rest ? 0 : f;
    out.p.set(lerp(l.x[a], l.x[b], g), lerp(l.y[a], l.y[b], g), lerp(l.z[a], l.z[b], g));
    const i = Math.min(a, l.n - 2),
      k = Math.max(0, i - 3),
      e = Math.min(l.n - 1, i + 4);
    out.h.set(l.x[e] - l.x[k], 0, l.z[e] - l.z[k]).normalize();
    const next = this.legs[l.i + 1];
    out.leg = l;
    out.s = (a + g) * l.step;
    out.i = a;
    out.f = g;
    out.rest = rest || null;
    out.wait = c >= l.t1 && next ? next : null;
    out.night = !!(out.wait && l.night);
    out.state = out.night ? 'night' : out.wait ? 'wait' : rest ? 'rest' : l.kind;
    out.grade = l.kind !== 'gondola' && l.kind !== 'boat' ? (l.y[e] - l.y[k]) / Math.max(1, (e - k) * l.step) : 0;
    return out;
  }
  /** minutes of trek per real second; breaks, waits and nights are fast-forwarded */
  rate(speed, s) {
    const base = speed / 60;
    if (s.night) return Math.max(base, s.wait.gap / 11);
    if (s.wait) return Math.max(base, s.wait.gap / 2);
    if (s.rest) return Math.max(base, (s.rest.t1 - s.rest.t0) / 3.2);
    return base;
  }
  /** clock -> timeline position 0..W and back */
  toW(c) {
    const l = this.legAt(c);
    if (c >= l.t1) {
      const n = this.legs[l.i + 1];
      return n ? lerp(l.w1, n.w0, Math.min(1, (c - l.t1) / n.gap)) : l.w1;
    }
    const s = this.at(c);
    return lerp(l.w0, l.w1, s.s / l.len);
  }
  fromW(w) {
    w = MathUtils.clamp(w, 0, this.W);
    let l = this.legs[0];
    for (const k of this.legs) if (w >= k.w0) l = k;
    if (w > l.w1) {
      const n = this.legs[l.i + 1];
      return n ? lerp(l.t1, n.t0, (w - l.w1) / (n.w0 - l.w1)) : l.t1;
    }
    const q = MathUtils.clamp((w - l.w0) / (l.w1 - l.w0), 0, 1) * (l.n - 1),
      a = Math.floor(q),
      b = Math.min(l.n - 1, a + 1);
    return lerp(l.t[a], l.t[b], q - a);
  }
}
