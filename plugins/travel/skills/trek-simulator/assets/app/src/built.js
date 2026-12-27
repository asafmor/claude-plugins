import * as THREE from 'three';
import { U, ROOT, GLSL_LIGHT } from './shared.js';
import { MODELS } from './models.js';
import { TREK } from './config.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  C = h => new THREE.Color(h);
/** look.houses: stone in trek.yaml: rubble or whitewash, painted window frames, metal roofs. Otherwise Alpine houses with shutters and balconies */
const STONE = TREK.look?.houses === 'stone';
/* materials */ export const M = {
  planks: 1,
  shingle: 2,
  roof: 3,
  seam: 4,
  plaster: 5,
  stone: 6,
  glass: 7,
  logs: 8,
  plain: 9,
  diamond: 10,
  cross: 11,
  band: 12,
  lamp: 13,
  paint: 14,
};

export const GLSL_SURF = /* glsl */ `
  uniform highp sampler2DArray uDetA,uDetN;
  uniform samplerCube uSkyCube;
  /** m: material, u: metres (0..1 on shutters), returns albedo; gl = gloss, em = lamp light */
  vec3 surf(float m, vec2 u, vec3 c, float seed, float d, out float gl, out vec3 em, inout vec3 n) {
    gl=0.;
    em=vec3(0.);
    float far=smoothstep(60.,260.,d);
    if(m<1.5) {
      far=max(far,smoothstep(.22,.55,fwidth(u.x)/.17));
      vec4 t=texture(uDetA,vec3(u.yx*vec2(.40,.62),6.));
      float g=smoothstep(.0,.07,abs(fract(u.x/.17)-.5)*2.-.0)*.0+smoothstep(.96,.84,abs(fract(u.x/.17)-.5)*2.);
      return c*mix(t.rgb*2.*mix(.45,1.,g)*(.86+.28*h21(vec2(floor(u.x/.17),seed))),vec3(.92),far);
    }
    if(m<2.5) {
      vec4 t=texture(uDetA,vec3(u*.42,7.));
      return c*mix(t.rgb*2.*(.45+.75*t.a),vec3(.85),far);
    }
    if(m<3.5) {
      vec4 t=texture(uDetA,vec3(u*.34,7.)), t2=texture(uDetA,vec3(u.yx*.071+seed*.37,7.));
      t=mix(t,t2,.55);
      float row=fract(u.y/.24);
      gl=.12;
      return c*mix(t.rgb*2.*(.5+.7*t.a)*mix(.72,1.05,row),vec3(.9),far)*(.9+.2*vnoise(u*.7+seed));
    }
    if(m<4.5) {
      float s=abs(fract(u.x/.52)-.5)*2.;
      gl=.35;
      return c*mix(mix(1.,.62,smoothstep(.90,.97,s))*(.93+.12*vnoise(u*1.3)),1.,far);
    }
    if(m<5.5) {
      return c*(.90+.14*vnoise(u*2.3+seed)+.08*vnoise(u*19.))*mix(.80,1.,smoothstep(0.,1.1,u.y+vnoise(u*3.)*.5));
    }
    if(m<6.5) {
      vec4 t=texture(uDetA,vec3(u*.52,1.));
      return c*t.rgb*2.*(.35+.85*t.a);
    }
    if(m<7.5) {
      gl=1.;
      em=vec3(1.,.50,.17);
      return vec3(.020,.023,.026);
    }
    if(m<8.5) {
      vec4 t=texture(uDetA,vec3(u*vec2(.40,.62),6.));
      float r=fract(u.y/.26)-.5;
      return c*mix(t.rgb*2.*mix(.32,1.12,sqrt(max(0.,1.-r*r*3.9))),vec3(.88),far);
    }
    if(m<9.5||m>13.5) {
      gl=m>13.5?.45:0.;
      return c;
    }
    vec2 q=abs(u-.5)*2.;
    float a=max(fwidth(q.x+q.y),1e-3);
    if(m<10.5) return mix(vec3(.62,.60,.55),c,smoothstep(a,-a,q.x*1.05+q.y*.98-1.));
    if(m<11.5) return mix(vec3(.62,.60,.55),c,smoothstep(.17+a,.17-a,abs(q.x-q.y)));
    if(m<12.5) return mix(vec3(.62,.60,.55),c,step(.34,q.y));
    gl=0.;
    em=vec3(1.,.62,.28)*3.;
    return c;
  }
  vec3 lit(vec3 alb, vec3 n, vec3 p, float ao, float gl, vec3 em, float lamp) {
    vec3 v=normalize(uEye-p);
    float nl=max(dot(n,uSunDir),0.), s=nl>0.?terrainSun(p):0.;
    if(s>0.) s*=cloudSun(p);
    if(s>0.) s*=nearSun(p,n);
    vec3 c=alb*(uSunE*s*nl+skyLight(n,ao));
    if(gl>0.) {
      vec3 r=reflect(-v,n);
      float f=(mix(.04,.16,step(.9,gl))+.84*pow(1.-max(dot(n,v),0.),5.))*gl;
      r.y=abs(r.y)+.02;
      vec3 h=normalize(v+uSunDir);
      float k=mix(20.,420.,gl*gl);
      vec3 env=mix(vec3(.045,.06,.04)*(uSunE*.6+uSkyE),textureLod(uSkyCube,normalize(r+vec3(0.,.12,0.)),mix(5.,1.5,gl)).rgb,smoothstep(.10,.34,r.y));
      c=mix(c,env,f*ao)+uSunE*s*f*pow(max(dot(n,h),0.),k)*k*.12;
    }
    return haze(c+em*lamp,p);
  }
`;
const VS = /* glsl */ `
  attribute vec3 color;
  attribute float mat;
  varying vec3 vP,vN,vC;
  varying vec2 vU;
  flat varying float vM;
  void main() {
    vec4 w=modelMatrix*vec4(position,1.);
    vP=w.xyz;
    vN=mat3(modelMatrix)*normal;
    vC=color;
    vU=uv;
    vM=mat;
    gl_Position=projectionMatrix*viewMatrix*w;
  }
`;
const FS = /* glsl */ `
  precision highp sampler2DShadow;
  precision highp sampler2DArray;
  uniform float uLamp,uIn;
  ${GLSL_LIGHT}
  ${GLSL_SURF}
  varying vec3 vP,vN,vC;
  varying vec2 vU;
  flat varying float vM;
  void main() {
    if(uIn>.5&&abs(vM-7.)<.5) discard;
    vec3 n=normalize(vN), em;
    if(!gl_FrontFacing) n=-n;
    float gl;
    vec3 a=surf(vM,vU,vC,3.,distance(vP,uEye),gl,em,n);
    if(uIn>.5) {
      a=vec3(dot(a,vec3(.33)))*.03+.003;
      gl=0.;
    }
    float on=vM<7.5?.35+.65*step(.3,vC.r):1.;
    gl_FragColor=vec4(lit(a,n,vP,mix(.7,1.,n.y*.5+.5),gl,em,uLamp*on*(vM<7.5?uNight:1.)),1.);
  }
`;
export const builtMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { ...U, uLamp: { value: 0 }, uIn: { value: 0 } },
    vertexShader: VS,
    fragmentShader: FS,
    side: THREE.DoubleSide,
  }); // uIn: seen from a seat inside, so the panes are open and the trim is dark
export const depthMaterial = () =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'void main(){ gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }',
    fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }',
  });

/** Small carpentry kit: collects polygons with material codes into one mesh. */
export class Kit {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
    this.c = [];
    this.m = [];
    this.T = new THREE.Matrix4();
  }
  poly(pts, col, mat, uv, nf) {
    const c = col.isColor ? col : C(col),
      q = pts.map(p => p.clone().applyMatrix4(this.T)),
      n = V().subVectors(q[1], q[0]).cross(V().subVectors(q[2], q[0])).normalize(),
      e = V().subVectors(pts[1], pts[0]).normalize(),
      f = V().subVectors(pts[1], pts[0]).cross(V().subVectors(pts[2], pts[0])).normalize().cross(e);
    for (let i = 1; i < q.length - 1; i++)
      for (const k of [0, i, i + 1]) {
        this.p.push(...q[k].toArray());
        this.n.push(...(nf ? nf(pts[k]) : n).toArray());
        this.c.push(c.r, c.g, c.b);
        this.m.push(mat);
        const d = V().subVectors(pts[k], pts[0]);
        this.u.push(...(uv ? uv[k] : [d.dot(e) + pts[0].x + pts[0].z, d.dot(f) + (Math.abs(f.y) > 0.9 ? pts[0].y : 0)]));
      }
  }
  box(x, y, z, sx, sy, sz, col, mat = M.plain) {
    const a = x - sx / 2,
      b = x + sx / 2,
      c = y,
      d = y + sy,
      e = z - sz / 2,
      f = z + sz / 2,
      P = (i, j, k) => V(i ? b : a, j ? d : c, k ? f : e);
    for (const F of [
      [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)],
      [P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0)],
      [P(1, 0, 1), P(1, 0, 0), P(1, 1, 0), P(1, 1, 1)],
      [P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)],
      [P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), P(0, 1, 0)],
      [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)],
    ])
      this.poly(F, col, mat);
  }
  beam(a, b, t, col, mat = M.plain) {
    const d = V().subVectors(b, a),
      L = d.length();
    d.normalize();
    const s = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0).cross(d).normalize(),
      u = V().crossVectors(d, s),
      q = (o, i, j) =>
        o
          .clone()
          .addScaledVector(s, (i * t) / 2)
          .addScaledVector(u, (j * t) / 2);
    for (const [i, j, k, l] of [
      [-1, -1, 1, -1],
      [1, -1, 1, 1],
      [1, 1, -1, 1],
      [-1, 1, -1, -1],
    ])
      this.poly([q(a, i, j), q(b, i, j), q(b, k, l), q(a, k, l)].reverse(), col, mat);
  }
  slab(pts, th, col, mat, under = '#5b4a3a') {
    pts = pts.filter((p, i) => p.distanceTo(pts[(i + 1) % pts.length]) > 1e-3);
    const n = V().subVectors(pts[1], pts[0]).cross(V().subVectors(pts[2], pts[0])).normalize(),
      up = n.y < 0 ? [...pts].reverse() : pts;
    if (n.y < 0) n.negate();
    const t = up.map(p => p.clone().addScaledVector(n, th));
    this.poly(t, col, mat);
    this.poly([...up].reverse(), under, M.planks);
    up.forEach((p, i) => {
      const j = (i + 1) % up.length;
      this.poly([p, up[j], t[j], t[i]], under, M.plain);
    });
  }
  /** gabled house around x (ridge along x); hip = cropped gable share */
  house({
    x = 0,
    z = 0,
    l,
    w,
    y0 = -3,
    st = 0.8,
    e,
    r,
    hip = 0,
    ox = 0.8,
    oz = 0.9,
    wall,
    wm = M.planks,
    stone = '#8d8a84',
    sm = M.stone,
    gable,
    gm,
    roof,
    rm = M.roof,
  }) {
    const L = l / 2,
      W = w / 2,
      s = (r - e) / W,
      yh = r - (r - e) * hip,
      zh = W * hip;
    const Q = (i, y, j) => V(x + i, y, z + j);
    for (const k of [1, -1]) {
      const f = p => (k > 0 ? p : p.reverse());
      this.poly(f([Q(-L, y0, k * W), Q(L, y0, k * W), Q(L, st, k * W), Q(-L, st, k * W)]), stone, sm);
      this.poly(f([Q(-L, st, k * W), Q(L, st, k * W), Q(L, e, k * W), Q(-L, e, k * W)]), wall, wm);
      this.poly(f([Q(k * L, y0, W), Q(k * L, y0, -W), Q(k * L, st, -W), Q(k * L, st, W)]), stone, sm);
      this.poly(f([Q(k * L, st, W), Q(k * L, st, -W), Q(k * L, e, -W), Q(k * L, e, W)]), wall, wm);
      this.poly(f([Q(k * L, e, W), Q(k * L, e, -W), Q(k * L, yh, -zh - 0.001), Q(k * L, yh, zh + 0.001)]), gable ?? wall, gm ?? wm);
      const X = L + ox,
        R = X - zh * 1.15 - (hip ? ox * 0.5 : 0);
      this.slab(
        [Q(-X, e - s * oz, k * (W + oz)), Q(X, e - s * oz, k * (W + oz)), Q(X, yh, k * zh), Q(R, r, 0), Q(-R, r, 0), Q(-X, yh, k * zh)],
        0.17,
        roof,
        rm,
      );
      if (hip) this.slab([Q(k * X, yh, k * zh), Q(k * X, yh, -k * zh), Q(k * R, r, 0)], 0.17, roof, rm);
    }
    return { x, z, L, W, e, r, s, yh, zh };
  }
  /** side: 'z+','z-','x+','x-' of a house h; a = positions along the wall, y = sill */
  windows(h, side, y, a, w = 0.8, H = 1, o = {}) {
    const k = side[1] === '+' ? 1 : -1,
      F = (t, yy, d) => (side[0] === 'z' ? V(h.x + t * k, yy, h.z + k * (h.W + d)) : V(h.x + k * (h.L + d), yy, h.z - t * k)),
      R = (t0, t1, a0, a1, d, col, mat, uv) => this.poly([F(t0, a0, d), F(t1, a0, d), F(t1, a1, d), F(t0, a1, d)], col, mat, uv),
      fr = o.frame ?? '#efe9dc',
      un = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
    for (const c of a) {
      const t = c * k * (side[0] === 'z' ? 1 : -1);
      R(t - w / 2 - 0.09, t + w / 2 + 0.09, y - 0.09, y + H + 0.09, 0.035, fr, M.paint);
      R(t - w / 2, t + w / 2, y, y + H, 0.05, new THREE.Color(Math.abs(Math.sin(c * 12.9 + y * 7.1 + h.x * 3.3)), 0, 0), M.glass);
      R(t - 0.025, t + 0.025, y, y + H, 0.06, fr, M.paint);
      R(t - w / 2, t + w / 2, y + H * 0.62, y + H * 0.62 + 0.045, 0.06, fr, M.paint);
      if (o.shut)
        for (const q of [-1, 1]) {
          const m = t + q * (w * 0.5 + 0.11 + w * 0.26);
          R(m - w * 0.26, m + w * 0.26, y - 0.04, y + H + 0.04, 0.055, o.shut, o.sm ?? M.paint, un);
        }
      if (o.flower) {
        R(t - w / 2 - 0.1, t + w / 2 + 0.1, y - 0.3, y - 0.1, 0.2, '#6a4a2e', M.planks);
        R(t - w / 2 - 0.1, t + w / 2 + 0.1, y - 0.14, y + 0.1, 0.22, '#a3161c', M.shingle);
      }
    }
  }
  door(h, side, y, c, w = 1.05, H = 2.05, col = '#7a2f22', mat = M.planks) {
    const k = side[1] === '+' ? 1 : -1,
      F = (t, yy, d) => (side[0] === 'z' ? V(h.x + t * k, yy, h.z + k * (h.W + d)) : V(h.x + k * (h.L + d), yy, h.z - t * k)),
      t = c * k * (side[0] === 'z' ? 1 : -1);
    this.poly(
      [F(t - w / 2 - 0.1, y, 0.03), F(t + w / 2 + 0.1, y, 0.03), F(t + w / 2 + 0.1, y + H + 0.1, 0.03), F(t - w / 2 - 0.1, y + H + 0.1, 0.03)],
      '#e6dfd0',
      M.paint,
    );
    this.poly([F(t - w / 2, y, 0.05), F(t + w / 2, y, 0.05), F(t + w / 2, y + H, 0.05), F(t - w / 2, y + H, 0.05)], col, mat);
  }
  /** flat-roofed (shed) or gabled dormer on roof side k at x */
  dormer(h, k, x, w, { wall, wm = M.planks, roof, rm = M.roof, gab = false, up = 0.32, n = 1, frame, shut, sm }) {
    const y0 = h.e + (h.r - h.e) * up,
      z0 = h.W * (1 - up),
      H = 1.25,
      yt = y0 + H,
      zb = Math.max(0, h.W - (yt + 0.25 - h.e) / h.s),
      Q = (i, y, j) => V(h.x + i, y, h.z + k * j),
      f = p => (k > 0 ? p : p.reverse());
    this.poly(f([Q(x - w / 2, y0, z0), Q(x + w / 2, y0, z0), Q(x + w / 2, yt, z0), Q(x - w / 2, yt, z0)]), wall, wm);
    for (const q of [-1, 1]) this.poly([Q(x + (q * w) / 2, y0, z0), Q(x + (q * w) / 2, yt, z0), Q(x + (q * w) / 2, yt + 0.2, zb)], wall, wm);
    if (gab) {
      const p = w * 0.42;
      for (const q of [-1, 1])
        this.slab(
          [
            Q(x + q * (w / 2 + 0.22), yt - 0.12, z0 + 0.3),
            Q(x, yt + p, z0 + 0.3),
            Q(x, yt + p, Math.max(0, h.W - (yt + p - h.e) / h.s)),
            Q(x + q * (w / 2 + 0.22), yt - 0.12, Math.max(0, h.W - (yt - 0.12 - h.e) / h.s)),
          ],
          0.1,
          roof,
          rm,
        );
      this.poly(f([Q(x - w / 2, yt, z0), Q(x + w / 2, yt, z0), Q(x, yt + p, z0)]), wall, wm);
    } else
      this.slab(
        [
          Q(x - w / 2 - 0.25, yt, z0 + 0.35),
          Q(x + w / 2 + 0.25, yt, z0 + 0.35),
          Q(x + w / 2 + 0.25, yt + 0.28, zb),
          Q(x - w / 2 - 0.25, yt + 0.28, zb),
        ],
        0.12,
        roof,
        rm,
      );
    const g = { ...h, x: h.x, W: z0 };
    const a = [];
    for (let i = 0; i < n; i++) a.push(x + ((i - (n - 1) / 2) * w) / n);
    this.windows(g, k > 0 ? 'z+' : 'z-', y0 + 0.28, a, Math.min(0.8, (w / n) * 0.62), 0.78, { frame, shut, sm });
  }
  chimney(x, z, y0, y1, s = 0.75) {
    this.box(x, y0, z, s, y1 - y0, s, '#8f867b', M.stone);
    this.box(x, y1, z, s + 0.22, 0.1, s + 0.22, '#55504a');
    this.box(x, y1 + 0.28, z, s + 0.3, 0.07, s + 0.3, '#4b4642');
    for (const a of [-1, 1]) this.box(x + a * s * 0.4, y1 + 0.1, z, 0.08, 0.2, s * 0.8, '#4b4642');
  }
  deck(x0, x1, z0, z1, y, { col = '#8a6844', rail = [1, 1, 1], tables = 3, para = '#1f7a4a', bench = '#b8742c', picket = false, stone = false }) {
    const xm = (x0 + x1) / 2,
      zm = (z0 + z1) / 2,
      sx = x1 - x0,
      sz = Math.abs(z1 - z0),
      s = Math.sign(z1 - z0);
    this.box(xm, y - 0.18, zm, sx, 0.18, sz, col, M.logs);
    if (stone) this.box(xm, y - 3.2, zm, sx - 0.2, 3.02, sz - 0.2, '#8d8a84', M.stone);
    else for (let x = x0 + 0.3; x < x1; x += 2.4) this.box(x, y - 4, z1 - s * 0.3, 0.2, 3.85, 0.2, col, M.planks);
    const run = (a, b) => {
      const L = a.distanceTo(b),
        n = Math.ceil(L / 1.6);
      this.beam(V(a.x, y + 1, a.z), V(b.x, y + 1, b.z), 0.09, col, M.planks);
      for (let i = 0; i <= n; i++) {
        const p = a.clone().lerp(b, i / n);
        this.box(p.x, y, p.z, 0.1, 1.05, 0.1, col, M.planks);
      }
      if (picket) {
        const m = Math.round(L / 0.19);
        for (let i = 0; i <= m; i++) {
          const p = a.clone().lerp(b, i / m);
          this.box(p.x, y + 0.08, p.z, 0.09, 0.9 + 0.06 * (i & 1), 0.035, col, M.planks);
        }
      } else for (const h of [0.35, 0.68]) this.beam(V(a.x, y + h, a.z), V(b.x, y + h, b.z), 0.06, col, M.planks);
    };
    const a = V(x0 + 0.06, 0, z0),
      b = V(x0 + 0.06, 0, z1 - s * 0.06),
      c = V(x1 - 0.06, 0, z1 - s * 0.06),
      d = V(x1 - 0.06, 0, z0);
    if (rail[0]) run(a, b);
    if (rail[1]) run(b, c);
    if (rail[2]) run(c, d);
    for (let i = 0; i < tables; i++) {
      const x = x0 + ((i + 0.5) * sx) / tables,
        z = zm + s * 0.2;
      this.box(x, y + 0.72, z, 2.0, 0.06, 0.68, bench, M.planks);
      for (const q of [-1, 1]) {
        this.box(x, y + 0.43, z + q * 0.62, 2.0, 0.05, 0.28, bench, M.planks);
        this.box(x + q * 0.8, y, z, 0.07, 0.72, 0.5, '#3c3a38');
        for (const r of [-1, 1]) this.box(x + q * 0.8, y, z + r * 0.62, 0.06, 0.43, 0.2, '#3c3a38');
      }
      if (para && i % 2 === 0) {
        this.box(x, y, z, 0.05, 2.5, 0.05, '#e8e4da');
        const R = 1.45,
          t = V(x, y + 2.62, z);
        for (let k = 0; k < 8; k++) {
          const g = (k / 8) * 6.283,
            h = ((k + 1) / 8) * 6.283;
          this.poly(
            [t, V(x + Math.cos(h) * R, y + 2.18, z + Math.sin(h) * R), V(x + Math.cos(g) * R, y + 2.18, z + Math.sin(g) * R)],
            k & 1 && para === '#1f7a4a' ? '#e9e6dc' : para,
            M.plain,
          );
        }
      }
    }
  }
  flag(x, z, y, H, cols) {
    this.box(x, y, z, 0.07, H, 0.07, '#d9d6cf');
    const n = cols.length;
    for (let s = 0; s < 6; s++)
      for (let i = 0; i < n; i++) {
        const w = 0.95 / n,
          f = t => Math.sin(t * 4.2) * 0.13 * t;
        const a = 0.06 + i * w - (i ? 0.012 : 0),
          y1 = y + H - 0.1 - s * 0.42;
        this.poly(
          [
            V(x + a, y1 - 0.42, z + f((s + 1) / 6)),
            V(x + a + w, y1 - 0.42, z + f((s + 1) / 6)),
            V(x + a + w, y1, z + f(s / 6)),
            V(x + a, y1, z + f(s / 6)),
          ],
          cols[i],
          M.plain,
        );
      }
  }
  mesh() {
    const g = new THREE.BufferGeometry(),
      F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(this.p, 3));
    g.setAttribute('normal', new F(this.n, 3));
    g.setAttribute('uv', new F(this.u, 2));
    g.setAttribute('color', new F(this.c, 3));
    g.setAttribute('mat', new F(this.m, 1));
    return new THREE.Mesh(g, builtMaterial());
  }
}
export class Built {
  constructor(scene) {
    this.g = new THREE.Group();
    scene.add(this.g);
    this.lamp = { value: 0 };
  }
  /** places: places.json; the ones with a model get a building, tents or a cairn, drawn by models.js */
  async load(places) {
    this.hash = new Map();
    for (const p of places) {
      const make = MODELS[p.id] ?? MODELS[p.model];
      if (!make) {
        if (p.model && p.model !== 'none') console.warn('places: no model called ' + p.model);
        continue;
      }
      const k = new Kit(),
        a = p.a ?? 0,
        o = { l: p.l ?? 15, w: p.w ?? 9, levels: p.levels, ...p.look };
      let seed = [...p.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 2147483647, 7);
      o.rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      const top = make(k, o),
        m = k.mesh();
      if (top > 2.5) this.#solid(p.x, p.z, p.y + top + 0.6, a, o.l / 2 + 1.6, o.w / 2 + 1.6);
      m.material.uniforms.uLamp = this.lamp;
      m.position.set(p.x, p.y, p.z);
      m.rotation.y = -a;
      m.updateMatrixWorld();
      m.name = p.id;
      m.geometry.computeBoundingSphere();
      m.userData = { col: m.material, dep: depthMaterial() };
      this.g.add(m);
    }
    await this.#town();
  }
  async #town() {
    const a = new Float32Array(await (await fetch('data/buildings.bin')).arrayBuffer()),
      n = a.length / 12;
    if (!n) return;
    for (let i = 0; i < a.length; i += 12) this.#solid(a[i], a[i + 1], a[i + 2] + a[i + 7] + 0.6, a[i + 5], a[i + 3] / 2 + 1.6, a[i + 4] / 2 + 1.6);
    const p = [],
      q = [],
      ix = []; // corner codes: x (+-1 end), y (0 foot, 1 eaves, 2 ridge), z (+-1 side); part 0 long wall, 1 gable, 2 roof, 3 roof edge, 4 chimney, 5 spire
    const f = (pts, part) => {
      const o = p.length / 3;
      for (const t of pts) {
        p.push(t[0], t[1], t[2]);
        q.push(part, t[3] ?? 0);
      }
      for (let i = 1; i < pts.length - 1; i++) ix.push(o, o + i, o + i + 1);
    };
    for (const s of [1, -1]) {
      const r = l => (s > 0 ? l : l.reverse());
      f(
        r([
          [-1, 0, s],
          [1, 0, s],
          [1, 1, s],
          [-1, 1, s],
        ]),
        0,
      );
      f(
        r([
          [s, 0, 1],
          [s, 0, -1],
          [s, 1, -1],
          [s, 2, 0],
          [s, 1, 1],
        ]),
        1,
      );
      f(
        r([
          [-1, 1, s, 1],
          [1, 1, s, 1],
          [1, 2, 0, 1],
          [-1, 2, 0, 1],
        ]),
        2,
      );
      f(
        r([
          [-1, 1, s, 2],
          [1, 1, s, 2],
          [1, 1, s, 1],
          [-1, 1, s, 1],
        ]),
        3,
      );
      for (const e of [1, -1])
        f(
          [
            [e, 1, s, 2],
            [e, 1, s, 1],
            [e, 2, 0, 1],
            [e, 2, 0, 2],
          ],
          3,
        );
    }
    for (const [x0, z0, x1, z1] of [
      [-1, 1, 1, 1],
      [1, 1, 1, -1],
      [1, -1, -1, -1],
      [-1, -1, -1, 1],
    ]) {
      f(
        [
          [x0, 0, z0],
          [x1, 0, z1],
          [x1, 1, z1],
          [x0, 1, z0],
        ],
        4,
      );
      f(
        [
          [x0, 1, z0],
          [x1, 1, z1],
          [0, 2, 0],
        ],
        5,
      );
    }
    const g = new THREE.InstancedBufferGeometry(),
      b = new THREE.InstancedInterleavedBuffer(a, 12);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(q, 2));
    g.setIndex(ix);
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(b, 4, 0));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(b, 4, 4));
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(b, 4, 8));
    g.instanceCount = n;
    const vs = `
      attribute vec2 part;
      attribute vec4 iA,iB,iC;
      uniform vec3 uEye;
      uniform float uMaxD;
      varying vec3 vP,vN,vC;
      varying vec2 vU;
      flat varying vec4 vK;
      flat varying float vS;
      float h2(vec2 p) {
        p=fract(p*vec2(.1031,.1030));
        p+=dot(p,p.yx+33.33);
        return fract((p.x+p.y)*p.x);
      }
      void main() {
        float L=iA.w*.5, W=iB.x*.5, E=iB.z, R=iB.w, k=iC.w, s=(R-E)/W, d=distance(vec3(iA.x,iA.z,iA.y),uEye);
        vec3 q=vec3(position.x*L,position.y<.5?-3.8:position.y<1.5?E:R,position.z*W), n=vec3(0.);
        vS=h2(iA.xy);
        float pt=part.x;
        bool hide=d>uMaxD;
        float ov=k<1.5?min(1.1,W*.22):.12;
        if(pt<.5) n=vec3(0.,0.,position.z);
        else if(pt<1.5) n=vec3(position.x,0.,0.);
        else if(pt<3.5) {
          q.x=position.x*(L+ov);
          if(position.y<1.5) {
            q.z=position.z*(W+ov);
            q.y=E-s*ov;
          }
          q.y+=part.y>1.5?.0:.20;
          n=pt<2.5?normalize(vec3(0.,W,sign(position.z==0.?0.:position.z)*(R-E))):vec3(position.x*.5,0.,position.z);
          if(pt<2.5&&position.z==0.) n=vec3(0.,1.,0.);
        } else if(pt<4.5) {
          if(${STONE ? 'true' : 'k>.5||iA.w<9.||d>1500.'}) hide=true;
          q=vec3(L*.35*(vS>.5?1.:-1.),0.,W*.28)+vec3(position.x*.38,0.,position.z*.38);
          q.y=position.y<.5?R-W*.5*s:R+.75;
          n=vec3(position.x,0.,position.z);
        } else {
          if(k<2.5||k>3.5||E<25.) hide=true;
          float T=min(L,W)+.45;
          q=position.y>1.5?vec3(0.,E+T*4.6,0.):vec3(position.x*T,E,position.z*T);
          n=vec3(position.x,.3,position.z);
        }
        // church spire
        vU=pt<.5?vec2(q.x,q.y):pt<1.5?vec2(q.z,q.y):vec2(q.x,q.z);
        if(pt>1.5&&pt<2.5) vU=vec2(q.x,(W-abs(q.z))*sqrt(1.+s*s));
        float c=cos(iB.y), t=sin(iB.y);
        vP=vec3(iA.x+q.x*c-q.z*t,iA.z+q.y,iA.y+q.x*t+q.z*c);
        vN=vec3(n.x*c-n.z*t,n.y,n.x*t+n.z*c);
        vC=iC.rgb;
        vK=vec4(pt,k,E,iA.w);
        if(pt>.5&&pt<1.5) vK.w=iB.x;
        gl_Position=hide?vec4(0.,0.,-2.,1.):projectionMatrix*viewMatrix*vec4(vP,1.);
      }
    `;
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...U, uLamp: this.lamp, uMaxD: { value: 2e4 } },
      vertexShader: vs,
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        uniform float uLamp;
        ${GLSL_LIGHT}
        ${GLSL_SURF}
        varying vec3 vP,vN,vC;
        varying vec2 vU;
        flat varying vec4 vK;
        flat varying float vS;
        void main() {
          vec3 n=normalize(vN), em=vec3(0.), c;
          if(!gl_FrontFacing) n=-n;
          float gl=0., d=distance(vP,uEye), lamp=0.;
          vec3 rf=pow(max(vC,.03),vec3(2.2));
          ${
            STONE
              ? 'rf*=.75;'
              : `rf=mix(vec3(dot(rf,vec3(.3,.6,.1))),rf,1.3)*mix(vec3(.50,.40,.33),vec3(.48,.47,.46),step(.45,vS));
          rf=min(rf,vec3(.24));`
          }
          if(vK.x>1.5&&vK.x<2.5) c=surf(vS<${STONE ? '-1.' : '.72'}?3.:4.,vU,rf,vS*9.,d,gl,em,n), em=vec3(0.);
          else if(vK.x>2.5&&vK.x<3.5) c=vec3(.10,.07,.05);
          else if(vK.x>3.5&&vK.x<4.5) c=vec3(.30,.27,.24);
          else if(vK.x>4.5) c=vec3(.085,.105,.095)*(.85+.3*step(.5,fract(vP.y*2.2)));
          else {
            float k=vK.y;
            vec3 pl=vS<.62?vec3(.66,.645,.60):vS<.80?vec3(.64,.57,.43):vS<.91?vec3(.58,.47,.37):vec3(.52,.56,.52), wd=mix(vec3(.135,.092,.062),vec3(.27,.185,.115),fract(vS*7.));
            float up=vK.x>.5?vK.z-.25:vK.z>4.2?max(2.95,vK.z-2.5):99.;
            bool wood=${STONE ? 'false' : 'k>.5&&k<1.5||k<.5&&vU.y>up&&fract(vS*13.)<(vK.x>.5?.75:.34)'}; // render below, boarded gable, now and then a boarded top floor
            c=wood?surf(1.,vU,wd,vS,d,gl,em,n):surf(5.,vU,k>1.5?vec3(.55,.54,.52):pl,vS,d,gl,em,n);
            ${STONE ? 'if(vS<.6||k>.5) c=surf(6.,vU,vec3(.36,.34,.31),vS,d,gl,em,n);' : ''}
            em=vec3(0.);
            float fl=floor(vU.y/2.75), fy=vU.y-fl*2.75, sp=k>1.5?2.1:2.75+.5*fract(vS*5.), nx=floor(vK.w/sp), w2=vK.w/max(nx,1.), cx=(fract(vU.x/w2+.5*mod(nx+1.,2.))-.5)*w2, id=floor(vU.x/w2+.5*mod(nx+1.,2.));
            vec2 h=k>1.5?vec2(.75,.72):vec2(.48,.62), q=abs(vec2(cx,fy-1.55))-h;
            float in_=max(q.x,q.y), a=max(fwidth(vU.x)+fwidth(vU.y),.004)*.6;
            bool ok=!(k>2.5&&k<3.5)&&vU.y>.2&&vU.y+.4<vK.z+(vK.x>.5?1.4:0.)&&vK.z>2.3&&!(k>.5&&k<1.5&&h21(vec2(id,vS))<.6);
            if(ok&&nx>0.) {
              float fr=smoothstep(.11+a,.11-a,in_), gs=smoothstep(a,-a,in_);
              vec3 shc=fract(vS*3.3)<.5?vec3(.05,.14,.08):vec3(.16,.075,.035);
              float sh=(k<${STONE ? '-1.' : '.5'})?smoothstep(a,-a,max(abs(abs(cx)-.80)-.24,abs(fy-1.55)-.66)):0.;
              c=mix(c,shc,sh*.95);
              c=mix(c,${STONE ? 'fract(vS*7.3)<.4?vec3(.05,.16,.30):fract(vS*7.3)<.7?vec3(.22,.06,.04):vec3(.55,.53,.48)' : 'vec3(.62,.60,.56)'},fr);
              float bar=smoothstep(.035+a,.035-a,min(abs(cx),abs(fy-1.75)));
              vec3 gc=mix(vec3(.02,.024,.028),vec3(.6),bar*.9);
              c=mix(c,gc,gs);
              gl=gs*(1.-bar);
              float on=step(.46,h21(vec2(id+vS*31.,fl+vS*7.)));
              em=vec3(1.,.55,.22)*(.5+.7*h21(vec2(id,vS)));
              lamp=gs*(1.-bar)*on*uLamp;
            }
            if(k<${STONE ? '-1.' : '.5'}&&vK.x>.5&&vK.z>4.2&&vU.y>2.55&&vU.y<3.55&&abs(vU.x)<vK.w*.42) {
              c=wd*.75*(.7+.5*step(.25,fract(vU.x*7.)));
              gl=0.;
              lamp=0.;
              if(vU.y>3.38) c=mix(c,vec3(.42,.02,.03),step(.45,vnoise(vU*9.+vS))*.8);
            }
            c*=smoothstep(-1.2,.9,vU.y)*.35+.65;
          }
          gl_FragColor=vec4(lit(c,n,vP,mix(.72,1.,n.y*.5+.5),gl,em,lamp),1.);
        }
      `,
    });
    const t = (this.town = new THREE.Mesh(g, m));
    t.frustumCulled = false;
    t.userData = {
      col: m,
      dep: new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...U, uMaxD: { value: 1800 } },
        vertexShader: vs,
        fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }',
      }),
      town: true,
    };
    this.g.add(t);
  }
  /** height of the roof over a point, or -1e9 in the open: keeps the camera out of buildings */
  top(x, z) {
    let y = -1e9;
    const L = this.hash.get(((x + ROOT) >> 5) * 8192 + ((z + ROOT) >> 5));
    if (L)
      for (const b of L) {
        const dx = x - b[0],
          dz = z - b[1];
        if (Math.abs(dx * b[3] + dz * b[4]) < b[5] && Math.abs(-dx * b[4] + dz * b[3]) < b[6]) y = Math.max(y, b[2]);
      }
    return y;
  }
  #solid(x, z, top, a, l, w) {
    const R = Math.hypot(l, w),
      b = [x, z, top, Math.cos(a), Math.sin(a), l, w];
    for (let i = (x - R + ROOT) >> 5; i <= (x + R + ROOT) >> 5; i++)
      for (let j = (z - R + ROOT) >> 5; j <= (z + R + ROOT) >> 5; j++) {
        const k = i * 8192 + j;
        (this.hash.get(k) ?? this.hash.set(k, []).get(k)).push(b);
      }
  }
  castInto(cam, r, i, R) {
    const e = U.uEye.value;
    const was = this.g.children.map(m => {
      const v = m.visible;
      m.visible = m.userData.town ? i > 0 : m.position.distanceTo(e) < R * 2.6;
      m.material = m.userData.dep;
      return v;
    });
    r.render(this.g, cam);
    this.g.children.forEach((m, k) => {
      m.visible = was[k];
      m.material = m.userData.col;
    });
  }
  update(cam) {
    const e = cam.position;
    for (const m of this.g.children) if (!m.userData.town) m.visible = m.position.distanceTo(e) < 9000;
  }
}
