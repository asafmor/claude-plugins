import * as THREE from 'three';
import { alt, esc } from './config.js';
const P = new THREE.Vector3();
const el = (t, c, h) => {
  const e = document.createElement(t);
  e.className = c;
  if (h != null) e.innerHTML = h;
  return e;
};
const PEAK = '<svg viewBox="0 0 10 9"><path d="M5 .8 9.4 8.4H.6Z"/></svg>';

/** Map lettering in HTML: signs for huts and passes, plain type for summits, italics for water. Decluttered with hysteresis so nothing blinks. */
export class Labels {
  /** places: the trek's own; pois, lakes: from OpenStreetMap; near(x, z): metres to the route */
  constructor(root, places, pois, lakes, near, ground, onpick) {
    this.root = root;
    this.ground = ground;
    this.show = { huts: true, passes: true, peaks: true, lakes: true, transfer: true, escape: false };
    this.L = [];
    this.tick = 0;
    const used = new Set(places.map(p => p.n)),
      byKind = { stay: 100, camp: 80, pass: 82, hut: 80, spot: 78, stop: 60, escape: 90 },
      sight = { stay: 1e9, camp: 15000, pass: 16000, hut: 15000, spot: 14000, stop: 9000, escape: 1e9 },
      layer = { stay: 'huts', camp: 'huts', hut: 'huts', pass: 'passes', spot: 'passes', stop: 'transfer', escape: 'escape' };
    for (const p of places)
      this.#add({
        ...p,
        ele: p.alt ?? (p.k === 'stop' || p.k === 'escape' ? null : p.y),
        pr: byKind[p.k] ?? 70,
        far: sight[p.k] ?? 14000,
        lay: layer[p.k] ?? 'passes',
        info: p,
      });
    for (const p of pois) {
      if (used.has(p.n) || (p.k === 'hut' && places.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 160))) continue;
      const core = near(p.x, p.z) < 6000;
      if (p.k === 'peak')
        this.#add({
          ...p,
          pr: 20 + Math.min(40, p.r / 350) + (core ? 5 : 0),
          far: Math.min(6e4, p.r * 4.5 + (core ? 2600 : 0)),
          near: 120,
          lay: 'peaks',
          info: { n: p.n, ele: p.ele, sub: 'Summit' },
        });
      else if (p.k === 'pass') this.#add({ ...p, k: 'saddle', pr: 16, far: 3600, lay: 'passes', info: { n: p.n, ele: p.ele, sub: 'Saddle' } });
      else if (p.k === 'hut') this.#add({ ...p, k: 'hut2', pr: 24, far: 4200, lay: 'huts', info: { n: p.n, ele: p.ele, sub: 'Hut' } });
      else this.#add({ ...p, pr: 30, far: 15000, lay: 'transfer', info: { n: p.n, ele: p.ele, sub: 'Town or village' } });
    }
    const seen = [];
    for (const l of [...lakes].sort((a, b) => b.a - a.a))
      if (l.n && !seen.some(s => s.n === l.n && Math.hypot(s.x - l.x, s.z - l.z) < 2500) && seen.push(l))
        this.#add({
          k: 'lake',
          n: l.n,
          x: l.x,
          z: l.z,
          y: l.y,
          ele: l.y,
          pr: 30 + Math.min(22, l.a / 6000),
          far: 1500 + Math.sqrt(l.a) * 26,
          lay: 'lakes',
          info: { n: l.n, ele: l.y, sub: 'Lake', area: l.a },
        });
    this.onpick = onpick;
  }
  #add(o) {
    const sign = o.k === 'stay' || o.k === 'camp' || o.k === 'hut' || o.k === 'pass' || o.k === 'escape',
      e = el(o.info.txt || sign ? 'button' : 'div', 'lb lb-' + o.k);
    if (e.tagName === 'BUTTON') {
      e.type = 'button';
      e.tabIndex = -1;
    }
    const h = o.ele ? '<i>' + alt(o.ele, false) + '</i>' : '';
    e.innerHTML = '<span>' + (o.k === 'peak' ? PEAK : '') + '<b>' + esc(o.n) + '</b>' + (o.k === 'lake' ? '' : h) + '</span>';
    e.addEventListener('click', ev => {
      ev.stopPropagation();
      this.onpick(o);
    });
    this.root.append(e);
    this.L.push({ ...o, e, on: false, vis: true, w: 0, h: 0, s: -1 });
  }
  update(cam, W, H, hide) {
    this.tick++;
    const cp = cam.position,
      n = this.L.length;
    let i = 0;
    const T = [];
    for (const l of this.L) {
      i++;
      if (l.y == null) {
        l.y = this.ground(l.x, l.z);
        l.gy = true;
      } else if (l.gy && (i + this.tick) % 40 === 0) l.y = this.ground(l.x, l.z);
      const up = l.k === 'peak' ? 6 : l.k === 'lake' ? 1 : l.k === 'stay' || l.k === 'hut' || l.k === 'hut2' ? 13 : l.k === 'camp' ? 7 : 5;
      P.set(l.x, l.y + up, l.z);
      const d = (l.d = P.distanceTo(cp));
      let ok = !hide && this.show[l.lay] && d < l.far * (l.on ? 1.08 : 1) && d > (l.near ?? 8);
      if (ok) {
        if ((i + this.tick) % 9 === 0 || l.occ == null) l.occ = this.hidden(cp, P, d);
        P.project(cam);
        l.sx = (P.x * 0.5 + 0.5) * W;
        l.sy = (0.5 - P.y * 0.5) * H;
        ok = P.z < 1 && l.sx > -60 && l.sx < W + 60 && l.sy > 4 && l.sy < H + 20 && !l.occ;
      } else l.occ = null;
      l.ok = ok;
      if (ok) T.push(l);
    }
    if (this.tick % 6 === 0) {
      T.sort((a, b) => b.pr + (b.on ? 9 : 0) - Math.min(20, b.d / 900) - (a.pr + (a.on ? 9 : 0) - Math.min(20, a.d / 900)));
      const B = this.free
        ? [[0, H - 200, W * 0.5, H]]
        : [
            [0, 0, 470, 176],
            [W - 336, 0, W, 120],
            [0, H - 150, W, H],
          ];
      let c = 0;
      for (const l of T) {
        if (!l.w) {
          const t = l.e.firstChild.getBoundingClientRect();
          l.w = t.width;
          l.h = t.height;
        }
        const lift = l.k === 'peak' ? 20 : l.k === 'lake' ? 0 : 12,
          x0 = l.sx - l.w / 2 - 5,
          x1 = x0 + l.w + 10,
          y1 = l.sy - lift + 5,
          y0 = y1 - l.h - 8;
        l.lay2 = c < (this.max ?? 46) && x0 > 6 && x1 < W - 6 && y0 > 2 && !B.some(b => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]);
        if (l.lay2) {
          B.push([x0, y0, x1, y1]);
          c++;
        }
      }
    }
    for (const l of this.L) {
      const on = l.ok && l.lay2;
      if (on !== l.on) {
        l.on = on;
        l.e.classList.toggle('on', on);
      }
      if (l.ok) {
        const far = THREE.MathUtils.clamp(1 - (l.d / l.far - 0.75) / 0.25, 0.55, 1);
        l.e.style.transform = 'translate3d(' + l.sx.toFixed(1) + 'px,' + l.sy.toFixed(1) + 'px,0)';
        if (Math.abs(far - l.s) > 0.03) l.e.style.setProperty('--a', (l.s = far).toFixed(2));
      }
      if (!l.ok) l.lay2 = false;
    }
  }
  /** ridges matter close to the eye and close to the place, so both ends are sampled finely */
  hidden(a, b, d = a.distanceTo(b)) {
    const r = Math.pow(d / 24, 1 / 39);
    for (let e = 0; e < 2; e++)
      for (let i = 0, s = 12; i < 40; i++, s *= r) {
        const u = (e ? d - s - 6 : s) / d;
        if (u <= 0 || u >= 1) continue;
        if (
          this.ground(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u) >
          a.y + (b.y - a.y) * u + (e ? Math.min(20, 2 + s * 0.02) : Math.min(14, 1.5 + s * 0.005))
        )
          return true;
      }
    return false;
  }
}
