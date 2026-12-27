import { dayColor } from './journey.js';
import { TREK, alt, dist, num, hm, dm, esc } from './config.js';
const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
const PLAY = '<svg viewBox="0 0 20 20"><path d="M5 2.500v15l12-7.500z"/></svg>',
  PAUSE = '<svg viewBox="0 0 20 20"><path d="M4 3h4v14H4zM12 3h4v14h-4z"/></svg>',
  X = '<button class="x" aria-label="Close"><svg viewBox="0 0 12 12"><path d="m2 2 8 8M10 2l-8 8"/></svg></button>';
export const SPEEDS = [1, 10, 60, 200, 600];

export class UI {
  constructor(app) {
    this.app = app;
    const J = (this.J = app.journey);
    this.cv = $('#ridge');
    this.cx = this.cv.getContext('2d');
    $('#speeds').innerHTML = SPEEDS.map(
      s =>
        '<button data-s="' +
        s +
        '" title="' +
        (s === 1 ? 'Real time' : s < 60 ? s + ' seconds per second' : s / 60 + ' min of trek per second') +
        '">' +
        s +
        '×</button>',
    ).join('');
    const D = J.days,
      many = D.length > 7;
    $('#days').classList.toggle('many', many);
    $('#days').innerHTML = D.map(
      l =>
        `<button data-d="${l.day}" style="--c:${dayColor(l.day)}" title="Day ${l.day} to ${esc(l.to)}">${many ? '' : 'Day '}${l.day}${D.length > 5 ? '' : `<span>${esc(l.to)}</span>`}</button>`,
    ).join('');
    this.#texts();
    $$('#speeds button').forEach(b => (b.onclick = () => app.setSpeed(+b.dataset.s)));
    $$('#days button').forEach(b => (b.onclick = () => app.jumpDay(+b.dataset.d)));
    $('#play').onclick = () => app.toggle();
    $('#b-all').onclick = () => app.overview();
    $$('[data-cam]').forEach(b => (b.onclick = () => app.camera(b.dataset.cam)));
    $$('[data-sheet]').forEach(b => (b.onclick = () => this.sheet(b.dataset.sheet)));
    $$('[data-lay]').forEach(c => (c.onchange = () => app.layer(c.dataset.lay, c.checked)));
    $('#r-sun').oninput = e => {
      $('#c-sun').checked = false;
      app.sunHour = +e.target.value;
    };
    $('#c-sun').onchange = e => {
      app.sunHour = e.target.checked ? null : +$('#r-sun').value;
    };
    $('#r-cloud').oninput = e => app.setClouds(e.target.value / 100);
    $('#b-start').onclick = () => app.begin(true);
    $('#b-explore').onclick = () => app.begin(false);
    this.#keys();
    this.#scrub();
    addEventListener('resize', () => this.layout());
    this.layout();
    this.playing(false);
    this.cam('free');
    document.fonts?.ready.then(() => this.layout());
  }
  /** title, introduction and credits come from trek.yaml */
  #texts() {
    const J = this.J,
      walk = J.legs.filter(l => l.trek),
      sum = k => walk.reduce((s, l) => s + l[k], 0),
      t = TREK.title ?? 'Trek';
    document.title = t;
    $('#intro h1').textContent = t;
    $('#intro p').textContent =
      TREK.intro ??
      [TREK.subtitle, `${J.days.at(-1).day - J.days[0].day + 1} days, ${dist(sum('km'))}, ${alt(sum('up'))} up and ${alt(sum('down'))} down.`]
        .filter(Boolean)
        .join(' ');
    if (TREK.note) $('#note').textContent = TREK.note;
    $('#src').textContent = TREK.credits.join('. ') + '. Surface scans: Poly Haven. Walking times are estimates.';
    $('#b-src').onclick = () => this.sheet('keys');
    $('#k-days').textContent = '1 to ' + Math.min(9, J.days.length);
    for (const [k, on] of [
      ['escape', this.app.labels.L.some(l => l.lay === 'escape')],
      ['transfer', this.app.labels.L.some(l => l.lay === 'transfer')],
      ['lakes', this.app.labels.L.some(l => l.lay === 'lakes')],
    ])
      $(`[data-lay=${k}]`).closest('label').hidden = !on;
  }
  progress(f) {
    $('#load').style.width = f * 100 + '%';
    if (f >= 1) $('#intro').classList.add('ready');
  }
  sheet(id) {
    for (const s of ['layers', 'light', 'keys', 'info']) {
      const on = s === id && (id === 'info' || !$('#' + s).classList.contains('on'));
      $('#' + s).classList.toggle('on', on);
      $('[data-sheet=' + s + ']')?.setAttribute('aria-pressed', on);
    }
  }
  playing(p) {
    $('#play').innerHTML = p ? PAUSE : PLAY;
    $('#play').setAttribute('aria-label', p ? 'Pause' : 'Play');
  }
  speed(s) {
    $$('#speeds button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.s === s));
  }
  cam(m) {
    $$('[data-cam]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cam === m));
  }
  info(o) {
    const i = o.info,
      e = $('#info'),
      rows = [];
    rows.push(['Altitude', alt(i.alt ?? i.ele ?? this.app.terrain.height(o.x, o.z))]);
    if (i.area)
      rows.push([
        'Surface',
        i.area > 1e6 ? (i.area / 1e6).toFixed(1) + ' km²' : i.area > 9999 ? (i.area / 10000).toFixed(1) + ' ha' : num(i.area) + ' m²',
      ]);
    const v = this.app.visit(o);
    if (v) rows.push([o.k === 'stay' ? 'You arrive' : 'You pass', dm(v.date).replace(/^(\w{3})\w*/, '$1') + ', about ' + hm(v.date)]);
    if (i.tel) rows.push(['Phone', '<a href="tel:' + esc(String(i.tel).replace(/ /g, '')) + '">' + esc(i.tel) + '</a>']);
    e.innerHTML =
      X +
      '<h2>' +
      esc(o.n) +
      '</h2><p class="sub">' +
      esc(i.sub) +
      '</p>' +
      (i.txt ? '<p>' + esc(i.txt) + '</p>' : '') +
      '<dl>' +
      rows.map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('') +
      '</dl><div class="acts"><button class="btn">Fly there</button>' +
      (v ? '<button class="btn alt">Go to this moment</button>' : '') +
      '</div>';
    e.querySelector('.x').onclick = () => this.sheet(null);
    const b = e.querySelectorAll('.btn');
    b[0].onclick = () => this.app.flyTo(o);
    if (b[1]) b[1].onclick = () => this.app.seek(v.clock, 'follow');
    this.sheet('info');
  }
  #keys() {
    const a = this.app,
      K = a.rig.keys;
    addEventListener('keydown', e => {
      if (e.target.matches?.('input,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      const c = e.code;
      if (document.body.classList.contains('intro')) {
        if (c === 'Enter' && $('#intro').classList.contains('ready') && document.activeElement === document.body) a.begin(true);
        return;
      }
      if (c === 'Space' || c.startsWith('Arrow')) e.preventDefault();
      if (/^Key[WASDQE]$/.test(c) && a.rig.mode !== 'free') a.camera('free');
      K.add(c);
      if (e.repeat) return;
      if (c === 'Space') {
        document.activeElement?.blur?.();
        a.toggle();
      } else if (/^Digit[1-9]$/.test(c)) a.jumpDay(+c[5]);
      else if (c === 'KeyC') a.camera({ follow: 'eyes', eyes: 'free', free: 'film', film: 'follow' }[a.rig.mode]);
      else if (c === 'KeyM') a.overview();
      else if (c === 'KeyH') document.body.classList.toggle('clean');
      else if (c === 'Escape') {
        this.sheet(null);
        document.body.classList.remove('clean');
      } else if (e.key === '?') this.sheet('keys');
      else if (e.key === '+' || e.key === '=') a.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(a.speed) + 1)]);
      else if (e.key === '-') a.setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(a.speed) - 1)]);
    });
    addEventListener('keyup', e => K.delete(e.code));
    addEventListener('blur', () => K.clear());
  }
  #scrub() {
    const cv = this.cv,
      at = e => this.J.fromW((e.clientX - this.x0) / this.k);
    let drag = false;
    cv.addEventListener('pointerdown', e => {
      drag = true;
      cv.setPointerCapture(e.pointerId);
      this.app.scrub(at(e), true);
    });
    cv.addEventListener('pointermove', e => {
      if (drag) this.app.scrub(at(e), true);
      this.#tip(e);
    });
    const up = () => {
      if (drag) this.app.scrub(null, false);
      drag = false;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => {
      $('#tip').classList.remove('on');
      this.hover = null;
    });
  }
  #tip(e) {
    const J = this.J,
      c = J.fromW((e.clientX - this.x0) / this.k),
      s = J.at(c),
      t = $('#tip'),
      d = J.date(c);
    this.hover = e.clientX;
    const near = this.marks.find(m => Math.abs(m.x - e.clientX) < 9);
    t.innerHTML =
      '<span class="num">' +
      hm(d) +
      ', ' +
      alt(s.p.y) +
      '</span><small>' +
      esc(near ? near.n : s.night ? 'Night at ' + s.leg.to : s.leg.title) +
      '</small>';
    t.classList.add('on');
    const w = t.offsetWidth;
    t.style.transform =
      'translate(' + Math.min(innerWidth - w - 8, Math.max(8, e.clientX - w / 2)) + 'px,' + (this.yAt(e.clientX) - this.H - 14) + 'px)';
  }
  layout() {
    const W = (this.Wd = innerWidth),
      H = (this.H = 190),
      r = devicePixelRatio || 1,
      J = this.J;
    this.cv.width = W * r;
    this.cv.height = H * r;
    this.x0 = 26;
    this.k = (W - 52) / J.W;
    this.path = [];
    this.marks = [];
    let lo = 1e9,
      hi = -1e9;
    for (const l of J.legs) for (const v of l.y) ((lo = Math.min(lo, v)), (hi = Math.max(hi, v)));
    hi = Math.max(hi, lo + 400);
    const y = a => H - 62 - ((a - lo) / (hi - lo)) * 104;
    this.y = y;
    for (const l of J.legs) {
      const p = [],
        n = Math.max(2, Math.round(((l.w1 - l.w0) * this.k) / 1.5));
      for (let i = 0; i <= n; i++) {
        const q = Math.round((i / n) * (l.n - 1));
        p.push([this.x0 + (l.w0 + ((l.w1 - l.w0) * i) / n) * this.k, y(l.y[q])]);
      }
      this.path.push(p);
      for (const s of l.stops) this.marks.push({ x: this.x0 + (l.w0 + ((l.w1 - l.w0) * s.i) / (l.n - 1)) * this.k, y: y(l.y[s.i]), n: s.label });
      if (l.night)
        this.marks.push({
          x: this.x0 + (l.w1 + (J.legs[l.i + 1].gap > 120 ? 0.27 : 0)) * this.k,
          y: y(l.y[l.n - 1]),
          n: l.to,
          hut: true,
        });
    }
    this.flat = this.path.flat();
    this.#static(W, H, r);
    this.dirty = true;
  }
  yAt(x) {
    const f = this.flat;
    let a = 0,
      b = f.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      f[m][0] <= x ? (a = m) : (b = m);
    }
    return f[a][1];
  }
  #static(W, H, r) {
    // the ridge itself, drawn once
    const c = (this.bg = document.createElement('canvas'));
    c.width = W * r;
    c.height = H * r;
    const g = c.getContext('2d');
    g.scale(r, r);
    const f = this.flat,
      sil = () => {
        g.beginPath();
        g.moveTo(0, H);
        g.lineTo(0, f[0][1]);
        for (const p of f) g.lineTo(p[0], p[1]);
        g.lineTo(W, f.at(-1)[1]);
        g.lineTo(W, H);
        g.closePath();
      };
    g.save();
    g.shadowColor = '#0a131899';
    g.shadowBlur = 22 * r;
    g.shadowOffsetY = 4;
    sil();
    g.fillStyle = '#11181c';
    g.fill();
    g.restore();
    const gr = g.createLinearGradient(0, H - 170, 0, H - 40);
    gr.addColorStop(0, '#2a373e');
    gr.addColorStop(1, '#11181c');
    sil();
    g.fillStyle = gr;
    g.fill();
  }
  draw(w) {
    const g = this.cx,
      r = devicePixelRatio || 1,
      H = this.H,
      x = this.x0 + w * this.k;
    if (Math.abs(x - (this.lx ?? -9)) < 0.15 && !this.dirty && this.lh === this.hover) return;
    this.lx = x;
    this.dirty = false;
    this.lh = this.hover;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, this.Wd, H);
    g.drawImage(this.bg, 0, 0, this.Wd, H);
    g.lineJoin = g.lineCap = 'round';
    for (const pass of [0, 1])
      this.path.forEach((p, i) => {
        const l = this.J.legs[i];
        g.save();
        g.beginPath();
        pass ? g.rect(0, 0, x, H) : g.rect(x, 0, this.Wd, H);
        g.clip();
        g.beginPath();
        p.forEach((q, k) => (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
        g.strokeStyle = l.color;
        g.globalAlpha = pass ? 1 : 0.5;
        g.lineWidth = pass ? 3.2 : 2;
        if (!l.trek) g.setLineDash([2, 4]);
        g.stroke();
        g.restore();
      });
    g.font = "600 12.500px 'Sofia Sans Condensed Variable'";
    g.textAlign = 'center';
    let last = -99;
    for (const m of this.marks) {
      const past = m.x <= x + 1;
      if (m.hut) {
        g.fillStyle = '#ffca1a';
        g.beginPath();
        g.moveTo(m.x - 5.5, m.y - 6);
        g.lineTo(m.x, m.y - 11.5);
        g.lineTo(m.x + 5.5, m.y - 6);
        g.lineTo(m.x + 5.5, m.y + 1);
        g.lineTo(m.x - 5.5, m.y + 1);
        g.closePath();
        g.fill();
      } else {
        g.fillStyle = past ? '#f5f1e6' : '#b9c4c8';
        g.beginPath();
        g.arc(m.x, m.y, 2.6, 0, 7);
        g.fill();
      }
    }
    if (this.hover != null) {
      g.strokeStyle = '#ffffff66';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(this.hover, this.yAt(this.hover) - 6);
      g.lineTo(this.hover, H - 58);
      g.stroke();
    }
    const y = this.yAt(x);
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, H - 58);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x, y, this.cv.matches(':focus-visible') ? 10 : 7, 0, 7);
    g.fill();
    g.fillStyle = this.J.legAt(this.J.clock).color;
    g.beginPath();
    g.arc(x, y, 4.5, 0, 7);
    g.fill();
  }
  update(s) {
    this.draw(this.J.toW(this.J.clock));
    const now = performance.now();
    if (now - (this.t || 0) < 120) return;
    this.t = now;
    const l = s.leg,
      d = this.J.date(),
      set = (q, v) => {
        const e = $(q);
        if (e.textContent !== v) e.textContent = v;
      };
    const title = s.night
      ? 'Night at ' + l.to
      : s.rest
        ? s.rest.label
        : s.wait
          ? s.wait.kind === 'walk'
            ? l.to
            : 'Waiting for the ' + s.wait.kind
          : l.trek
            ? l.title === 'Day ' + l.day
              ? l.title + ' to ' + l.to
              : l.title
            : l.title;
    set('#n-title', title);
    set(
      '#n-sub',
      s.rest
        ? 'Break, about ' + s.rest.min + ' minutes'
        : s.night
          ? this.J.legs[l.i + 1]
            ? 'Next morning: ' + this.J.legs[l.i + 1].to
            : ''
          : l.trek
            ? 'From ' + l.frm + ', ' + dist(l.km) + ', ' + alt(l.up) + ' up and ' + alt(l.down) + '\u00a0down'
            : l.frm + ' to ' + l.to,
    );
    set('#n-time', hm(d));
    set('#n-date', dm(d));
    set('#f-alt', alt(s.p.y));
    set('#f-km', l.trek ? dist((s.s / l.len) * l.km + l.before) : '–');
    this.gr =
      this.gr == null || Math.abs((this.gs ?? 0) - s.s) > 400 ? s.grade : this.gr + (s.grade - this.gr) * Math.min(1, Math.abs(s.s - this.gs) / 45);
    this.gs = s.s;
    const g = Math.round(Math.atan(this.gr) * 57.3);
    set('#f-grade', s.state === 'walk' ? (g > 0 ? '+' : g < 0 ? '−' : '') + Math.abs(g) + '°' : '–');
    $$('#days button').forEach(b => b.setAttribute('aria-pressed', l.trek && +b.dataset.d === l.day));
    this.cv.setAttribute('aria-valuenow', Math.round((this.J.toW(this.J.clock) / this.J.W) * 100));
    this.cv.setAttribute('aria-valuetext', title + ', ' + hm(d));
    if (this.app.sunHour == null) {
      const h = (this.J.clock % 1440) / 60;
      $('#r-sun').value = h;
      set('#o-sun', 'Follows the trek');
    } else
      set('#o-sun', String(Math.floor(this.app.sunHour)).padStart(2, '0') + ':' + String(Math.floor((this.app.sunHour % 1) * 60)).padStart(2, '0'));
  }
}
