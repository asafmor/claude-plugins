import * as THREE from 'three';
import { U, FAR } from './shared.js';
const { clamp, lerp, damp } = THREE.MathUtils,
  V = () => new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);
const angDamp = (a, b, k, dt) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * (1 - Math.exp(-k * dt));

/** Camera: follow / eyes / free / film. Every switch glides. */
export class Rig {
  constructor(cam, el, ground) {
    this.top = () => -1e9;
    this.cam = cam;
    this.el = el;
    this.ground = ground;
    this.mode = 'free';
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = -0.3;
    this.pos = V();
    this.vel = V();
    this.dyaw = 0;
    this.dpitch = 0;
    this.zoomV = 0;
    this.pan = V();
    this.fol = { yaw: 0, pitch: 0.32, dist: 28, want: 28, head: 0, tgt: V() };
    this.eye = { yaw: 0, pitch: -0.05 };
    this.blend = 1;
    this.fromP = V();
    this.fromQ = new THREE.Quaternion();
    this.fov = 45;
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.drag = null;
    this.ray = new THREE.Raycaster();
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      this.drag = {
        b: e.button,
        x: e.clientX,
        y: e.clientY,
        mod: e.ctrlKey || e.metaKey || e.shiftKey,
        hit: this.pick(e.clientX, e.clientY),
        sx: e.clientX,
        sy: e.clientY,
        t: performance.now(),
      };
      this.vel.set(0, 0, 0);
      this.fly = null;
    });
    el.addEventListener('pointermove', e => {
      if (this.drag) this.#move(e);
    });
    const up = e => {
      const d = this.drag;
      this.drag = null;
      if (d && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4 && performance.now() - d.t < 350) this.onclick?.(e, d.hit);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', () => (this.drag = null));
    el.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        const k = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) / 100;
        this.fly = null;
        if (this.mode === 'follow') this.fol.want = clamp(this.fol.want * Math.exp(k * 0.16), 3.2, 9000);
        else if (this.mode === 'free') {
          this.zoomV += k;
          this.zoomAt = this.pick(e.clientX, e.clientY);
        } else if (this.mode === 'eyes') {
          if (k > 0) {
            this.fol.want = 6;
            this.fol.yaw = this.eye.yaw;
            this.set('follow');
          } else this.fov = clamp(this.fov + k * 2, 18, 62);
        }
      },
      { passive: false },
    );
  }
  /** ground point under the cursor (sphere-traced on the loaded terrain) */
  pick(x, y, far = 60000) {
    const r = this.el.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.cam);
    const { origin: o, direction: d } = this.ray.ray,
      p = V();
    let t = 0.5,
      last = 0;
    for (let i = 0; i < 260 && t < far; i++) {
      p.copy(o).addScaledVector(d, t);
      const h = p.y - this.ground(p.x, p.z);
      if (h < 0) {
        let a = last,
          b = t;
        for (let k = 0; k < 14; k++) {
          const m = (a + b) / 2;
          p.copy(o).addScaledVector(d, m);
          p.y < this.ground(p.x, p.z) ? (b = m) : (a = m);
        }
        return p;
      }
      last = t;
      t += Math.max(0.4, h * 0.45, t * 0.002);
    }
    return null;
  }
  set(mode, instant) {
    if (mode === this.mode) return;
    this.fromP.copy(this.cam.position);
    this.fromQ.copy(this.cam.quaternion);
    this.fromFov = this.cam.fov;
    this.blend = instant ? 1 : 0;
    this.fly = null;
    if (mode === 'free') {
      this.pos.copy(this.cam.position);
      this.e.setFromQuaternion(this.cam.quaternion);
      this.yaw = this.e.y;
      this.pitch = this.e.x;
      this.vel.set(0, 0, 0);
      this.zoomV = 0;
      this.blend = 1;
      this.fov = this.cam.fov > 40 ? this.cam.fov : 45;
    }
    if (mode === 'eyes') {
      this.eye.yaw = 0;
      this.eye.pitch = -0.06;
      this.fov = 58;
    }
    if (mode === 'follow') {
      this.fov = 45;
      if (this.fol.want < 3.2) this.fol.want = 12;
    }
    this.mode = mode;
    this.onmode?.(mode);
  }
  /** glide to look at a place */
  goto(p, dist = 900, pitch = 0.42, yaw) {
    const d = V().subVectors(this.cam.position, p).setY(0),
      y = yaw ?? (d.length() > 1 ? Math.atan2(d.x, d.z) : 0);
    this.set('free');
    const to = V()
      .set(Math.sin(y) * Math.cos(pitch), Math.sin(pitch), Math.cos(y) * Math.cos(pitch))
      .multiplyScalar(dist)
      .add(p);
    to.y = Math.max(to.y, this.ground(to.x, to.z) + dist * 0.12 + 3);
    const m = new THREE.Matrix4().lookAt(
      to,
      V()
        .copy(p)
        .setY(p.y + dist * 0.02),
      UP,
    );
    this.fly = {
      t: 0,
      a: this.cam.position.clone(),
      b: to,
      qa: this.cam.quaternion.clone(),
      qb: new THREE.Quaternion().setFromRotationMatrix(m),
      dur: clamp(1.1 + Math.log10(1 + this.cam.position.distanceTo(to) / 200) * 1.1, 1.2, 3.6),
      lift: Math.min(2500, this.cam.position.distanceTo(to) * 0.16),
    };
  }
  #move(e) {
    const d = this.drag,
      dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    const k = (this.cam.fov / 45) * 0.0038 * (1080 / this.el.clientHeight) ** 0.5;
    if (this.mode === 'follow') {
      this.fol.yaw -= dx * k;
      this.fol.pitch = clamp(this.fol.pitch + dy * k * 0.8, -0.12, 1.5);
    } else if (this.mode === 'eyes') {
      this.eye.yaw += dx * k * 0.8;
      this.eye.pitch = clamp(this.eye.pitch + dy * k * 0.8, -1.3, 1.3);
    } else if (this.mode === 'free') {
      if (d.b === 0 && !d.mod && d.hit) {
        // grab the ground: the point under the cursor stays under the cursor
        const r = this.el.getBoundingClientRect();
        this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.cam);
        const o = this.pos,
          q = this.ray.ray.direction,
          max = o.distanceTo(d.hit) * 1.6;
        let t = q.y < -0.02 ? (d.hit.y - o.y) / q.y : max;
        t = Math.min(t < 0 ? max : t, max);
        const m = V()
          .subVectors(d.hit, V().copy(o).addScaledVector(q, t))
          .setY(0)
          .clampLength(0, max * 0.08);
        this.pos.add(m);
        this.cam.position.copy(this.pos);
        this.cam.updateMatrixWorld();
        this.vel.lerp(m.multiplyScalar(60), 0.35);
      } else {
        // orbit around what was grabbed, or just look around
        const h = d.hit,
          ay = -dx * k * 1.1,
          ax = -dy * k * 0.9;
        if ((h && d.b === 2) || (h && d.mod)) {
          const v = V().subVectors(this.pos, h),
            rt = V().setFromMatrixColumn(this.cam.matrixWorld, 0),
            np = clamp(this.pitch + ax, -1.54, 0.9) - this.pitch;
          v.applyAxisAngle(UP, ay).applyAxisAngle(rt.applyAxisAngle(UP, ay), np);
          const q = V().copy(h).add(v);
          if (q.y > this.ground(q.x, q.z) + 2) {
            this.pos.copy(q);
            this.yaw += ay;
            this.pitch += np;
          }
        } else {
          this.yaw -= ay * 0.8;
          this.pitch = clamp(this.pitch - ax * 0.8, -1.54, 1.2);
        }
      }
    }
  }
  /** lowest pitch from which the target stays in view over the ground between */
  #clear(T, y, pt, look) {
    const P = V(),
      in_ = this.top(T.x, T.z) > T.y,
      G = (x, z) => (in_ ? this.ground(x, z) : Math.max(this.ground(x, z), this.top(x, z)));
    for (let i = 0; i < 12; i++) {
      P.set(Math.sin(y) * Math.cos(pt), Math.sin(pt), Math.cos(y) * Math.cos(pt))
        .multiplyScalar(look)
        .add(T);
      let bad = 0;
      for (let k = 1; k <= 13; k++) {
        const u = (k / 13) ** 1.8,
          h = lerp(T.y, P.y, u) - G(lerp(T.x, P.x, u), lerp(T.z, P.z, u));
        bad = Math.max(bad, Math.max(u * Math.min(1.1 + look * 0.02, 25), 0.55) - h);
      }
      if (bad <= 0 || pt > 1.45) break;
      pt += Math.min(0.12, (bad / look) * 0.6 + 0.012);
    }
    return pt;
  }
  /** directed camera: a drone that re-frames every few seconds, picking the side with the clearest and best-lit view */
  #film(dt, s) {
    const T = this.fol.tgt,
      c = this.cam,
      F = (this.fm ??= { t: 0, n: 0 });
    if (!F.T || F.T.distanceTo(T) > 6000) {
      F.T = T.clone();
      F.v = 0;
      F.az = this.fol.head + 0.8;
      F.pt = 0.25;
      F.d = 60;
      F.fov = 40;
      F.t = 0;
      F.n = 0;
      F.w = 0;
    }
    const v = F.T.distanceTo(T) * 1.6;
    F.T.x = damp(F.T.x, T.x, 1.6, dt);
    F.T.y = damp(F.T.y, T.y, 1.6, dt);
    F.T.z = damp(F.T.z, T.z, 1.6, dt);
    F.v = damp(F.v, Math.min(v, 900), 0.8, dt);
    F.t -= dt;
    if (F.t <= 0) {
      const k = F.n++ % 5;
      F.t = [9, 8, 11, 8, 10][k];
      F.kd = [1.1, 0.5, 6.5, 0.8, 3.4][k];
      F.kp = [0.2, 0.09, 0.36, 0.13, 0.27][k];
      F.kf = [42, 34, 46, 30, 50][k];
      F.dir = F.n & 1 ? 1 : -1;
      let best = -9;
      const D = clamp(F.v * 3.2, 16, 1700) * F.kd,
        sun = U.uSunDir.value;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * 6.2832,
          vx = -Math.sin(a),
          vz = -Math.cos(a),
          lift = this.#clear(F.T, a, F.kp, D) - F.kp;
        let open = 0;
        for (const q of [600, 1600, 3600]) open += clamp((F.T.y + 60 - this.ground(F.T.x + vx * q, F.T.z + vz * q)) / q, -0.5, 0.5);
        const lit = vx * sun.x + vz * sun.z,
          turn = Math.abs(Math.atan2(Math.sin(a - F.az), Math.cos(a - F.az)));
        const sc = open * 0.7 - lift * 1.6 - Math.max(0, lit - 0.35) * 1.2 - Math.abs(turn - 0.9) * 0.28 + (vx * s.h.x + vz * s.h.z) * 0.22;
        if (sc > best) {
          best = sc;
          F.to = a;
        }
      }
    }
    const D = clamp(F.v * 3.2, 16, 1700) * F.kd,
      turn = Math.atan2(Math.sin(F.to - F.az), Math.cos(F.to - F.az));
    F.w = damp(F.w, clamp(turn * 0.45, -0.28, 0.28) + F.dir * 0.035, 1.1, dt);
    F.az += F.w * dt;
    F.d *= Math.exp(damp(0, Math.log(D / F.d), 0.55, dt));
    F.fov = damp(F.fov, F.kf, 0.5, dt);
    F.pt = damp(F.pt, this.#clear(F.T, F.az, F.kp, F.d), 1.3, dt);
    const P = this.pos
      .set(Math.sin(F.az) * Math.cos(F.pt), Math.sin(F.pt), Math.cos(F.az) * Math.cos(F.pt))
      .multiplyScalar(F.d)
      .add(F.T);
    P.y = Math.max(P.y, this.ground(P.x, P.z) + 1.2 + F.d * 0.02, this.top(P.x, P.z) + 2);
    const look = V().copy(F.T);
    look.y += F.d * 0.07;
    this.q.setFromRotationMatrix(new THREE.Matrix4().lookAt(P, look, UP));
    this.fov = F.fov;
  }
  update(dt, s) {
    // s: journey state (p, h)
    const c = this.cam,
      K = this.keys,
      f = this.fol;
    f.head = angDamp(f.head, Math.atan2(-s.h.x, -s.h.z), s.leg.kind === 'walk' ? 0.9 : 1.4, dt);
    f.tgt.x = s.p.x;
    f.tgt.z = s.p.z;
    f.tgt.y = this.init ? damp(f.tgt.y, s.p.y + 1.25, 9, dt) : s.p.y + 1.25;
    this.init = true;
    if (Math.abs(f.tgt.y - s.p.y) > 60) f.tgt.y = s.p.y + 1.25;
    {
      const y = s.p.y + 1.25,
        lag = this.mode === 'eyes' ? 0.15 : Math.max(0.5, f.dist * 0.12);
      f.tgt.y = clamp(f.tgt.y, y - lag, y + lag);
    }
    let P, Q;
    if (this.mode === 'free') {
      if (this.fly) {
        const y = this.fly;
        y.t = Math.min(1, y.t + dt / y.dur);
        const u = y.t * y.t * y.t * (y.t * (y.t * 6 - 15) + 10);
        this.pos.lerpVectors(y.a, y.b, u);
        this.pos.y += Math.sin(Math.PI * u) * y.lift;
        this.q.slerpQuaternions(y.qa, y.qb, u);
        this.e.setFromQuaternion(this.q);
        this.yaw = this.e.y;
        this.pitch = this.e.x;
        if (y.t >= 1) this.fly = null;
      }
      const agl = Math.max(2, this.pos.y - this.ground(this.pos.x, this.pos.z)),
        v = clamp(agl * 0.9, 7, 2600) * (K.has('ShiftLeft') || K.has('ShiftRight') ? 3.2 : 1),
        fw = V().set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)),
        rt = V().set(-fw.z, 0, fw.x),
        w = V();
      if (Math.abs(this.pitch) < 0.9) fw.y = Math.sin(this.pitch) * 0.9;
      if (K.has('KeyW')) w.add(fw);
      if (K.has('KeyS')) w.sub(fw);
      if (K.has('KeyD')) w.add(rt);
      if (K.has('KeyA')) w.sub(rt);
      if (K.has('KeyE')) w.y += 0.8;
      if (K.has('KeyQ')) w.y -= 0.8;
      if (w.lengthSq()) {
        w.normalize().multiplyScalar(v);
        this.fly = null;
      }
      if (!this.drag) {
        this.vel.lerp(w, 1 - Math.exp(-(w.lengthSq() ? 5 : 3.2) * dt));
        this.pos.addScaledVector(this.vel, dt);
      }
      if (Math.abs(this.zoomV) > 0.001) {
        const z = this.zoomV * (1 - Math.exp(-9 * dt));
        this.zoomV -= z;
        const to =
          this.zoomAt ||
          V()
            .copy(this.pos)
            .addScaledVector(V().set(0, 0, -1).applyQuaternion(c.quaternion), agl * 2);
        const d = V().subVectors(this.pos, to),
          L = d.length();
        d.multiplyScalar(Math.exp(z * 0.22) - 1);
        if (L + d.length() > 4 || z > 0) this.pos.add(d);
      }
      this.pos.x = clamp(this.pos.x, -FAR * 0.9, FAR * 0.9);
      this.pos.z = clamp(this.pos.z, -FAR * 0.9, FAR * 0.9);
      this.pos.y = clamp(this.pos.y, this.ground(this.pos.x, this.pos.z) + 1.6, 45000);
      this.e.set(this.pitch, this.yaw, 0);
      P = this.pos;
      Q = this.q.setFromEuler(this.e);
    } else if (this.mode === 'follow') {
      const town = s.leg.trek ? 0 : ({ gondola: 0.45, boat: 0.2 }[s.leg.kind] ?? (this.houses ? 1 : 0.5)),
        up = this.houses && s.leg.kind !== 'gondola' ? 0.3 : -0.1;
      this.wd = damp(this.wd ?? town, town, 1.2, dt);
      f.dist = damp(f.dist, f.want, 5, dt);
      this.up = damp(this.up ?? up, up, 1.2, dt);
      const look = f.dist * (1 + 4 * this.wd),
        T = f.tgt,
        own = clamp(f.pitch + this.up * this.wd, Math.min(0.06, f.pitch), 1.5);
      this.turnIn = (this.turnIn ?? 0) - dt;
      if (s.leg !== this.leg || this.turnIn <= 0) {
        // on foot the camera stays behind; a ride is seen from the side where no slope forces the camera up, a cabin best from the front
        this.turnIn = 2.5;
        let best = 9;
        const was = this.to;
        this.houses = false;
        for (let a = 0; a < 6.2; a += 0.39) for (const r of [14, 28, 45]) this.houses ||= this.top(T.x + Math.sin(a) * r, T.z + Math.cos(a) * r) > 0;
        for (const [i, o] of (s.leg.kind === 'walk'
          ? [0]
          : s.leg.kind === 'gondola'
            ? [2.55, -2.55, 1.6, -1.6, 0.8, -0.8]
            : [0, 0.8, -0.8, 1.6, -1.6, 2.5, -2.5]
        ).entries()) {
          const v = this.#clear(T, f.head + f.yaw + o, own, look) + i * 0.05 - (o === was ? 0.15 : 0);
          if (v < best) ((best = v), (this.to = o));
        }
        if (s.leg !== this.leg && s.s > 60) this.back = this.to; // jumped into the middle of a leg
        this.leg = s.leg;
      }
      this.back = angDamp(this.back ?? 0, this.to, 0.9, dt);
      const y = f.head + f.yaw + this.back;
      let pt = own;
      P = this.pos; // between houses, on the bus and in the gondola the view opens up
      pt = this.#clear(T, y, pt, look);
      this.lift = damp(this.lift ?? 0, pt - own, 3.5, dt);
      if (Math.abs(this.lift - (pt - own)) > 0.7) this.lift = pt - own;
      const pp = own + this.lift;
      P.set(Math.sin(y) * Math.cos(pp), Math.sin(pp), Math.cos(y) * Math.cos(pp))
        .multiplyScalar(look)
        .add(T);
      P.y = Math.max(P.y, this.ground(P.x, P.z) + 0.9, this.top(P.x, P.z) + 1);
      const tt = V().copy(T);
      tt.y += look * 0.06;
      Q = this.q.setFromRotationMatrix(new THREE.Matrix4().lookAt(P, tt, UP));
    } else if (this.mode === 'eyes') {
      P = this.seat?.(s, f.head, this.pos) ?? this.pos.set(s.p.x, f.tgt.y + 0.45, s.p.z);
      this.rise = damp(this.rise ?? 0, Math.atan(s.grade) * 0.6, 1.2, dt); // people look up a steep path or road, not into it
      this.e.set(this.eye.pitch + this.rise * Math.cos(this.eye.yaw), f.head + this.eye.yaw, 0);
      Q = this.q.setFromEuler(this.e);
    } else {
      if (!this.film?.(dt, s)) this.#film(dt, s);
      P = this.pos;
      Q = this.q;
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 1.7);
      const u = this.blend,
        k = u * u * u * (u * (u * 6 - 15) + 10);
      c.position.lerpVectors(this.fromP, P, k);
      c.position.y = Math.max(
        c.position.y + Math.sin(Math.PI * k) * Math.min(400, this.fromP.distanceTo(P) * 0.08),
        this.ground(c.position.x, c.position.z) + 1,
      );
      c.quaternion.slerpQuaternions(this.fromQ, Q, k);
      c.fov = lerp(this.fromFov, this.fov, k);
    } else {
      c.position.copy(P);
      c.quaternion.copy(Q);
      c.fov = damp(c.fov, this.fov, 6, dt);
    }
  }
}
