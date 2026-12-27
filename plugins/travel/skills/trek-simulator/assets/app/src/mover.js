import * as THREE from 'three';
import { U, GLSL_LIGHT } from './shared.js';
import { Kit, M, GLSL_SURF, depthMaterial, builtMaterial } from './built.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  { clamp, lerp, smoothstep, damp } = THREE.MathUtils,
  TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t,
  smin = (a, b, k) => {
    const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
    return mix(b, a, h) - k * h * (1 - h);
  };

/* ---------- the hiker: one smooth body grown from a distance field, skinned to 15 bones ---------- */
const J = {
  pelvis: [0, 0.96, 0],
  spine: [0, 1.12, -0.005],
  chest: [0, 1.32, -0.01],
  head: [0, 1.56, 0.015],
  uaL: [0.185, 1.42, -0.01],
  faL: [0.245, 1.14, -0.015],
  haL: [0.275, 0.9, 0.02],
  uaR: [-0.185, 1.42, -0.01],
  faR: [-0.245, 1.14, -0.015],
  haR: [-0.275, 0.9, 0.02],
  thL: [0.095, 0.93, 0],
  shL: [0.105, 0.5, 0.012],
  ftL: [0.11, 0.09, -0.012],
  thR: [-0.095, 0.93, 0],
  shR: [-0.105, 0.5, 0.012],
  ftR: [-0.11, 0.09, -0.012],
};
const PARENT = {
    spine: 'pelvis',
    chest: 'spine',
    head: 'chest',
    uaL: 'chest',
    faL: 'uaL',
    haL: 'faL',
    uaR: 'chest',
    faR: 'uaR',
    haR: 'faR',
    thL: 'pelvis',
    shL: 'thL',
    ftL: 'shL',
    thR: 'pelvis',
    shR: 'thR',
    ftR: 'shR',
  },
  BONES = Object.keys(J);
const cap = (p, a, b, r0, r1 = r0, sx = 1, sz = 1) => {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    t = clamp(((p[0] - a[0]) * bx + (p[1] - a[1]) * by + (p[2] - a[2]) * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return (
    Math.hypot((p[0] - a[0] - bx * t) / sx, p[1] - a[1] - by * t, (p[2] - a[2] - bz * t) / sz) * Math.min(sx, sz) - mix(r0, r1, t) * Math.min(sx, sz)
  );
};
const ell = (p, c, r) => {
  const x = (p[0] - c[0]) / r[0],
    y = (p[1] - c[1]) / r[1],
    z = (p[2] - c[2]) / r[2],
    k = Math.hypot(x, y, z);
  return (k - 1) * Math.min(...r);
};
const rbox = (p, c, h, r) => {
  const x = Math.abs(p[0] - c[0]) - h[0] + r,
    y = Math.abs(p[1] - c[1]) - h[1] + r,
    z = Math.abs(p[2] - c[2]) - h[2] + r;
  return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - r;
};
const LIMB = (s, p) => {
  const k = s > 0 ? 'L' : 'R',
    a = J['ua' + k],
    b = J['fa' + k],
    c = J['ha' + k];
  return smin(cap(p, a, b, 0.057, 0.046), cap(p, b, c, 0.044, 0.031), 0.03);
};
function field(p) {
  // [distance, colour id]
  const ax = Math.abs(p[0]);
  let torso = smin(
    cap(p, [-0.045, 1.36, -0.005], [0.045, 1.36, -0.005], 0.128, 0.128, 1.12, 0.92),
    cap(p, [0, 1.02, 0], [0, 1.2, -0.005], 0.135, 0.125, 1.18, 0.86),
    0.1,
  );
  torso = smin(
    torso,
    Math.min(cap(p, [-0.09, 1.425, -0.01], [-0.19, 1.41, -0.01], 0.062), cap(p, [0.09, 1.425, -0.01], [0.19, 1.41, -0.01], 0.062)),
    0.07,
  );
  torso += 0.004 * Math.sin(p[1] * 58 + p[0] * 9) * smoothstep(p[1], 0.98, 1.1) * smoothstep(-p[1], -1.34, -1.2);
  const arms = Math.min(LIMB(1, p), LIMB(-1, p));
  const jacket = smin(torso, arms, 0.035);
  const leg = s => {
    const k = s > 0 ? 'L' : 'R',
      a = J['th' + k],
      b = J['sh' + k],
      c = J['ft' + k];
    return smin(cap(p, a, b, 0.088, 0.06), cap(p, b, [c[0], 0.2, c[2]], 0.06, 0.05) + 0.003 * Math.sin(p[1] * 75), 0.04);
  };
  const hips = cap(p, [-0.05, 0.97, 0], [0.05, 0.97, 0], 0.122, 0.122, 1.08, 0.95),
    trousers = smin(smin(hips, leg(1), 0.05), leg(-1), 0.05);
  const boot = s => {
    const c = J['ft' + (s > 0 ? 'L' : 'R')];
    return smin(
      cap(p, [c[0], 0.17, c[2]], [c[0], 0.07, c[2]], 0.058, 0.056),
      Math.max(ell(p, [c[0] + s * 0.008, 0.045, c[2] + 0.075], [0.056, 0.068, 0.155]), -p[1] + 0.004),
      0.035,
    );
  };
  const boots = Math.min(boot(1), boot(-1)),
    sole = Math.max(Math.min(boot(1), boot(-1)) - 0.006, p[1] - 0.028);
  const hand = s => {
    const c = J['ha' + (s > 0 ? 'L' : 'R')];
    return ell(p, [c[0] + s * 0.004, c[1] - 0.045, c[2] + 0.012], [0.03, 0.055, 0.04]);
  };
  const hands = Math.min(hand(1), hand(-1));
  let head = smin(ell(p, [0, 1.665, 0.005], [0.078, 0.105, 0.095]), ell(p, [0, 1.605, 0.035], [0.052, 0.058, 0.058]), 0.045);
  head = smin(head, cap(p, [0, 1.44, -0.01], [0, 1.58, -0.002], 0.052), 0.03);
  head = smin(head, ell(p, [0, 1.642, 0.102], [0.011, 0.02, 0.018]), 0.015);
  head = Math.min(
    head,
    ell(
      p,
      [ax > 0 ? 0.081 : 0, 1.645, 0].map((v, i) => (i ? v : Math.sign(p[0]) * v)),
      [0.014, 0.027, 0.02],
    ),
  );
  const hair = Math.max(ell(p, [0, 1.668, -0.016], [0.087, 0.108, 0.096]), p[2] - 0.03 - (p[1] - 1.64) * 0.6),
    brim = Math.max(ell(p, [0, 1.706, 0.115], [0.082, 0.011, 0.098]), 0.06 - p[2]),
    crown = Math.max(ell(p, [0, 1.722, 0.003], [0.096, 0.092, 0.11]), 1.705 - p[1]),
    hat = smin(brim, crown, 0.018);
  const pack = smin(rbox(p, [0, 1.235, -0.235], [0.145, 0.235, 0.088], 0.07), rbox(p, [0, 1.47, -0.215], [0.125, 0.055, 0.082], 0.05), 0.03),
    pocket = Math.min(
      rbox(p, [0, 1.17, -0.33], [0.095, 0.115, 0.035], 0.03),
      Math.min(rbox(p, [0.168, 1.1, -0.225], [0.034, 0.1, 0.05], 0.03), rbox(p, [-0.168, 1.1, -0.225], [0.034, 0.1, 0.05], 0.03)),
    ),
    mat = cap(p, [-0.19, 0.955, -0.235], [0.19, 0.955, -0.235], 0.058);
  let d = 9,
    id = 0;
  const put = (v, i) => {
    if (v < d) {
      d = v;
      id = i;
    }
  };
  put(jacket, 1);
  put(trousers, 2);
  put(boots, 3);
  put(sole, 4);
  put(hands, 5);
  put(head, 5);
  put(hair, 6);
  put(hat, 7);
  put(pack, 8);
  put(pocket, 9);
  put(mat, 10);
  return [d, id];
}
const PALETTE = {
  1: '#b4342a',
  2: '#4a4d45',
  3: '#5b4030',
  4: '#1e1c1a',
  5: '#c98f6d',
  6: '#3a2618',
  7: '#8f8a6a',
  8: '#1f5f74',
  9: '#2a7890',
  10: '#d08a2c',
};
function body() {
  // naive surface nets at 13 mm
  const h = 0.013,
    lo = [-0.38, -0.013, -0.42],
    n = [59, 142, 54],
    S = new Float32Array(n[0] * n[1] * n[2]),
    I = (x, y, z) => x + n[0] * (y + n[1] * z);
  for (let z = 0; z < n[2]; z++)
    for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) S[I(x, y, z)] = field([lo[0] + x * h, lo[1] + y * h, lo[2] + z * h])[0];
  const id = new Int32Array(S.length).fill(-1),
    pos = [],
    ix = [];
  for (let z = 0; z < n[2] - 1; z++)
    for (let y = 0; y < n[1] - 1; y++)
      for (let x = 0; x < n[0] - 1; x++) {
        let c = 0,
          sx = 0,
          sy = 0,
          sz = 0;
        const v = [0, 1, 2, 3, 4, 5, 6, 7].map(i => S[I(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2))]);
        for (let a = 0; a < 8; a++)
          for (const b of [1, 2, 4])
            if (!(a & b)) {
              const p = v[a],
                q = v[a | b];
              if (p < 0 !== q < 0) {
                const t = p / (p - q);
                sx += (a & 1) + (b === 1 ? t : 0);
                sy += ((a >> 1) & 1) + (b === 2 ? t : 0);
                sz += (a >> 2) + (b === 4 ? t : 0);
                c++;
              }
            }
        if (c) {
          id[I(x, y, z)] = pos.length / 3;
          pos.push(lo[0] + (x + sx / c) * h, lo[1] + (y + sy / c) * h, lo[2] + (z + sz / c) * h);
        }
      }
  const quad = (a, b, c, d, f) => {
    if (Math.min(a, b, c, d) < 0) return;
    f ? ix.push(a, b, c, a, c, d) : ix.push(a, c, b, a, d, c);
  };
  for (let z = 1; z < n[2] - 1; z++)
    for (let y = 1; y < n[1] - 1; y++)
      for (let x = 1; x < n[0] - 1; x++) {
        const s = S[I(x, y, z)] < 0;
        if (s !== S[I(x + 1, y, z)] < 0) quad(id[I(x, y - 1, z - 1)], id[I(x, y, z - 1)], id[I(x, y, z)], id[I(x, y - 1, z)], s);
        if (s !== S[I(x, y + 1, z)] < 0) quad(id[I(x - 1, y, z - 1)], id[I(x - 1, y, z)], id[I(x, y, z)], id[I(x, y, z - 1)], s);
        if (s !== S[I(x, y, z + 1)] < 0) quad(id[I(x - 1, y - 1, z)], id[I(x, y - 1, z)], id[I(x, y, z)], id[I(x - 1, y, z)], s);
      }
  const N = pos.length / 3,
    col = [],
    nor = [],
    si = [],
    sw = [],
    C = {};
  for (const k in PALETTE) C[k] = new THREE.Color(PALETTE[k]);
  const seg = BONES.map(b => {
    const a = J[b],
      kids = {
        pelvis: [0, 1.06, 0],
        spine: J.chest,
        chest: [0, 1.48, -0.01],
        head: [0, 1.76, 0],
        uaL: J.faL,
        faL: J.haL,
        uaR: J.faR,
        faR: J.haR,
        thL: J.shL,
        shL: J.ftL,
        thR: J.shR,
        shR: J.ftR,
        haL: [0.28, 0.82, 0.03],
        haR: [-0.28, 0.82, 0.03],
        ftL: [0.11, 0.03, 0.14],
        ftR: [-0.11, 0.03, 0.14],
      };
    return [a, kids[b]];
  });
  for (let i = 0; i < N; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]],
      e = 0.004,
      g = [0, 1, 2].map(k => {
        const a = [...p],
          b = [...p];
        a[k] += e;
        b[k] -= e;
        return field(a)[0] - field(b)[0];
      }),
      L = Math.hypot(...g) || 1;
    nor.push(g[0] / L, g[1] / L, g[2] / L);
    const m = field(p)[1],
      c = C[m].clone(),
      ax = Math.abs(p[0]);
    if (m === 1) {
      if (p[2] > -0.06 && Math.abs(ax - 0.098 - (1.42 - p[1]) * 0.06) < 0.021 && p[1] > 1.08) c.set('#17343e');
      else if (p[2] > 0 && ax < 0.006) c.set('#5e1712');
      else if (Math.abs(p[1] - 1.005) < 0.017) c.set('#17343e');
      else if (ax < 0.07 && p[1] > 1.452) c.set('#8e241c');
    }
    if (m === 2 && p[1] < 0.215) c.set('#8f8a7a');
    if (m === 3 && p[2] > 0.05 && ax > 0.085 && ax < 0.13 && p[1] > 0.06 && Math.sin(p[1] * 190) > 0.3) c.set('#c9b48a');
    if (m === 8 && Math.abs(p[1] - 1.41) < 0.009) c.set('#0f2f3a');
    if (m === 7 && Math.abs(p[1] - 1.722) < 0.011) c.set('#5a4630');
    col.push(c.r, c.g, c.b);
    let w;
    if (m >= 8) w = [['chest', 1]];
    else if (m === 7 || m === 6) w = [['head', 1]];
    else {
      w = BONES.map((b, k) => {
        let d = Math.max(0, cap(p, seg[k][0], seg[k][1], 0));
        if (/[LR]$/.test(b) && (b.endsWith('L') ? p[0] < -0.012 : p[0] > 0.012)) d += 0.4;
        if (/^(th|sh|ft)/.test(b) && (m === 1 || m === 5)) d += 0.5;
        if (/^(ua|fa|ha)/.test(b) && (m === 2 || m === 3 || m === 4)) d += 0.5;
        if (/^(ua|fa|ha)/.test(b) && m === 1 && ax < 0.15) d += (0.15 - ax) * 2;
        return [b, 1 / (d ** 3 + 2e-6)];
      })
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4);
      if (m === 5 && p[1] > 1.55) w = [['head', 1]];
    }
    const t = w.reduce((s, q) => s + q[1], 0);
    for (let k = 0; k < 4; k++) {
      si.push(w[k] ? BONES.indexOf(w[k][0]) : 0);
      sw.push(w[k] ? w[k][1] / t : 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(ix);
  return g;
}
export class Hiker {
  constructor(parent) {
    this.root = new THREE.Group();
    parent.add(this.root);
    this.b = {};
    const list = BONES.map(k => {
      const b = new THREE.Bone();
      b.name = k;
      this.b[k] = b;
      return b;
    });
    for (const k of BONES) {
      const p = PARENT[k],
        o = p ? J[p] : [0, 0, 0];
      this.b[k].position.set(J[k][0] - o[0], J[k][1] - o[1], J[k][2] - o[2]);
      if (p) this.b[p].add(this.b[k]);
    }
    const vs =
      '#include <common>\n#include <skinning_pars_vertex>\nattribute vec3 color; varying vec3 vP,vN,vC; varying vec3 vL; void main(){ vec3 objectNormal=normal, transformed=position; #include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>\n vec4 w=modelMatrix*vec4(transformed,1.); vP=w.xyz; vN=mat3(modelMatrix)*objectNormal; vC=color; vL=position; gl_Position=projectionMatrix*viewMatrix*w; }'.replace(
        / (#include)/g,
        '\n$1',
      );
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: vs,
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        ${GLSL_LIGHT}
        ${GLSL_SURF}
        varying vec3 vP,vN,vC,vL;
        void main() {
          vec3 n=normalize(vN);
          float w=vnoise(vL.xy*210.+vL.z*160.)*.5+vnoise(vL.yz*46.)*.5;
          vec3 v=normalize(uEye-vP);
          float rim=pow(1.-max(dot(n,v),0.),4.)*.25;
          gl_FragColor=vec4(lit(vC*(.80+.36*w)*(1.+rim),n,vP,mix(.6,1.,n.y*.5+.5),.06,vec3(0.),0.),1.);
        }
      `,
    });
    const m = (this.mesh = new THREE.SkinnedMesh(body(), mat));
    m.frustumCulled = false;
    m.add(this.b.pelvis);
    this.root.add(m);
    this.root.updateMatrixWorld(true);
    m.bind(new THREE.Skeleton(list));
    m.userData = {
      col: mat,
      dep: new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: vs, fragmentShader: 'void main(){gl_FragColor=vec4(1.);}' }),
    };
    this.poles = ['L', 'R'].map(s => {
      const k = new Kit();
      k.beam(V(0, 0.06, 0), V(0, -1.02, 0), 0.017, '#3b3f42', M.paint);
      k.box(0, 0.02, 0, 0.03, 0.12, 0.03, '#1a1a1a');
      k.box(0, -0.98, 0, 0.06, 0.012, 0.06, '#222');
      const p = k.mesh();
      p.frustumCulled = false;
      p.userData = { col: p.material, dep: depthMaterial() };
      this.b['ha' + s].add(p);
      p.position.set(0, -0.05, 0.02);
      return p;
    });
    this.ph = 0;
    this.q = 0;
    this.pit = 0;
    this.amp = 0;
  }
  /** s: journey state, v: ground speed m/s, ground(x,z) */
  update(s, v, dt, ground) {
    const walk = s.state === 'walk' && v > 0.05;
    this.amp = damp(this.amp, walk ? 1 : 0, 6, dt);
    const stride = 0.78 + 0.1 * clamp(v - 1, 0, 1),
      cyc = clamp(v / (2 * stride), 0, 1.9);
    this.ph = (this.ph + cyc * dt) % 1;
    const r = this.root,
      h = Math.atan2(s.h.x, s.h.z);
    this.q += Math.atan2(Math.sin(h - this.q), Math.cos(h - this.q)) * (1 - Math.exp(-7 * dt));
    if (Math.abs(Math.atan2(Math.sin(h - this.q), Math.cos(h - this.q))) > 2) this.q = h;
    const f = V(Math.sin(this.q), 0, Math.cos(this.q)),
      rt = V(f.z, 0, -f.x),
      A = this.amp,
      g0 = ground(s.p.x, s.p.z),
      B = this.b,
      foot = {};
    r.position.set(s.p.x, 0, s.p.z);
    r.rotation.set(0, this.q, 0);
    for (const [k, o, side] of [
      ['L', 0, 1],
      ['R', 0.5, -1],
    ]) {
      const p = (this.ph + o) % 1,
        st = 0.6;
      let z,
        y = 0,
        roll = 0;
      if (p < st) {
        z = lerp(0.5, -0.5, p / st) * stride;
        roll = p > st - 0.16 ? (-(p - st + 0.16) / 0.16) * 0.75 : 0;
        y = p > st - 0.16 ? 0.05 * ((p - st + 0.16) / 0.16) : 0;
      } else {
        const u = (p - st) / (1 - st);
        z = lerp(-0.5, 0.5, u * u * (3 - 2 * u)) * stride;
        y = 0.05 * (1 - u) + Math.sin(Math.PI * u) * 0.115;
        roll = lerp(-0.75, 0.28, u);
      }
      z *= A;
      const x = side * 0.1,
        gx = s.p.x + f.x * z + rt.x * x,
        gz = s.p.z + f.z * z + rt.z * x;
      foot[k] = {
        x,
        z: z - 0.012,
        y: ground(gx, gz) + y * A + 0.09,
        roll: roll * A,
        tilt: Math.atan2(ground(gx + f.x * 0.12, gz + f.z * 0.12) - ground(gx - f.x * 0.12, gz - f.z * 0.12), 0.24),
      };
    }
    const lowest = Math.min(foot.L.y, foot.R.y) - 0.09,
      slope = clamp((ground(s.p.x + f.x * 0.6, s.p.z + f.z * 0.6) - ground(s.p.x - f.x * 0.6, s.p.z - f.z * 0.6)) / 1.2, -0.8, 0.8),
      bob = Math.cos(this.ph * 2 * TAU) * 0.016 * A;
    this.hip = damp(Math.abs((this.hip ?? 1e9) - g0) > 3 ? g0 + 0.93 : this.hip, Math.min(lowest + 0.945, g0 + 0.935) + bob, 14, dt);
    this.pit = damp(this.pit, 0.07 * A + Math.max(slope, -0.12) * 0.32, 4, dt);
    B.pelvis.position.set(Math.sin(this.ph * TAU) * 0.018 * A, this.hip, 0);
    B.pelvis.rotation.set(this.pit * 0.5, Math.sin(this.ph * TAU + 0.4) * 0.09 * A, 0);
    B.spine.rotation.set(this.pit * 0.45, -Math.sin(this.ph * TAU + 0.4) * 0.07 * A, 0);
    B.chest.rotation.set(this.pit * 0.4 + (1 - A) * Math.sin(U.uTime.value * 1.5) * 0.008, -Math.sin(this.ph * TAU + 0.4) * 0.07 * A, 0);
    B.head.rotation.set(-this.pit * 0.8, Math.sin(U.uTime.value * 0.31) * 0.22 * (1 - A * 0.5), 0);
    for (const k of ['L', 'R']) {
      const t = foot[k],
        a = B['th' + k],
        b = B['sh' + k],
        c = B['ft' + k],
        l1 = 0.43,
        l2 = 0.411,
        dy = t.y - (this.hip - 0.03),
        dz = t.z,
        D = clamp(Math.hypot(dy, dz), 0.3, l1 + l2 - 0.002),
        base = Math.atan2(-dz, -dy),
        kn = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1)),
        kk = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
      a.rotation.set(base - kn - B.pelvis.rotation.x, -B.pelvis.rotation.y, 0);
      b.rotation.set(kk, 0, 0);
      c.rotation.set(-(base - kn + kk) - t.roll * -1 * 1 - t.tilt * 0.9, 0, 0);
    }
    for (const [k, o, e] of [
      ['L', 0.5, 1],
      ['R', 0, -1],
    ]) {
      const w = Math.cos((this.ph + o) * TAU);
      B['ua' + k].rotation.set(-0.28 - w * 0.42 * A, 0, e * 0.1);
      B['fa' + k].rotation.set(-0.85 - 0.22 * w * A, 0, -e * 0.08);
      B['ha' + k].rotation.set(0.62 + 0.3 * w * A, 0, 0);
    }
    this.root.updateMatrixWorld(true);
    this.poles.forEach((p, i) => {
      const w = Math.cos((this.ph + (i ? 0 : 0.5)) * TAU),
        up = Math.max(0, Math.sin((this.ph + (i ? 0 : 0.5)) * TAU + 0.3)) * 0.09 * A,
        H = p.parent.getWorldPosition(V()),
        T = V(H.x, 0, H.z)
          .addScaledVector(f, -0.34 + 0.24 * w * A)
          .addScaledVector(rt, (i ? -1 : 1) * 0.05);
      T.y = ground(T.x, T.z) + up;
      const D = T.sub(H),
        L = D.length(),
        q = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), D.normalize());
      p.quaternion.copy(p.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(q);
      p.scale.y = clamp(L / 1.0, 0.75, 1.35);
      p.updateMatrixWorld(true);
    }); // tips touch the ground
  }
}

/* ---------- lifts ---------- */
const own = k => {
  const m = k.mesh();
  m.frustumCulled = false;
  m.userData = { col: m.material, dep: depthMaterial() };
  return m;
};
/** position at distance d along a leg; before the start and past the end it runs straight on, for the tail of a train */
const along = (l, d, y = l.y) => {
  const q = d / l.step,
    i = clamp(Math.floor(q), 0, l.n - 2),
    f = q - i;
  return V(mix(l.x[i], l.x[i + 1], f), mix(y[i], y[i + 1], f), mix(l.z[i], l.z[i + 1], f));
};
const DROP = 2.45; // cabin floor below its axle

function cabin() {
  const c = new Kit(),
    y = -DROP;
  for (const [a, b] of [
    [
      [0, 1.95, 0],
      [0.42, 1.55, 0],
    ],
    [
      [0.42, 1.55, 0],
      [0.46, 0.55, 0],
    ],
    [
      [0.46, 0.55, 0],
      [0, -0.28, 0],
    ],
  ])
    c.beam(V(...a), V(...b), 0.11, '#8f979c', M.paint);
  c.box(0, 1.85, 0, 0.2, 0.26, 0.85, '#2c2f31', M.paint);
  const R = [
      [-0.02, 0.55, 0.66, 0],
      [0.06, 0.74, 0.88, 0],
      [0.3, 0.86, 1.02, 0],
      [0.52, 0.9, 1.07, 1],
      [0.64, 0.915, 1.085, 2],
      [1.15, 0.93, 1.1, 2],
      [1.62, 0.9, 1.06, 2],
      [1.72, 0.885, 1.045, 1],
      [1.96, 0.78, 0.92, 0],
      [2.12, 0.55, 0.64, 0],
      [2.17, 0.1, 0.1, 0],
    ],
    S = 56,
    nf = p => V(p.x ** 3 / 0.75, ((p.y - y - 1.05) / 1.1) ** 5, p.z ** 3 / 1.46).normalize(),
    at = (r, i) => {
      const q = (i / S) * TAU,
        C = Math.cos(q),
        s = Math.sin(q),
        e = Math.pow(Math.abs(C) ** 4 + Math.abs(s) ** 4, -0.25);
      return V(C * e * r[1], y + r[0], s * e * r[2]);
    }; // rounded cabin, black glass between coloured bands
  for (let j = 1; j < R.length; j++)
    for (let i = 0; i < S; i++) {
      const k0 = R[j - 1][3],
        k1 = R[j][3],
        glass = k0 === 2 && k1 === 2,
        post = i % 14 === 6;
      c.poly(
        [at(R[j - 1], i + 1), at(R[j - 1], i), at(R[j], i), at(R[j], i + 1)],
        glass && !post ? '#111' : k0 + k1 >= 2 && !glass ? '#c23a2c' : '#15171a',
        glass && !post ? M.glass : M.paint,
        null,
        nf,
      );
    }
  c.box(-0.98, y + 0.22, 0, 0.1, 0.3, 1.1, '#22262a', M.paint);
  return own(c);
}
/** a ropeway along one leg: ropes, towers and cabins that keep moving */
class Lift {
  constructor(l, g) {
    this.l = l;
    const at = d => along(l, clamp(d, 0, l.len), l.cable),
      a = at(0),
      b = at(l.len),
      dir = V(b.x - a.x, 0, b.z - a.z).normalize(),
      side = (this.side = V(dir.z, 0, -dir.x)),
      k = new Kit();
    this.at = at;
    this.yaw = Math.atan2(dir.x, dir.z);
    for (const s of [-1, 1])
      for (let d = 0; d < l.len; d += 12)
        k.beam(at(d).addScaledVector(side, s * 2.4), at(Math.min(l.len, d + 12)).addScaledVector(side, s * 2.4), 0.055, '#2a2c2e');
    for (const d of l.pylons) {
      if (d < 60 || d > l.len - 60) continue;
      const t = at(d),
        off = (p, u, v, y) => p.clone().addScaledVector(dir, u).addScaledVector(side, v).setY(y);
      k.beam(V(t.x, l.base[Math.round(d / l.step)] - 2, t.z), V(t.x, t.y + 0.5, t.z), 0.62, '#7f878d', M.paint);
      k.beam(off(t, 0, -3.1, t.y + 0.55), off(t, 0, 3.1, t.y + 0.55), 0.32, '#7f878d', M.paint);
      for (const s of [-1, 1]) {
        k.beam(off(t, -1.7, s * 2.4, t.y + 0.3), off(t, 1.7, s * 2.4, t.y + 0.3), 0.14, '#7f878d', M.paint);
        for (let q = -3; q <= 3; q++)
          for (let u = 0; u < 8; u++) {
            const A = (u / 8) * TAU,
              B = ((u + 1) / 8) * TAU,
              w = r => off(t, q * 0.52 + Math.cos(r) * 0.2, s * 2.4, t.y - 0.14 + Math.sin(r) * 0.2);
            k.beam(w(A), w(B), 0.075, '#24272a', M.paint);
          }
      }
    }
    this.line = own(k);
    this.line.userData.far = true;
    g.add(this.line);
    const one = cabin();
    this.n = Math.max(1, Math.floor(l.len / 105));
    this.cabs = Array.from({ length: this.n * 2 }, (_, i) => {
      const m = i ? new THREE.Mesh(one.geometry, one.material) : one;
      m.frustumCulled = false;
      m.userData = one.userData;
      m.i = i;
      g.add(m);
      return m;
    });
    one.material = builtMaterial(); // the traveller sits in this one, so its glass opens in the Eyes view
    one.userData = { col: one.material, dep: one.userData.dep };
  }
  /** s: distance of the traveller's cabin, or null */
  update(s, dt, e, open) {
    const { l, n } = this,
      L = l.len,
      t = U.uTime.value,
      near = Math.abs(e.x - l.x[0]) < 9000 && Math.abs(e.z - l.z[0]) < 9000;
    this.line.visible = near;
    this.run = s ?? ((this.run ?? 0) + dt * 5) % L;
    this.cabs[0].material.uniforms.uIn.value = open ? 1 : 0;
    for (const m of this.cabs) {
      const up = m.i < n,
        d = (((((up ? m.i : m.i - n) * L) / n + (up ? this.run : L - this.run)) % L) + L) % L;
      m.position.copy(this.at(d)).addScaledVector(this.side, up ? -2.4 : 2.4);
      m.position.y -= 1.95;
      m.rotation.set(Math.sin(t * 1.1 + m.i) * 0.015, this.yaw, Math.sin(t * 0.8 + m.i * 2) * 0.02);
      m.visible = near && m.position.distanceTo(e) < 5000;
    }
  }
  seat(s, out) {
    out.copy(this.at(s)).addScaledVector(this.side, -2.4);
    out.y -= 1.95 + DROP - 1.42;
    return out;
  }
}

/** rails on sleepers along a train leg */
function rails(l) {
  const k = new Kit(),
    side = d =>
      along(l, d + 2)
        .sub(along(l, d - 2))
        .setY(0)
        .normalize()
        .applyAxisAngle(V(0, 1, 0), Math.PI / 2),
    at = (d, s, y) =>
      along(l, d)
        .addScaledVector(side(d), s)
        .add(V(0, y, 0));
  for (let d = 0; d < l.len; d += 5)
    for (const s of [-0.75, 0.75]) k.beam(at(d, s, 0.1), at(Math.min(l.len, d + 5), s, 0.1), 0.08, '#77706a', M.paint);
  // ponytail: one mesh with every sleeper; long lines go without them, split into stretches if that shows
  if (l.len < 15000) for (let d = 0; d < l.len; d += 0.65) k.beam(at(d, -1.25, -0.06), at(d, 1.25, -0.06), 0.2, '#5d4f42', M.planks);
  const m = own(k);
  m.userData.far = true;
  return m;
}
/* ---------- bus, car, train, boat: built along +x ---------- */
function wheel(k, x, z, R) {
  const n = 14,
    s = Math.sign(z),
    o = s > 0 ? q => q : q => q.reverse();
  for (let i = 0; i < n; i++) {
    const P = (g, r, d) => V(x + Math.cos((g / n) * TAU) * r, R + Math.sin((g / n) * TAU) * r, z + s * d);
    k.poly(o([P(i, 0, 0), P(i, R, 0), P(i + 1, R, 0)]), '#141414', M.plain);
    k.poly(o([P(i, 0, 0.01), P(i, R * 0.54, 0.01), P(i + 1, R * 0.54, 0.01)]), '#8d9294', M.paint);
  }
}
function bus(k) {
  const w = '#eef0ee',
    L = 12,
    W = 2.5;
  k.box(0, 0.38, 0, L, 0.82, W, w, M.paint);
  k.box(0, 0.52, 0, L + 0.02, 0.3, W + 0.02, '#2c6f8a', M.paint);
  k.box(0, 1.2, 0, L - 0.06, 1.12, W - 0.05, '#111', M.glass);
  for (let x = -L / 2 + 0.25; x <= L / 2; x += 1.55) for (const s of [-1, 1]) k.box(x, 1.2, s * (W / 2 - 0.02), 0.09, 1.12, 0.05, '#1b1d1f', M.paint);
  k.box(0, 2.32, 0, L, 0.52, W, w, M.paint);
  k.box(-1, 2.84, 0, 5, 0.22, 1.7, '#dfe2e0', M.paint);
  k.box(L / 2 - 0.02, 2.36, 0, 0.06, 0.34, 1.7, '#111', M.plain);
  k.box(L / 2, 2.42, 0, 0.04, 0.2, 1.3, '#ffb224', M.lamp);
  for (const s of [-1, 1]) {
    k.box(L / 2, 0.62, s * 0.95, 0.06, 0.2, 0.32, '#fff1cf', M.lamp);
    k.box(-L / 2, 0.62, s * 1.05, 0.06, 0.3, 0.16, '#a01010', M.lamp);
    k.box(L / 2 + 0.15, 2.2, s * 1.35, 0.14, 0.5, 0.22, '#111');
    for (const x of [-3.4, 3.7]) wheel(k, x, s * (W / 2 + 0.02), 0.5);
  }
}
function car(k) {
  const c = '#e9ebea',
    side = [
      [-2.15, 0.95],
      [-1.95, 1.62],
      [0.35, 1.62],
      [1.15, 1.02],
    ];
  k.box(0, 0.34, 0, 4.5, 0.62, 1.84, c, M.paint);
  k.box(1.65, 0.94, 0, 1.15, 0.08, 1.7, c, M.paint);
  for (const s of [-1, 1]) {
    const p = side.map(([x, y]) => V(x, y, s * (y > 1.2 ? 0.72 : 0.88)));
    k.poly(s > 0 ? [p[0], p[3], p[2], p[1]] : [p[0], p[1], p[2], p[3]], '#111', M.glass);
    for (const x of [-1.55, 1.45]) wheel(k, x, s * 0.93, 0.37);
    k.box(2.25, 0.62, s * 0.66, 0.05, 0.18, 0.34, '#fff1cf', M.lamp);
    k.box(-2.25, 0.62, s * 0.7, 0.05, 0.18, 0.24, '#a01010', M.lamp);
    k.beam(V(-0.75, 0.95, s * 0.89), V(-0.75, 1.62, s * 0.73), 0.07, '#1b1d1f', M.paint);
  }
  const q = (i, s) => V(side[i][0], side[i][1], s * (side[i][1] > 1.2 ? 0.72 : 0.88));
  k.poly([q(3, 1), q(3, -1), q(2, -1), q(2, 1)], '#111', M.glass);
  k.poly([q(0, -1), q(0, 1), q(1, 1), q(1, -1)], '#111', M.glass);
  k.box(-0.8, 1.6, 0, 2.34, 0.07, 1.48, c, M.paint);
}
function coach(k) {
  const L = 25.6,
    c = '#a3202c';
  k.box(0, 1.1, 0, L, 0.95, 2.85, c, M.paint);
  k.box(0, 2.05, 0, L - 0.1, 0.9, 2.8, '#111', M.glass);
  for (let q = -L / 2 + 1; q < L / 2; q += 2.05) for (const s of [-1, 1]) k.box(q, 2.05, s * 1.4, 0.5, 0.9, 0.06, c, M.paint);
  k.box(0, 2.95, 0, L, 0.5, 2.8, c, M.paint);
  k.box(0, 3.45, 0, L - 0.2, 0.35, 2.2, '#5b5f62', M.paint);
  k.box(0, 0.35, 0, L - 3, 0.7, 2.2, '#26282a');
  for (const s of [-1, 1]) k.box(L / 2, 1.25, s * 0.95, 0.06, 0.22, 0.3, '#fff1cf', M.lamp);
}
function boat(k) {
  // lake ferry: hull, long cabin, open deck in front of the bridge
  const w = '#eef0ee',
    H = [
      [-9.5, 2.5],
      [4, 2.7],
      [7.6, 1.7],
      [10, 0],
    ],
    ring = [
      ...H,
      ...H.slice(0, 3)
        .reverse()
        .map(([x, z]) => [x, -z]),
    ],
    P = ([x, z], y, r = 1) => V(x * (1 - (1 - r) * 0.4), y, z * r);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    for (const [y0, y1, r0, r1, c] of [
      [-0.8, 0.5, 0.8, 0.94, '#1d3f5e'],
      [0.5, 1.5, 0.94, 1, w],
    ])
      k.poly([P(a, y0, r0), P(b, y0, r0), P(b, y1, r1), P(a, y1, r1)], c, M.paint);
    k.beam(P(a, 2.45), P(b, 2.45), 0.06, '#c9ced0', M.paint);
    k.beam(P(a, 1.5), P(a, 2.45), 0.06, '#c9ced0', M.paint);
  }
  k.poly(
    ring.map(p => P(p, 1.42)),
    '#a58a62',
    M.planks,
  );
  k.box(-3, 1.4, 0, 10.5, 0.75, 4.2, w, M.paint);
  k.box(-3, 2.15, 0, 10.4, 0.95, 4.1, '#111', M.glass);
  for (let x = -8; x <= 2.1; x += 1.45) for (const s of [-1, 1]) k.box(x, 2.15, s * 2.06, 0.14, 0.95, 0.06, w, M.paint);
  k.box(-3, 3.1, 0, 10.9, 0.16, 4.5, w, M.paint);
  k.box(-7, 3.26, 0, 1.2, 1.5, 1.2, '#1d3f5e', M.paint);
}
/** make: what it looks like; n, gap: how many in a row and how far apart; axle: from the middle to the points that rest on the ground; seat: eyes this far ahead of the middle and this high above the ground (boat: water) */
const RIDES = {
  bus: { make: bus, n: 1, gap: 0, axle: 4, seat: [5.1, 1.88] },
  car: { make: car, n: 1, gap: 0, axle: 1.5, seat: [0.1, 1.4] },
  train: { make: coach, n: 4, gap: 26.2, axle: 9, seat: [12.2, 2.55] },
  boat: { make: boat, n: 1, gap: 0, axle: 6, seat: [5.4, 3.05] },
};

export class Movers {
  /** beds: places where the hiker disappears indoors for the night, as [x, z] */
  constructor(scene, journey, ground, beds) {
    this.g = new THREE.Group();
    scene.add(this.g);
    this.J = journey;
    this.ground = ground;
    this.beds = beds;
    this.hiker = new Hiker(this.g);
    this.lifts = new Map();
    this.cars = {};
    for (const l of journey.legs) {
      if (l.kind === 'train') this.g.add(rails(l));
      if (l.kind === 'gondola') this.lifts.set(l, new Lift(l, this.g));
      else if (RIDES[l.kind] && !this.cars[l.kind]) {
        const k = new Kit();
        RIDES[l.kind].make(k);
        const m = own(k);
        m.material.uniforms.uLamp = { value: 0.02 };
        this.cars[l.kind] = Array.from({ length: RIDES[l.kind].n }, (_, i) => {
          const q = i ? new THREE.Mesh(m.geometry, m.material) : m;
          q.frustumCulled = false;
          q.userData = m.userData;
          this.g.add(q);
          return q;
        });
      }
    }
  }
  /** the leg being ridden, or the one whose vehicle is waiting */
  #ride(s) {
    const l = s.wait ? (s.night ? null : s.wait) : s.leg;
    return l && l.kind !== 'walk' ? l : null;
  }
  update(s, v, dt, cam) {
    const e = cam.position,
      G = this.ground,
      P = s.p,
      l = this.#ride(s),
      riding = l === s.leg,
      seat = riding ? this.inside : null;
    this.inside = null;
    const home = s.night || (s.leg.trek && (s.s < 6 || s.leg.len - s.s < 6) && this.beds.some(b => Math.hypot(b[0] - P.x, b[1] - P.z) < 45));
    this.hiker.root.visible = !riding && !home && P.distanceTo(e) < 900 && P.distanceTo(e) > 0.95;
    if (this.hiker.root.visible) this.hiker.update(s, v, dt, G);
    for (const [q, lift] of this.lifts) lift.update(q === s.leg && !s.wait ? s.s : null, dt, e, seat != null && q === l);
    for (const kind in this.cars) {
      const on = l?.kind === kind,
        R = RIDES[kind],
        y = p => (kind === 'boat' ? p.y : G(p.x, p.z));
      this.cars[kind].forEach((m, i) => {
        m.visible = on && !(i && seat != null);
        if (!m.visible) return;
        m.material.uniforms.uIn.value = seat != null ? 1 : 0;
        const d = clamp(riding ? s.s : 0, Math.min(R.axle, l.len / 2), Math.max(l.len - R.axle, l.len / 2)) - i * R.gap,
          a = along(l, d - R.axle),
          b = along(l, d + R.axle);
        a.y = y(a);
        b.y = y(b);
        m.position.copy(a).lerp(b, 0.5);
        b.sub(a);
        m.rotation.set(0, Math.atan2(-b.z, b.x), Math.atan2(b.y, Math.hypot(b.x, b.z)), 'YZX');
        if (kind === 'boat') m.rotation.x = Math.sin(U.uTime.value * 0.9) * 0.012;
        if (seat != null) {
          m.position.set(P.x, e.y - R.seat[1] - R.seat[0] * this.tilt, P.z); // held to the passenger's eyes, so the frame does not shake against the road
          m.rotation.set(0, seat + Math.PI / 2, Math.atan(this.tilt), 'YZX');
        }
      });
    }
  }
  /** where a passenger's eyes are, for the Eyes view; null on foot */
  seat(s, head, out) {
    const l = s.wait ? null : s.leg;
    if (!l || l.kind === 'walk') return null;
    this.inside = head; // used up by the next update, so it ends with the Eyes view
    if (l.kind === 'gondola') return this.lifts.get(l).seat(s.s, out);
    const [ahead, up] = RIDES[l.kind].seat,
      r = RIDES[l.kind].axle,
      G = this.ground,
      p = s.p,
      x = -Math.sin(head),
      z = -Math.cos(head),
      y = l.kind === 'boat' ? p.y : Math.max(p.y, (G(p.x + x * r, p.z + z * r) + G(p.x - x * r, p.z - z * r)) / 2);
    this.tilt = l.kind === 'boat' ? 0 : clamp((along(l, Math.min(l.len, s.s + r)).y - along(l, Math.max(0, s.s - r)).y) / (2 * r), -0.4, 0.4); // the front seat rises with the road
    return out.set(p.x + x * ahead, y + up + ahead * this.tilt, p.z + z * ahead);
  }
  castInto(cam, r, i, R) {
    const e = U.uEye.value,
      was = [],
      all = [...this.g.children.filter(m => m.isMesh), this.hiker.mesh, ...this.hiker.poles];
    for (const m of all) {
      was.push(m.visible);
      m.material = m.userData.dep;
      if (m.parent === this.g && !m.userData.far && m.position.distanceTo(e) > R * 2.5) m.visible = false;
    }
    r.render(this.g, cam);
    all.forEach((m, k) => {
      m.visible = was[k];
      m.material = m.userData.col;
    });
  }
}
