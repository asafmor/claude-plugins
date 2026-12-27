import * as THREE from 'three';
import { U, GLSL_LIGHT } from './shared.js';
import { TREELINE } from './config.js';
const TAU = Math.PI * 2,
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  rng = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
export const NEAR = 150,
  FRAMES = 8;

/** Geometry collector: branch cards bent along their length and folded along the spine, plus tapered stems. */
class Build {
  constructor(seed) {
    this.r = rng(seed);
    this.p = [];
    this.n = [];
    this.u = [];
    this.a = [];
    this.ix = [];
  }
  vert(p, n, u, v, ao, sway) {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    this.u.push(u, v);
    this.a.push(ao, sway);
    return this.p.length / 3 - 1;
  }
  stem(a, b, r0, r1, sides = 6) {
    const d = V().subVectors(b, a).normalize(),
      s = V(1, 0, 0).cross(d).normalize(),
      t = V().crossVectors(d, s);
    let o = -1;
    for (const [c, r] of [
      [a, r0],
      [b, r1],
    ])
      for (let i = 0; i <= sides; i++) {
        const g = (i / sides) * TAU,
          n = V().addScaledVector(s, Math.cos(g)).addScaledVector(t, Math.sin(g)),
          k = this.vert(V().copy(c).addScaledVector(n, r), n, -1, 0, 0.55, c.y * c.y);
        if (o < 0) o = k;
      }
    for (let i = 0; i < sides; i++) {
      const q = o + i,
        w = q + sides + 1;
      this.ix.push(q, w, q + 1, q + 1, w, w + 1);
    }
  }
  /** card: atlas cell, root, heading, pitch at the root, change of pitch to the tip, length, width, fold, roll */
  card(cell, root, yaw, pitch, curl, len, wid, fold, roll, seg = 3, ao0 = 0.35, lift = 0.5) {
    const cu = (cell % 4) / 4,
      cv = cell < 4 ? 0 : 0.5,
      h = V(Math.sin(yaw), 0, Math.cos(yaw)),
      side0 = V(h.z, 0, -h.x),
      pt = root.clone();
    let prev = null;
    const m = 0.006;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg,
        a = pitch + curl * t,
        f = V().addScaledVector(h, Math.cos(a)).setY(Math.sin(a)),
        up = V().crossVectors(f, side0).negate();
      if (up.y < 0) up.negate();
      const side = side0.clone().applyAxisAngle(f, roll),
        nn = up.clone().applyAxisAngle(f, roll);
      const w = wid / 2,
        out = V(pt.x, 0, pt.z).normalize(),
        nrm = V()
          .addScaledVector(nn, 0.55)
          .addScaledVector(out, 0.5)
          .add(V(0, lift, 0))
          .normalize(),
        ao = ao0 + (1 - ao0) * Math.pow(t, 0.7),
        sway = pt.y * pt.y + t * t * len * 0.8,
        v = cv + (0.5 - m) - t * (0.5 - 2 * m),
        row = [];
      for (const k of [-1, 0, 1])
        row.push(
          this.vert(
            V()
              .copy(pt)
              .addScaledVector(side, k * w)
              .addScaledVector(nn, -Math.abs(k) * w * fold),
            V()
              .copy(nrm)
              .addScaledVector(side, k * 0.35)
              .normalize(),
            cu + 0.125 + k * (0.125 - m),
            v,
            ao * (k ? 1 : 0.85),
            sway,
          ),
        );
      if (prev) for (let k = 0; k < 2; k++) this.ix.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
      prev = row;
      pt.addScaledVector(f, len / seg);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry(),
      F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(this.p, 3));
    g.setAttribute('normal', new F(this.n, 3));
    g.setAttribute('uv', new F(this.u, 2));
    g.setAttribute('extra', new F(this.a, 2));
    g.setIndex(this.ix);
    return g;
  }
}
function conifer(seed, { cells, r0, pow, base, step, per, droop, curl, fold, tip = 0.03 }) {
  const b = new Build(seed),
    r = b.r;
  b.stem(V(0, -0.03, 0), V(0, 0.5, 0), 0.0125, 0.0075);
  b.stem(V(0, 0.5, 0), V(0, 0.985, 0), 0.0075, 0.0015, 5);
  let y = base,
    ring = 0;
  while (y < 0.965) {
    const t = (y - base) / (1 - base),
      R = r0 * Math.pow(1 - t, pow) * (t < 0.12 ? 0.72 + t * 2.3 : 1) + tip,
      n = t > 0.8 ? per - 1 : per;
    ring += 0.9;
    for (let i = 0; i < n; i++) {
      const len = R * (0.74 + r() * 0.42),
        a = ring + (i / n) * TAU + (r() - 0.5) * 0.75;
      b.card(
        cells[(r() * cells.length) | 0],
        V(0, y + (r() - 0.5) * step * 0.9, 0),
        a,
        droop[0] + (droop[1] - droop[0]) * t + (r() - 0.5) * 0.22,
        curl * (1 - t * 0.6) + (r() - 0.5) * 0.2,
        len,
        len * (0.5 + 0.14 * r()),
        fold,
        (r() - 0.5) * 0.7,
      );
    }
    y += step * (1.12 - 0.5 * t);
  }
  b.card(cells[0], V(0, 0.9, 0), 0, 1.45, 0.1, 0.115, 0.05, 0.2, 0, 2, 0.8);
  b.card(cells[0], V(0, 0.9, 0), 1.6, 1.45, 0.1, 0.11, 0.05, 0.2, 0, 2, 0.8);
  return b.geo();
}
function broad(seed, cells, dwarf) {
  const b = new Build(seed),
    r = b.r;
  if (dwarf) {
    for (let i = 0; i < 150; i++) {
      const a = i * 2.39996 + r() * 0.5,
        q = Math.sqrt((i + 0.5) / 150),
        R = q * 0.47 * (0.78 + r() * 0.4),
        lump = 0.82 + 0.18 * Math.sin(a * 3 + 1) * q,
        y = 0.6 * Math.sqrt(1 - q * q * 0.94) * (0.62 + r() * 0.5) * lump;
      b.card(
        cells[(r() * cells.length) | 0],
        V(Math.sin(a) * R * lump, y, Math.cos(a) * R * lump),
        a + (r() - 0.5) * 4.4,
        0.95 - q * 0.8 + (r() - 0.5) * 1.1,
        0.4 * (r() - 0.5),
        0.15 + r() * 0.1,
        0.11 + r() * 0.05,
        0.35,
        (r() - 0.5) * 2.4,
        2,
        0.22 + 0.5 * q,
      );
    }
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      b.stem(V(0, -0.05, 0), V(Math.sin(a) * 0.35, 0.32, Math.cos(a) * 0.35), 0.012, 0.004, 4);
    }
    return b.geo();
  }
  b.stem(V(0, -0.03, 0), V(0.01, 0.4, 0), 0.021, 0.015, 7);
  b.stem(V(0.01, 0.4, 0), V(0, 0.78, 0.01), 0.015, 0.004, 5);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      y = 0.24 + i * 0.05;
    b.stem(V(0, y, 0), V(Math.sin(a) * 0.24, y + 0.2, Math.cos(a) * 0.24), 0.008, 0.002, 4);
  }
  for (let i = 0; i < 210; i++) {
    const a = i * 2.39996,
      c = 1 - (1.74 * (i + 0.5)) / 210,
      s = Math.sqrt(1 - c * c),
      k = i % 3 ? 0.74 + r() * 0.22 : 0.4 + r() * 0.3,
      L = 1 + 0.13 * Math.sin(a * 2 + c * 5) + 0.08 * Math.sin(a * 5 - c * 7),
      o = V(Math.sin(a) * s * 0.36 * k * L, 0.6 + c * 0.36 * k * L, Math.cos(a) * s * 0.36 * k * L),
      yaw = a + (r() - 0.5) * 5;
    b.card(
      cells[(r() * cells.length) | 0],
      o.sub(V(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.06)),
      yaw,
      (r() - 0.35) * 1.3,
      -0.5 * r(),
      0.13 + r() * 0.06,
      0.15,
      0.35,
      (r() - 0.5) * 2.6,
      2,
      0.18 + 0.5 * k,
    );
  }
  return b.geo();
}
const SPECIES = () => [
  conifer(11, { cells: [0, 1], r0: 0.175, pow: 0.82, base: 0.05, step: 0.043, per: 6, droop: [-0.34, 0.32], curl: 0.3, fold: 0.42 }),
  conifer(29, { cells: [1, 0], r0: 0.15, pow: 0.72, base: 0.13, step: 0.045, per: 6, droop: [-0.42, 0.25], curl: 0.42, fold: 0.5 }),
  conifer(37, { cells: [2], r0: 0.185, pow: 0.8, base: 0.12, step: 0.036, per: 5, droop: [-0.3, 0.45], curl: 0.4, fold: 0.38 }),
  conifer(53, { cells: [3], r0: 0.235, pow: 0.52, base: 0.16, step: 0.068, per: 6, droop: [0.12, 0.85], curl: 0.55, fold: 0.1, tip: 0.06 }),
  broad(71, [4, 5]),
  broad(83, [6, 4], true),
  broad(97, [7], true),
];
const MEAN = ['.060,.080,.024', '.057,.076,.022', '.135,.223,.041', '.075,.077,.033', '.060,.075,.011', '.060,.076,.011', '.082,.085,.036']; // linear mean of each branch picture, so tree colour comes from the aerial photo

const TREE_LIGHT = /* glsl */ `
  vec3 gT=vec3(0.); // far trees: trunk x, height, trunk z
  vec3 treeShade(vec3 alb, vec3 n, float ao, vec3 p, bool nearS) {
    vec3 V_=normalize(uEye-p);
    float nl=dot(n,uSunDir), s=terrainSun(p);
    if(s>0.) s*=cloudSun(p);
    if(s>0.&&nearS) {
      if(gT.y>0.) {
        vec3 q=vec3(gT.x,p.y,gT.z)+uSunDir*gT.y*.34;
        float h=gT.y*.11;
        s*=(nearSun(q+vec3(0.,h,0.),n)+nearSun(q,n)+nearSun(q-vec3(0.,h,0.),n))*.3333;
      } else s*=nearSun(p,n);
    }
    // a flat picture must not shade itself
    float d=clamp(nl*.62+.38,0.,1.);
    d*=d;
    float back=pow(max(dot(-V_,uSunDir),0.),4.)*.55;
    return haze(alb*(uSunE*s*(d*mix(.5,1.,ao)+back*ao*vec3(.9,1.,.45))*1.05+skyLight(n,.30+ao*.70)*(1.-.5*uNight)*mix(.55,1.,smoothstep(-.02,.16,uSunDir.y))),p);
  }
  vec3 tint(vec3 c, float sp) {
    c=pow(c,vec3(2.2));
    float l0=dot(c,vec3(.27,.63,.10)), l=min(l0,sp<2.5?.050+.12*l0:.062+.12*l0);
    c*=l/max(l0,1e-3);
    vec3 h=sp<1.5?vec3(.60,1.20,.50):sp<2.5?vec3(.92,1.16,.34):sp<3.5?vec3(.66,1.16,.56):sp<5.5?vec3(.74,1.17,.42):vec3(.64,1.18,.50);
    return clamp(mix(c,l*h,mix(.35,.8,smoothstep(-.09,.0,(c.g-c.r)/(c.g+c.r+1e-4))))*(sp>1.5&&sp<2.5?1.28:sp>3.5&&sp<4.5?.98:1.15)+.004,.010,.24);
  }
`;
const INST = 'attribute vec3 iPos; attribute vec2 iHS; attribute vec3 iCol; attribute float iRnd;';

export class Flora {
  constructor(renderer, scene) {
    this.r = renderer;
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.last = V(1e9);
    this.q = 1;
  }
  async load() {
    const [buf, tex] = await Promise.all([
      fetch('data/trees.bin').then(r => r.arrayBuffer()),
      new THREE.TextureLoader().loadAsync('data/flora.webp'),
    ]);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    this.tex = tex;
    const hl = new DataView(buf).getUint32(0, true),
      m = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))),
      raw = await new Response(new Blob([new Uint8Array(buf, 4 + hl)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    this.cell = m.cell;
    this.geos = SPECIES();
    this.#meshes();
    this.#bake();
    let o = 0;
    this.chunks = m.chunks.map(([x, z, n, y]) => {
      const c = { x, y, z, n, u16: new Uint16Array(raw, o, n * 6), u8: new Uint8Array(raw, o, n * 12) };
      o += n * 12;
      this.#chunk(c);
      return c;
    });
  }
  #meshes() {
    const vs = shadow => `
        ${INST}
        attribute vec2 extra;
        uniform float uTime;
        uniform vec3 uEye,uCut;
        varying vec2 vU;
        varying vec3 vN,vP,vC;
        varying float vA,vR;
        ${shadow ? '' : 'varying float vK;'}void main() {
          float a=iRnd*6.2831, h=iHS.x, w=h*mix(1.18,.92,smoothstep(3.,24.,h))*(.88+.26*fract(iRnd*7.3));
          mat2 R=mat2(cos(a),-sin(a),sin(a),cos(a));
          vec3 q=position*vec3(w,h,w);
          q.xz=R*q.xz;
          vN=vec3(R*normal.xz,normal.y).xzy;
          vec3 p=iPos+q;
          float s=extra.y*h*.0045*(.6+.4*sin(uTime*.37+iPos.x*.013+iPos.z*.011));
          p.x+=s*sin(uTime*1.7+iPos.x*.21+position.y*2.);
          p.z+=s*sin(uTime*1.35+iPos.z*.23+position.y*2.6);
          vP=p;
          vU=uv;
          vA=extra.x*mix(.55,1.,smoothstep(-.05,.55,position.y));
          vC=iCol;
          vR=iRnd;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          ${shadow ? '' : 'vec2 k=uCut.xy-uEye.xz; float L=max(length(k),.1), t=clamp(dot(iPos.xz-uEye.xz,k)/(L*L),0.,1.); vK=1.-uCut.z*(1.-smoothstep(3.,6.5,distance(iPos.xz,uEye.xz+k*t)))*smoothstep(0.,.03,1.-.4/L-t);'}
        }
      `; // trees between the camera and the walker step aside
    const fade = `float dd=distance(vP,uEye); if(ign(gl_FragCoord.xy+vR*61.)>1.-smoothstep(${NEAR - 34}.,${NEAR}.,dd)) discard;`;
    this.near = this.geos.map((g, i) => {
      const ig = new THREE.InstancedBufferGeometry();
      ig.index = g.index;
      for (const k of ['position', 'normal', 'uv', 'extra']) ig.setAttribute(k, g.attributes[k]);
      const N = 6000,
        A = { iPos: 3, iHS: 2, iCol: 3, iRnd: 1 };
      for (const k in A) ig.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(N * A[k]), A[k]).setUsage(THREE.DynamicDrawUsage));
      ig.instanceCount = 0;
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        alphaToCoverage: true,
        uniforms: { ...U, tA: { value: this.tex } },
        vertexShader: vs(false),
        fragmentShader: `
            precision highp sampler2DShadow;
            precision highp sampler2DArray;
            uniform sampler2D tA;
            varying vec2 vU;
            varying vec3 vN,vP,vC;
            varying float vA,vR,vK;
            ${GLSL_LIGHT}
            ${TREE_LIGHT}
            void main() {
              if(vK<.02) discard;
              ${fade} vec3 n=normalize(vN), c=tint(vC,${i}.)*(.86+.28*fract(vR*3.7));
              if(vU.x<0.) {
                float bk=vnoise(vec2((vP.x-vP.z)*24.,vP.y*5.))*.6+vnoise(vec2((vP.x+vP.z)*61.,vP.y*19.))*.4;
                gl_FragColor=vec4(treeShade(vec3(.082,.064,.048)*(.35+1.3*bk),n,vA*(.5+.5*bk),vP,true),vK);
                return;
              }
              vec4 t=texture2D(tA,vU);
              float l=textureQueryLod(tA,vU).x, a=t.a*(1.+max(0.,l)*.28);
              a=clamp((a-.42)/max(fwidth(a),1e-3)+.5,0.,1.);
              if(a<.02) discard;
              vec3 rt=t.rgb/vec3(${MEAN[i]});
              c*=mix(vec3(dot(rt,vec3(.27,.63,.10))),rt,${i > 3 && i < 6 ? '.3' : '.8'});
              gl_FragColor=vec4(treeShade(c,n,vA,vP,true),a*vK);
            }
          `.replace('textureQueryLod(tA,vU).x', 'log2(max(length(dFdx(vU)),length(dFdy(vU)))*2048.+1e-6)'),
      });
      const dep = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...U, tA: { value: this.tex } },
        vertexShader: vs(true),
        fragmentShader: 'uniform sampler2D tA; varying vec2 vU; void main(){ if(vU.x>=0.&&texture2D(tA,vU).a<.4) discard; gl_FragColor=vec4(1.); }',
      });
      const mesh = new THREE.Mesh(ig, mat);
      mesh.frustumCulled = false;
      mesh.userData.dep = dep;
      mesh.userData.col = mat;
      this.group.add(mesh);
      return mesh;
    });
  }
  /** render every species from an 8x8 hemisphere of directions; far trees are quads that blend these pictures */
  #bake() {
    const S = 2048,
      L = this.geos.length,
      mk = c => {
        const t = new THREE.WebGLArrayRenderTarget(S, S, L, {
          depthBuffer: true,
          generateMipmaps: false,
          minFilter: THREE.LinearMipmapLinearFilter,
          magFilter: THREE.LinearFilter,
          colorSpace: c,
        });
        t.texture.anisotropy = 4;
        return t;
      },
      A = mk(THREE.NoColorSpace),
      B = mk(THREE.NoColorSpace),
      cam = new THREE.OrthographicCamera(-0.53, 0.53, 0.53, -0.53, 0.1, 5),
      sc = new THREE.Scene(),
      F = S / FRAMES,
      old = this.r.getClearColor(new THREE.Color()),
      oa = this.r.getClearAlpha(),
      ac = this.r.autoClear;
    this.r.autoClear = false;
    for (let i = 0; i < L; i++) {
      const mat = m =>
        new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          uniforms: { tA: { value: this.tex } },
          vertexShader:
            'attribute vec2 extra; varying vec2 vU; varying vec3 vN; varying float vA; void main(){ vU=uv; vN=normal; vA=extra.x*mix(.55,1.,smoothstep(-.05,.55,position.y)); gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
          fragmentShader: `
            uniform sampler2D tA;
            varying vec2 vU;
            varying vec3 vN;
            varying float vA;
            void main() {
              vec4 t=vU.x<0.?vec4(vec3(.075,.058,.042)/vec3(${MEAN[i]})*vec3(${MEAN[i]}),1.):texture2D(tA,vU);
              if(t.a<.4) discard;
              ${m ? 'gl_FragColor=vec4(normalize(vN)*.5+.5,vA);' : 'gl_FragColor=vec4(sqrt(clamp(mix(vec3(dot(t.rgb/vec3(' + MEAN[i] + '),vec3(.27,.63,.10))),t.rgb/vec3(' + MEAN[i] + '),' + (i > 3 && i < 6 ? '.3' : '.8') + ')*.35,0.,1.)),1.);'}
            }
          `,
        });
      const mesh = new THREE.Mesh(this.geos[i]);
      mesh.frustumCulled = false;
      sc.add(mesh);
      for (const [k, rt] of [
        [0, A],
        [1, B],
      ]) {
        mesh.material = mat(k);
        rt.texture.generateMipmaps = false;
        rt.scissorTest = true;
        rt.viewport.set(0, 0, S, S);
        rt.scissor.set(0, 0, S, S);
        this.r.setClearColor(k ? new THREE.Color(0.5, 0.85, 0.5) : new THREE.Color(0.55, 0.55, 0.55), 0);
        this.r.setRenderTarget(rt, i);
        this.r.clear(true, true, false);
        for (let y = 0; y < FRAMES; y++)
          for (let x = 0; x < FRAMES; x++) {
            const ex = (x / (FRAMES - 1)) * 2 - 1,
              ey = (y / (FRAMES - 1)) * 2 - 1,
              tx = (ex + ey) / 2,
              tz = (ex - ey) / 2,
              d = V(tx, 1 - Math.abs(tx) - Math.abs(tz), tz).normalize();
            cam.up.set(0, 1, 0);
            if (d.y > 0.999) cam.up.set(0, 0, -1);
            cam.position
              .copy(d)
              .multiplyScalar(2)
              .add(V(0, 0.5, 0));
            cam.lookAt(0, 0.5, 0);
            cam.updateMatrixWorld();
            rt.viewport.set(x * F, y * F, F, F);
            rt.scissor.set(x * F, y * F, F, F);
            if (x === FRAMES - 1 && y === FRAMES - 1 && i === L - 1) rt.texture.generateMipmaps = true;
            this.r.setRenderTarget(rt, i);
            this.r.render(sc, cam);
          }
      }
      sc.remove(mesh);
    }
    this.r.setRenderTarget(null);
    this.r.setClearColor(old, oa);
    this.r.autoClear = ac;
    this.atlas = [A.texture, B.texture];
    this.quad = new THREE.PlaneGeometry(1, 1);
  }
  #impostor(shadow, own) {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      alphaToCoverage: !shadow,
      uniforms: { ...U, tI: { value: this.atlas[0] }, tN: { value: this.atlas[1] }, uDens: { value: 1 }, ...own },
      vertexShader: `
          attribute vec3 aP;
          attribute vec2 aH;
          attribute vec4 aC;
          uniform vec3 uO,uEye,uSunDir;
          uniform float uDens;
          varying vec2 vF;
          flat varying vec3 vI;
          flat varying vec2 vG;
          varying vec3 vP;
          flat varying vec4 vC;
          flat varying vec2 vY;
          varying float vD;
          flat varying vec3 vW;
          flat varying vec2 vB;
          void main() {
            vec3 b=uO+vec3(aP.x*1024.,aP.z*3276.75,aP.y*1024.);
            float h=aH.x*51., sp=floor(aH.y*255.+.5), rnd=aC.a;
            float d=distance(b,uEye);
            float keep=mix(1.,.16,smoothstep(1400.,9000.,d))*uDens, idx=float(gl_InstanceID)/max(1.,float(${'uCount'}));
            float s=smoothstep(keep,keep*.86,idx)*(1.-smoothstep(9500.,12500.,d));
            float grow=mix(1.,1.85,smoothstep(1400.,9000.,d));
            if(sp>4.5) s*=1.-smoothstep(1500.,2600.,d);
            if(s<=.01${shadow ? '||d<' + (NEAR - 30) + '.' : '||d<' + (NEAR - 40) + '.'}) {
              gl_Position=vec4(0.,0.,-2.,1.);
              return;
            }
            float a=rnd*6.2831, w=mix(1.18,.92,smoothstep(3.,24.,h))*(.88+.26*fract(rnd*7.3))*grow;
            h*=s*mix(1.,1.12,smoothstep(1400.,9000.,d));
            vec3 c=b+vec3(0.,h*.5,0.);
            vec3 D=${shadow ? 'uSunDir' : 'normalize(uEye-c)'};
            mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));
            vec3 L=vec3(R*D.xz,D.y).xzy;
            L.y=max(L.y,.02);
            L=normalize(L);
            vec2 t=L.xz/(abs(L.x)+L.y+abs(L.z)), e=vec2(t.x+t.y,t.x-t.y)*.5+.5;
            vec2 g=e*${FRAMES - 1}., f=floor(min(g,vec2(${(FRAMES - 1.001).toFixed(3)})));
            f=min(f,vec2(${FRAMES - 2}.));
            vec2 r=g-f;
            vG=f;
            vI=r.x+r.y<1.?vec3(1.-r.x-r.y,r.x,r.y):vec3(r.x+r.y-1.,1.-r.y,1.-r.x);
            vD=r.x+r.y<1.?0.:1.;
            vec3 rt=normalize(cross(vec3(0.,1.,0.),D+vec3(1e-4,0.,0.))), up=cross(D,rt);
            vec3 p=c+(rt*position.x*w+up*position.y*mix(w,1.,sqrt(max(0.,1.-D.y*D.y))))*h*1.06;
            p+=D*w*h*.12;
            vF=position.xy+.5;
            vP=p;
            vC=aC;
            vY=vec2(sp,a);
            vW=vec3(d,h,0.);
            vB=b.xz;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          }
        `.replace('uniform float uDens;', 'uniform float uDens,uCount;'),
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        uniform sampler2DArray tI,tN;
        varying vec2 vF;
        flat varying vec3 vI;
        flat varying vec2 vG;
        varying vec3 vP;
        flat varying vec4 vC;
        flat varying vec2 vY;
        varying float vD;
        flat varying vec3 vW;
        flat varying vec2 vB;
        ${GLSL_LIGHT}
        ${TREE_LIGHT}
        vec4 fr(sampler2DArray t, vec2 f, vec2 dx, vec2 dy) {
          vec2 u=clamp(vF,.006,.994);
          return textureGrad(t,vec3((f+u)/${FRAMES}.,vY.x),dx,dy);
        }
        void main() {
          vec2 dx=dFdx(vF)/${FRAMES}., dy=dFdy(vF)/${FRAMES}.;
          vec2 f0=vG+(vD<.5?vec2(0.):vec2(1.)), f1=vG+vec2(1.,0.), f2=vG+vec2(0.,1.);
          vec4 c=fr(tI,f0,dx,dy)*vI.x+fr(tI,f1,dx,dy)*vI.y+fr(tI,f2,dx,dy)*vI.z;
          float lod=max(0.,log2(max(length(dx),length(dy))*2048.));
          ${
            shadow
              ? 'if(c.a<.35) discard; gl_FragColor=vec4(1.);'
              : `float a=c.a*(1.+lod*.22); a=clamp((a-.40)/max(fwidth(c.a),.08)+.5,0.,1.); if(vW.x<${NEAR}.) a*=step(1.-smoothstep(${NEAR - 34}.,${NEAR}.,vW.x),ign(gl_FragCoord.xy+vC.a*61.)); if(a<.03) discard; c.rgb/=max(c.a,.08);
          vec4 q=fr(tN,f0,dx,dy)*vI.x+fr(tN,f1,dx,dy)*vI.y+fr(tN,f2,dx,dy)*vI.z; q/=max(c.a,.08); vec3 n=normalize(q.xyz*2.-1.); float s=sin(vY.y),k=cos(vY.y); n.xz=mat2(k,-s,s,k)*n.xz; vec3 alb=tint(vC.rgb,vY.x)*(.86+.28*fract(vC.a*3.7))*(c.rgb*c.rgb/.35); gT=vec3(vB.x,vW.y,vB.y); gl_FragColor=vec4(treeShade(alb,normalize(n),q.a,vP,vW.x<900.),a);`
          }
        }
      `,
    });
  }
  #chunk(c) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = this.quad.index;
    g.setAttribute('position', this.quad.attributes.position);
    const b16 = new THREE.InstancedInterleavedBuffer(c.u16, 6),
      b8 = new THREE.InstancedInterleavedBuffer(c.u8, 12);
    g.setAttribute('aP', new THREE.InterleavedBufferAttribute(b16, 3, 0, true));
    g.setAttribute('aH', new THREE.InterleavedBufferAttribute(b8, 2, 6, true));
    g.setAttribute('aC', new THREE.InterleavedBufferAttribute(b8, 4, 8, true));
    g.instanceCount = c.n;
    const own = { uO: { value: V(c.x, c.y, c.z) }, uCount: { value: c.n } };
    let lo = 1e9,
      hi = 0;
    for (let i = 2; i < c.n * 6; i += 6) {
      const y = c.y + c.u16[i] / 20;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    c.box = new THREE.Box3(V(c.x, lo - 5, c.z), V(c.x + this.cell, hi + 45, c.z + this.cell));
    c.mesh = new THREE.Mesh(g, this.#impostor(false, own));
    c.mesh.frustumCulled = false;
    c.mesh.matrixAutoUpdate = false;
    c.mesh.userData = { col: c.mesh.material, dep: this.#impostor(true, own) };
    this.group.add(c.mesh);
  }
  /** how many trees stand within r of a point */
  crowd(x, z, r) {
    let n = 0;
    for (const c of this.chunks) {
      if (x < c.x - r || z < c.z - r || x > c.x + this.cell + r || z > c.z + this.cell + r) continue;
      for (let i = 0; i < c.n; i++) if (Math.hypot(c.x + c.u16[i * 6] / 64 - x, c.z + c.u16[i * 6 + 1] / 64 - z) < r) n++;
    }
    return n;
  }
  update(cam, frustum) {
    const e = cam.position;
    this.stats = { near: 0, far: 0 };
    for (const c of this.chunks) {
      const d = (c.d = c.box.distanceToPoint(e));
      c.mesh.visible = d < 12500 && frustum.intersectsBox(c.box);
      const s = THREE.MathUtils.smoothstep(d, 1400, 9000),
        keep = 1 + (0.16 - 1) * s;
      c.mesh.geometry.instanceCount = Math.ceil(c.n * Math.min(1, keep));
      if (c.mesh.visible) this.stats.far += c.mesh.geometry.instanceCount;
    }
    if (this.last.distanceTo(e) > 7) {
      this.last.copy(e);
      this.#gather(e);
    }
    for (const m of this.near) this.stats.near += m.geometry.instanceCount;
  }
  #gather(e) {
    const R = NEAR + 9,
      cnt = this.near.map(() => 0);
    for (const c of this.chunks) {
      if (c.d > R) continue;
      for (let i = 0; i < c.n; i++) {
        const o = i * 6,
          x = c.x + c.u16[o] / 64,
          z = c.z + c.u16[o + 1] / 64,
          dx = x - e.x,
          dz = z - e.z;
        if (dx * dx + dz * dz > R * R) continue;
        const y = c.y + c.u16[o + 2] / 20,
          dy = y - e.y;
        if (dx * dx + dz * dz + dy * dy > R * R) continue;
        const b = i * 12,
          s = c.u8[b + 7],
          k = cnt[s];
        if (k >= 6000) continue;
        cnt[s]++;
        const A = this.near[s].geometry.attributes;
        A.iPos.array.set([x, y, z], k * 3);
        A.iHS.array[k * 2] = c.u8[b + 6] / 5;
        A.iCol.array.set([c.u8[b + 8] / 255, c.u8[b + 9] / 255, c.u8[b + 10] / 255], k * 3);
        A.iRnd.array[k] = c.u8[b + 11] / 255;
      }
    }
    this.near.forEach((m, s) => {
      const g = m.geometry;
      g.instanceCount = cnt[s];
      m.visible = cnt[s] > 0;
      for (const k of ['iPos', 'iHS', 'iCol', 'iRnd']) {
        g.attributes[k].clearUpdateRanges();
        g.attributes[k].addUpdateRange(0, cnt[s] * g.attributes[k].itemSize);
        g.attributes[k].needsUpdate = true;
      }
    });
  }
  castInto(cam, r, i, R) {
    const was = [],
      f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const m of this.near) {
      was.push(m.visible);
      m.material = m.userData.dep;
    }
    for (const c of this.chunks) {
      was.push(c.mesh.visible);
      c.mesh.visible = i > 0 && c.d < R * 2.4 && f.intersectsBox(c.box);
      c.mesh.material = c.mesh.userData.dep;
    }
    r.render(this.group, cam);
    let k = 0;
    for (const m of this.near) {
      m.visible = was[k++];
      m.material = m.userData.col;
    }
    for (const c of this.chunks) {
      c.mesh.visible = was[k++];
      c.mesh.material = c.mesh.userData.col;
    }
  }
}
