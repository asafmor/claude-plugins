import * as THREE from 'three';
import { esc } from './config.js';
import { words } from './direct.js';
/** The flythrough: a shot list played on the live map. ?film plays it; tools/film.mjs renders it frame by frame. */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  D = Math.PI / 180,
  mix = THREE.MathUtils.lerp,
  S = u => u * u * (3 - 2 * u),
  at = (a, u) => (Array.isArray(a) ? mix(a[0], a[1], u) : a);
/**
 * A shot: d seconds; leg + s, metres along it from..to; orb: camera around the walker (az 0 = south, 90 = east; el; r metres) or fly: camera points [x, z, height above ground or 'y' + altitude] with look points.
 * hour: time of day instead of the trek's clock; labels: how many names may show; line: 0 hides the route; up: aim this far above the ground; cap: [heading, text]; title / end: the big words.
 */
export class Film {
  constructor(app) {
    this.app = app;
    const J = app.journey;
    this.words = words(J);
    document.body.classList.remove('intro');
    document.body.classList.add('film');
    document.querySelector('#intro').classList.add('off');
    app.playing = false;
    app.lock = true;
    app.labels.free = true;
    this.el = document.createElement('div');
    this.el.id = 'cap';
    document.body.append(this.el);
    this.i = -1;
    this.legs = Object.fromEntries(J.legs.map(l => [l.id, l]));
  }
  clock(l, s) {
    const q = Math.min(l.n - 1.001, Math.max(0, s / l.step)),
      i = q | 0;
    return l.t[i] + (l.t[i + 1] - l.t[i]) * (q - i);
  }
  /** path position averaged over a stretch, so the camera glides while the walker follows every bend */
  mean(l, s, w) {
    const p = V(),
      n = 24;
    for (let k = 0; k <= n; k++) {
      const q = Math.min(l.n - 1.001, Math.max(0, (s + ((k / n) * 2 - 1) * w) / l.step)),
        i = q | 0,
        f = q - i;
      p.x += mix(l.x[i], l.x[i + 1], f);
      p.y += mix(l.y[i], l.y[i + 1], f);
      p.z += mix(l.z[i], l.z[i + 1], f);
    }
    return p.multiplyScalar(1 / (n + 1));
  }
  pts(a) {
    return a.map(p => V(p[0], typeof p[2] === 'string' ? +p[2].slice(1) : this.app.terrain.height(p[0], p[1]) + p[2], p[1]));
  }
  /** place everything for second t of shot i */
  pose(i, t) {
    const a = this.app,
      k = a.shots[i],
      u = t / k.d,
      l = this.legs[k.leg],
      s = at(k.s, u),
      cam = a.cam;
    if (this.i !== i) {
      this.i = i;
      this.fp = k.fly && this.pts(k.fly);
      this.lp = k.look && this.pts(k.look);
      a.jump = true;
      a.labels.L.forEach(x => {
        x.on = false;
        x.lay2 = false;
        x.e.classList.remove('on');
      });
      this.shift = null;
    }
    a.sunHour = k.hour ? at(k.hour, u) : null;
    a.journey.clock = this.clock(l, s);
    a.trail.g.visible = k.line !== 0;
    a.beacon.off = !k.labels;
    a.labels.max = k.labels;
    document.body.classList.toggle('nolabels', !k.labels);
    document.querySelector('#labels').style.opacity = k.end ? Math.min(1, Math.max(0, (4.9 - t) / 0.6)) : 1;
    let P, L;
    if (k.fly) {
      const e = k.end ? 1 - (1 - u) ** 2.2 : u,
        C = q => (q.length > 2 ? new THREE.CatmullRomCurve3(q).getPoint(e) : q[0].clone().lerp(q[1], e));
      P = C(this.fp);
      L = C(this.lp);
      P.y = Math.max(P.y, a.terrain.height(P.x, P.z) + 1.4);
    } else {
      const o = k.orb,
        r = at(o.r, u),
        e = at(o.el, u) * D,
        z = at(o.az, u) * D,
        big = r > 100;
      L = this.mean(l, s, big ? r * 0.35 : 5);
      L.y += big ? r * 0.04 : (k.up ?? 1.15);
      P = V(Math.sin(z) * Math.cos(e), Math.sin(e), Math.cos(z) * Math.cos(e))
        .multiplyScalar(r)
        .add(L);
      const g = a.terrain.height(P.x, P.z) + (big ? r * 0.07 : 1.1),
        need = Math.max(0, g - P.y);
      this.shift = this.shift == null ? need : Math.max(need, this.shift + (need - this.shift) * 0.06);
      P.y += this.shift;
    }
    cam.position.copy(P);
    cam.lookAt(L);
    cam.fov = at(k.fov, u);
    cam.updateMatrixWorld();
    this.text(k, t);
  }
  text(k, t) {
    const n = this.app.shots[this.i + 1],
      p = this.app.shots[this.i - 1],
      same = (a, b) => a?.cap && b?.cap && a.cap[1] === b.cap[1],
      fi = same(p, k) ? 1 : S(Math.min(1, Math.max(0, (t - (k.title ? 1.2 : k.end ? 5.2 : 0.35)) / 0.7))),
      fo = same(n, k) ? 1 : S(Math.min(1, Math.max(0, (k.d - (k.end ? -9 : 0.3) - t) / 0.5)));
    const big = k.title ? this.words.title : k.end ? this.words.end : null,
      h = big
        ? '<h1>' + esc(big[0]).replace('\n', '<br>') + '</h1><p>' + esc(big[1]) + '</p>'
        : k.cap
          ? '<h2>' + esc(k.cap[0]) + '</h2><p>' + esc(k.cap[1]) + '</p>'
          : '';
    if (this.h !== h) this.el.innerHTML = this.h = h;
    this.el.className = k.title || k.end ? 'big' : '';
    this.el.style.opacity = Math.min(fi, fo).toFixed(3);
  }
  /** load every tile a shot will need at its start */
  async ready(i, t = 0) {
    const a = this.app;
    this.i = -1;
    this.pose(i, t);
    a.step = () => this.pose(i, t);
    await a.settle(25000);
    this.i = -1;
    this.pose(i, t);
    await a.settle(25000);
  }
  /** offline rendering, one exact time step per call; resolves 1 when map tiles were still missing */
  async start(i) {
    const a = this.app;
    a.loop(true);
    await this.ready(i);
    await new Promise(r => setTimeout(r, 600));
    a.loop(false);
  }
  async frame(i, t, dt) {
    const a = this.app;
    a.step = null;
    this.pose(i, t);
    a.frame(dt);
    for (const x of document.getAnimations()) {
      x.pause();
      x.currentTime = (x.currentTime ?? 0) + dt * 1000;
    }
    let k = 0;
    for (; a.terrain.pending && k < 60; k++) {
      await new Promise(r => setTimeout(r, 8));
      a.terrain.update(a.cam, 0, true);
    }
    if (k) a.frame(0);
    await new Promise(r => requestAnimationFrame(() => r()));
    return k >= 60 ? 1 : 0;
  }
  /** live playback in the browser */
  async play() {
    const S = this.app.shots;
    for (let i = 0; i < S.length; i++) {
      await this.ready(i);
      let t = 0;
      await new Promise(ok => {
        this.app.step = dt => {
          t = Math.min(S[i].d, t + dt);
          this.pose(i, t);
          if (t >= S[i].d) ok();
        };
      });
    }
    this.app.step = null;
  }
}
