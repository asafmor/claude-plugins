import * as THREE from 'three';
import { U, FAR, GLSL_LIGHT } from './shared.js';
import { WORLD } from './config.js';
import { GLSL_GROUND } from './ground.js';
const N = 259,
  CELLS = 64,
  SIZE = L => (2 * FAR) / 2 ** L,
  LMAX = WORLD.lmax;

function quadrant(qx, qy) {
  // 64x64 cells covering a quarter of a tile, with skirts
  const p = [],
    ix = [],
    n = CELLS + 1,
    id = (x, y) => y * n + x;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) p.push((qx + x / CELLS) / 2, (qy + y / CELLS) / 2, 0);
  for (let y = 0; y < CELLS; y++)
    for (let x = 0; x < CELLS; x++) {
      const a = id(x, y),
        b = id(x + 1, y),
        c = id(x, y + 1),
        d = id(x + 1, y + 1);
      (x + y) & 1 ? ix.push(a, c, b, b, c, d) : ix.push(a, c, d, a, d, b);
    }
  const edge = (f, flip) => {
    let s = p.length / 3;
    for (let i = 0; i < n; i++) {
      const k = f(i);
      p.push(p[k * 3], p[k * 3 + 1], 1);
      if (i) {
        const a = f(i - 1),
          c = s + i - 1,
          d = s + i;
        flip ? ix.push(a, k, c, k, d, c) : ix.push(a, c, k, k, c, d);
      }
    }
  };
  edge(i => id(i, 0), false);
  edge(i => id(i, CELLS), true);
  edge(i => id(0, i), true);
  edge(i => id(CELLS, i), false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  return g;
}
const VERT = /* glsl */ `
  uniform sampler2D tH, tPH;
  uniform vec4 uTile, uPar;
  uniform vec2 uRange;
  uniform vec3 uEye;
  uniform float uFade;
  out vec2 vT;
  out vec3 vP;
  out float vM;
#include <common>
  float hAt(sampler2D t, vec2 g){ return textureLod(t,(g*256.+1.5)/259.,0.).r; }
  void main() {
    vec2 g=position.xy;
    vec3 w=vec3(uTile.xy+g*uTile.z,0.).xzy;
    w.y=hAt(tH,g);
    float m=max(smoothstep(uRange.x,uRange.y,distance(w,uEye)),uFade);
    vec2 k=g*128.;
    k-=mod(k+.001,2.)*step(.5,mod(k+.001,2.))*m;
    g=k/128.; // odd vertices slide onto the parent grid
    w=vec3(uTile.x+g.x*uTile.z, mix(hAt(tH,g),hAt(tPH,uPar.xy+g*uPar.z),m), uTile.y+g.y*uTile.z);
    vT=g;
    vM=m;
    w.y-=position.z*(uTile.z*.10+1.5);
    vP=w;
    gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
  }
`;
const FRAG = /* glsl */ `
  precision highp float;
  precision highp sampler2DShadow;
  uniform sampler2D tC,tPC,tA,tPA,tH,tPH,tS;
  uniform vec4 uTile,uPar;
  uniform float uHasS;
  in vec2 vT;
  in vec3 vP;
  in float vM;
  out vec4 outColor;
#define HMAX 30.
  ${GLSL_LIGHT}
  vec3 nrm(sampler2D t, vec2 g, float s) {
    vec2 u=(g*256.+1.5)/259., e=vec2(1./259.,0.);
    return normalize(vec3(texture(t,u-e.xy).r-texture(t,u+e.xy).r, 2.*s, texture(t,u-e.yx).r-texture(t,u+e.yx).r));
  }
  ${GLSL_GROUND}
  void main() {
    vec2 pg=uPar.xy+vT*uPar.z;
    float st=uTile.z/256.;
    vec3 alb=mix(texture(tC,vT).rgb,texture(tPC,pg).rgb,vM);
    vec4 aux=mix(texture(tA,vT),texture(tPA,pg),vM);
    vec3 low=texture(tC,vT,3.).rgb;
    float lk=dot(alb,vec3(.3,.6,.1))/max(dot(low,vec3(.3,.6,.1)),.004);
    alb*=mix(1.,clamp(pow(max(lk,.05),.95),.42,1.9),smoothstep(12.,120.,distance(vP,uEye))); // bring back the bite that aerial photos lose
    vec3 nf=nrm(tH,vT,st), nc=nrm(tPH,pg,st*2.);
    vec3 n=normalize(mix(nf+(nf-nc)*1.1,nc,vM));
    float sdf= uHasS>.5 ? texture(tS,(vT*256.+1.5)/259.).r*127./4. : -40.;
    alb=mix(alb,mix(low,texture(tC,vT,5.).rgb,smoothstep(.66,.45,n.y)),smoothstep(.82,.66,n.y)*.9); // an aerial photo is stretched thin on a cliff: keep its colour, the scanned rock supplies the structure
    outColor=vec4(haze(shadeGround(alb,texture(tC,vT,mix(4.,2.5,smoothstep(300.,3000.,distance(uEye,vP)))).rgb,aux,n,vP,sdf),vP),1.);
  }
`;
/** top-down picture of the ground near the viewer; grass, flowers and stones grow from it */
const CAP_FRAG = /* glsl */ `
  precision highp float;
  precision highp sampler2DShadow;
  precision highp sampler2DArray;
  uniform sampler2D tC,tA,tH,tS;
  uniform vec4 uTile;
  uniform float uHasS;
  in vec2 vT;
  in vec3 vP;
  in float vM;
  layout(location=0) out vec4 o0;
  layout(location=1) out vec4 o1;
  ${GLSL_LIGHT}
  ${GLSL_GROUND}
  void main() {
    vec4 a=texture(tA,vT);
    float veg=smoothstep(.465,.585,a.r), can=a.b*63.75, sd=uHasS>.5?texture(tS,(vT*256.+1.5)/259.).r*127./4.:-40.;
    float path=sqrt(max(0.,-1.28*log(max(a.a,.0035))));
    if(a.a<.02) path=9.;
    o0=vec4(vP.y,sd>-.5?0.:veg,path,sd>-.5?-1.:can);
    vec2 u=(vT*256.+1.5)/259., e=vec2(1./259.,0.);
    vec2 g=vec2(texture(tH,u-e.xy).r-texture(tH,u+e.xy).r,texture(tH,u-e.yx).r-texture(tH,u+e.yx).r)/(uTile.z/128.);
    vec3 c=gradeAlbedo(textureLod(tC,vT,1.).rgb,veg,smoothstep(2.5,7.,can)*veg);
    o1=vec4(floor(clamp(sqrt(c.r),0.,.999)*255.)+clamp(sqrt(c.g),0.,.999),sqrt(c.b),g);
  }
`;
const DEPTH_FRAG = 'out vec4 o; in vec3 vP; void main(){ o=vec4(1.); }';

export class Terrain {
  /** tiles: {level: ['x_y', ...]} for the levels that only exist near the trek; pads: levelled ground under huts */
  constructor(renderer, scene, tiles, pads) {
    this.tiles = Object.fromEntries(Object.entries(tiles).map(([L, a]) => [L, new Set(a)]));
    this.pads = pads;
    this.r = renderer;
    this.g = new THREE.Group();
    this.g.matrixAutoUpdate = false;
    scene.add(this.g);
    this.nodes = new Map();
    this.frame = 0;
    this.loading = 0;
    this.loaded = 0;
    this.queue = [];
    this.uploads = [];
    this.quads = [quadrant(0, 0), quadrant(1, 0), quadrant(0, 1), quadrant(1, 1)];
    this.detail = 1;
    this.shadowMeshes = [];
    this.workers = Array.from({ length: 8 }, () => {
      const w = new Worker(new URL('./tile.worker.js', import.meta.url), { type: 'module' });
      w.busy = 0;
      w.onmessage = e => this.#done(w, e.data);
      return w;
    });
    this.jobs = new Map();
    this.seq = 0;
    this.f = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.root = this.#node(0, 0, 0, null);
    this.stats = { draw: 0, nodes: 0 };
  }
  job(kind, url) {
    return new Promise((ok, no) => {
      const id = ++this.seq,
        w = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
      w.busy++;
      this.jobs.set(id, d => (d.err ? no(new Error(d.err)) : ok(d)));
      w.postMessage({ id, url: new URL(url, document.baseURI).href, kind, st: WORLD.st, lo: WORLD.lo });
    });
  }
  #done(w, d) {
    w.busy--;
    const f = this.jobs.get(d.id);
    this.jobs.delete(d.id);
    f(d);
  }
  #exists(L, x, y) {
    if (L <= 4) return true;
    if (L > LMAX) return false;
    return !!this.tiles[L]?.has(x + '_' + y);
  }
  #node(L, x, y, parent) {
    const s = SIZE(L),
      n = {
        L,
        x,
        y,
        s,
        parent,
        x0: -FAR + x * s,
        z0: -FAR + y * s,
        state: 0,
        kids: null,
        lo: parent?.lo ?? 0,
        hi: parent?.hi ?? WORLD.top,
        used: 0,
        fade: 1,
        prio: 0,
      };
    this.nodes.set(L + '/' + x + '/' + y, n);
    return n;
  }
  #load(n) {
    n.state = 1;
    this.loading++;
    this.job('tile', 'data/tiles/' + n.L + '/' + n.x + '_' + n.y + '.bin')
      .then(
        d => {
          n.data = d;
          n.state = 2;
          this.uploads.push(n);
        },
        e => {
          console.warn(e.message);
          n.state = 9;
        },
      )
      .finally(() => this.loading--);
  }
  /** the huts stand on levelled, trodden ground: cut and fill the surface around each of them */
  #terrace(n, d) {
    if (n.s > 2100) return;
    for (const [cx, cz, y, a, x0, x1, z0, z1] of this.pads) {
      if (cx + 40 < n.x0 || cx - 40 > n.x0 + n.s || cz + 40 < n.z0 || cz - 40 > n.z0 + n.s) continue;
      const c = Math.cos(a),
        s = -Math.sin(a);
      const far = (x, z) => {
          const a = x - cx,
            b = z - cz,
            u = a * c - b * s,
            v = a * s + b * c;
          return Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - v, 0, v - z1));
        },
        h = n.s / 256;
      for (let j = 0; j < 259; j++)
        for (let i = 0; i < 259; i++) {
          const x = n.x0 + (i - 1) * h,
            z = n.z0 + (j - 1) * h,
            r = far(x, z);
          if (r > 11) continue;
          const k = THREE.MathUtils.smoothstep(r, 1, 11),
            o = j * 259 + i;
          d.h[o] = y - 0.04 + (d.h[o] - y + 0.04) * k;
        }
      if (n.s < 600)
        for (let j = 0; j < 256; j++)
          for (let i = 0; i < 256; i++) {
            const x = n.x0 + (i + 0.5) * h,
              z = n.z0 + (j + 0.5) * h,
              r = far(x, z) + 1.3 * Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 0.7 - x * 0.3);
            if (r < 4.5) {
              const o = (j * 256 + i) * 4 + 3;
              d.aux[o] = Math.max(d.aux[o], 255 * Math.exp(-(Math.max(0, r) ** 2) / 5));
            }
          }
    }
  }
  #upload(n) {
    const d = n.data,
      T = THREE,
      tex = (t, o) => {
        Object.assign(t, o);
        t.needsUpdate = true;
        this.r.initTexture(t);
        return t;
      };
    this.#terrace(n, d);
    n.lo = d.m.lo - 2;
    n.hi = d.m.hi + 2;
    n.h = d.h;
    n.sdf = d.sdf;
    n.cm = d.m.cm;
    const lin = { magFilter: T.LinearFilter, minFilter: T.LinearFilter };
    n.tC = tex(new T.Texture(d.col), {
      colorSpace: T.SRGBColorSpace,
      flipY: false,
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
      magFilter: T.LinearFilter,
      anisotropy: this.maxAniso,
    });
    n.tC.onUpdate = () => {
      d.col.close();
      n.tC.onUpdate = null;
    };
    n.tA = tex(new T.DataTexture(d.aux, 256, 256, T.RGBAFormat, T.UnsignedByteType), {
      ...lin,
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
    });
    n.tH = tex(new T.DataTexture(d.h, N, N, T.RedFormat, T.FloatType), lin);
    n.tS = d.sdf ? tex(new T.DataTexture(d.sdf, N, N, T.RedFormat, T.ByteType), { ...lin, normalized: true, internalFormat: 'R8_SNORM' }) : null;
    const p = n.parent ?? n,
      u = (n.uni = {
        tC: { value: n.tC },
        tPC: { value: p.tC },
        tA: { value: n.tA },
        tPA: { value: p.tA },
        tH: { value: n.tH },
        tPH: { value: p.tH },
        tS: { value: n.tS },
        uHasS: { value: n.tS ? 1 : 0 },
        uTile: { value: new T.Vector4(n.x0, n.z0, n.s, n.L) },
        uPar: { value: n.parent ? new T.Vector4((n.x & 1) / 2, (n.y & 1) / 2, 0.5, 0) : new T.Vector4(0, 0, 1, 0) },
        uRange: { value: new T.Vector2() },
        uFade: { value: 1 },
      });
    const mk = (f, o) =>
      new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT, fragmentShader: f, uniforms: { ...U, ...u }, side: T.FrontSide, ...o });
    n.mat = mk(FRAG, { name: 'terrain' });
    n.dmat = mk(DEPTH_FRAG, { name: 'terrain-depth', side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
    n.cmat = mk(CAP_FRAG, { name: 'terrain-capture' });
    n.mesh = this.quads.map(q => {
      const m = new T.Mesh(q, n.mat);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.visible = false;
      m.node = n;
      this.g.add(m);
      return m;
    });
    this.loaded++;
    n.state = 3;
    n.fade = n.parent ? 1 : 0;
    n.data = null;
  }
  #drop(n) {
    for (const m of n.mesh) this.g.remove(m);
    n.tC.dispose();
    n.tA.dispose();
    n.tH.dispose();
    n.tS?.dispose();
    n.mat.dispose();
    n.dmat.dispose();
    n.cmat.dispose();
    n.tC = n.tA = n.tH = n.tS = n.mesh = n.h = n.sdf = n.uni = n.mat = n.dmat = n.cmat = null; // a material left here keeps the data of all its textures
    n.state = 0;
    this.loaded--;
  }
  range(L) {
    return 560 * 2 ** (LMAX - L) * this.k;
  }
  update(cam, dt, fast) {
    this.frame++;
    const e = U.uEye.value;
    this.dt = dt;
    this.k = this.detail * Math.min(6, Math.tan(Math.PI / 8) / Math.tan((cam.fov * Math.PI) / 360));
    this.f.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const m of this.g.children) m.visible = false;
    this.stats.draw = 0;
    this.want = [];
    this.drawn = [];
    this.root.state === 3 ? this.#visit(this.root, e) : this.root.state === 0 && this.#load(this.root);
    this.want.sort((a, b) => a.prio - b.prio);
    for (const n of this.want) {
      if (this.loading >= (fast ? 48 : 24)) break;
      this.#load(n);
    }
    this.uploads.sort((a, b) => a.L - b.L || a.prio - b.prio);
    for (let i = fast ? 40 : 5; i > 0 && this.uploads.length;) {
      const n = this.uploads.shift();
      if (n.parent && n.parent.state !== 3) {
        n.state = n.parent.state === 9 ? 9 : 2;
        this.uploads.push(n);
        if (this.uploads.every(q => q.parent && q.parent.state !== 3)) break;
        i--;
        continue;
      }
      this.#upload(n);
      i--;
    }
    if (this.loaded > 1400 && this.frame % 30 === 0) {
      const old = [...this.nodes.values()]
        .filter(n => n.state === 3 && n.L > 4 && this.frame - n.used > 400 && !(n.kids && n.kids.some(k => k && k.state > 0)))
        .sort((a, b) => a.used - b.used);
      for (const n of old.slice(0, 60)) this.#drop(n);
    }
    this.pending = this.want.length + this.loading + this.uploads.length;
    this.stats.nodes = this.loaded;
  }
  #dist(n, e) {
    const dx = Math.max(n.x0 - e.x, 0, e.x - n.x0 - n.s),
      dz = Math.max(n.z0 - e.z, 0, e.z - n.z0 - n.s),
      dy = Math.max(n.lo - e.y, 0, e.y - n.hi);
    return Math.hypot(dx, dy, dz);
  }
  #visit(n, e) {
    n.used = this.frame;
    this.box.min.set(n.x0, n.lo - n.s * 0.03, n.z0);
    this.box.max.set(n.x0 + n.s, n.hi + (n.cm || 0), n.z0 + n.s);
    const vis = this.f.intersectsBox(this.box),
      rk = this.range(n.L + 1);
    let mask = 0;
    if (!vis && this.#dist(n, e) > 700) return; // keep the immediate surroundings warm for shadows and quick turns
    for (let q = 0; q < 4; q++) {
      const cx = n.x * 2 + (q & 1),
        cy = n.y * 2 + (q >> 1);
      let done = false;
      if (this.#exists(n.L + 1, cx, cy)) {
        const k = ((n.kids ??= [])[q] ??= this.nodes.get(n.L + 1 + '/' + cx + '/' + cy) ?? this.#node(n.L + 1, cx, cy, n)),
          d = this.#dist(k, e);
        if (d < rk) {
          k.used = this.frame;
          if (k.state === 3) {
            this.#visit(k, e);
            done = true;
          } else if (k.state === 0) {
            k.prio = d / k.s + (vis ? 0 : 4) + k.L * 0.02;
            this.want.push(k);
          }
        }
      }
      if (!done) mask |= 1 << q;
    }
    if (!mask) {
      n.fade = Math.max(0, n.fade - this.dt * 2.5);
      n.uni.uFade.value = 0;
      return;
    }
    n.fade = Math.max(0, n.fade - this.dt * 2.5);
    n.uni.uFade.value = n.fade * n.fade * (3 - 2 * n.fade);
    const R = this.range(n.L);
    n.uni.uRange.value.set(n.parent ? R * 0.72 : 1e9, n.parent ? R * 0.97 : 2e9);
    for (let q = 0; q < 4; q++)
      if ((mask >> q) & 1) {
        n.mesh[q].visible = vis;
        n.mesh[q].material = n.mat;
        this.drawn.push(n.mesh[q]);
        if (vis) this.stats.draw++;
      }
  }
  castInto(cam, r) {
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)),
      was = [];
    for (const m of this.drawn) {
      const n = m.node;
      this.box.min.set(n.x0, n.lo, n.z0);
      this.box.max.set(n.x0 + n.s, n.hi, n.z0 + n.s);
      was.push(m.visible);
      m.visible = f.intersectsBox(this.box);
      m.material = n.dmat;
    }
    r.render(this.g, cam);
    this.drawn.forEach((m, i) => {
      m.visible = was[i];
      m.material = m.node.mat;
    });
  }
  capture(cam, r) {
    const was = this.drawn.map(m => m.visible),
      b = this.box;
    for (const m of this.drawn) {
      const n = m.node;
      m.visible =
        n.x0 < cam.position.x + cam.right &&
        n.x0 + n.s > cam.position.x + cam.left &&
        n.z0 < cam.position.z + cam.top &&
        n.z0 + n.s > cam.position.z + cam.bottom;
      m.material = n.cmat;
    }
    r.render(this.g, cam);
    this.drawn.forEach((m, i) => {
      m.visible = was[i];
      m.material = m.node.mat;
    });
  }
  /** best loaded ground height (metres) at world x,z */
  height(x, z) {
    let n = this.root;
    if (n.state !== 3) return 0;
    for (;;) {
      const q = (x >= n.x0 + n.s / 2 ? 1 : 0) + (z >= n.z0 + n.s / 2 ? 2 : 0),
        k = n.kids?.[q];
      if (k && k.state === 3) n = k;
      else break;
    }
    const fx = Math.min(255.999, Math.max(0, ((x - n.x0) / n.s) * 256)) + 1,
      fz = Math.min(255.999, Math.max(0, ((z - n.z0) / n.s) * 256)) + 1,
      i = fx | 0,
      j = fz | 0,
      a = fx - i,
      b = fz - j,
      h = n.h,
      o = j * N + i;
    return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + N] * (1 - a) + h[o + N + 1] * a) * b;
  }
}
