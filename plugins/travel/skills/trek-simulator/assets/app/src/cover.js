import * as THREE from 'three';
import { U, GLSL_LIGHT } from './shared.js';
import { TREELINE, f } from './config.js';
const HALF = 144,
  RES = 1024,
  rng = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const CAP = /* glsl */ `
  uniform highp sampler2D uGA,uGB;
  uniform vec2 uGO;
  vec2 gUv(vec2 p) {
    vec2 u=(p-uGO)/${2 * HALF}.;
    return vec2(u.x+.5,.5-u.y);
  }
  vec3 gAlb(vec4 b) {
    vec3 c=vec3(floor(b.r)/255.,fract(b.r),b.g);
    return c*c;
  }
`;

/** Everything that grows or lies on the ground within ~130 m: turf, flowers, stones. Placed on the GPU from a top-down capture of the terrain. */
export class Cover {
  constructor(renderer, scene) {
    this.r = renderer;
    this.g = new THREE.Group();
    scene.add(this.g);
    this.rt = new THREE.WebGLRenderTarget(RES, RES, {
      count: 2,
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    this.cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 9000);
    this.cam.up.set(0, 0, -1);
    this.at = new THREE.Vector3(1e9);
    this.t = 0;
    this.u = { ...U, uGA: { value: this.rt.textures[0] }, uGB: { value: this.rt.textures[1] }, uGO: { value: new THREE.Vector2() } };
    this.turf = [
      [0.15, 0, 19, 11, 0.92],
      [0.36, 16, 54, 6, 1.6],
      [0.92, 46, 130, 5, 3.0],
    ].map(a => this.#turf(...a));
    this.flowers = this.#flowers();
    this.stones = [0, 1, 2, 3, 4, 5].map(i => this.#stones(i));
  }
  #lattice(geo, cell, r0, r1) {
    // one instance per lattice cell in the ring r0..r1
    const n = Math.ceil(r1 / cell),
      o = [];
    for (let y = -n; y <= n; y++)
      for (let x = -n; x <= n; x++) {
        const d = Math.hypot(x, y) * cell;
        if (d < r1 + cell && d > r0 - cell * 2) o.push(x, y);
      }
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    g.setAttribute('cellId', new THREE.InstancedBufferAttribute(new Int16Array(o), 2));
    g.instanceCount = o.length / 2;
    return g;
  }
  #turf(cell, r0, r1, blades, size) {
    const r = rng(9 + blades),
      p = [],
      ix = [],
      e = [];
    for (let b = 0; b < blades; b++) {
      const a = r() * 6.283,
        d = Math.sqrt(r()) * 0.62,
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        f = r() * 6.283,
        h = 0.4 + r() * 0.85,
        lean = 0.2 + r() * 1.05,
        seg = size > 2 ? 1 : 2,
        o = p.length / 3;
      for (let i = 0; i <= seg; i++) {
        const t = i / (seg + 0.0001);
        for (const s of [-1, 1]) {
          p.push(x, z, f);
          e.push(s * (1 - t * 0.55), t * 0.72, h, lean);
        }
      }
      p.push(x, z, f);
      e.push(0, 1, h, lean);
      for (let i = 0; i < seg; i++) {
        const q = o + i * 2;
        ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
      const q = o + seg * 2;
      ix.push(q, q + 1, q + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('e', new THREE.Float32BufferAttribute(e, 4));
    g.setIndex(ix);
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...this.u },
      defines: { CELL: cell.toFixed(3), R0: r0.toFixed(1), R1: r1.toFixed(1), SZ: size.toFixed(2) },
      vertexShader: `
        attribute vec2 cellId;
        attribute vec4 e;
        uniform vec3 uEye;
        uniform float uTime;
        ${CAP}
        varying vec3 vP,vN,vC;
        varying float vT;
        float h2(vec2 p) {
          p=fract(p*vec2(.1031,.1030));
          p+=dot(p,p.yx+33.33);
          return fract((p.x+p.y)*p.x);
        }
        float vn(vec2 p) {
          vec2 i=floor(p),f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);
        }
        void main() {
          vec2 id=floor(uEye.xz/CELL)+cellId, c=(id+.5+(vec2(h2(id),h2(id+71.3))-.5)*.95)*CELL;
          vec4 a=textureLod(uGA,gUv(c),0.), b=textureLod(uGB,gUv(c),0.);
          float rn=h2(id+13.7), d=distance(vec3(c.x,a.r,c.y),uEye);
          float patchy=vn(c*.19), tall=mix(.6,1.25,patchy)*mix(1.,1.35,vn(c*.031));
          float slope=1./sqrt(1.+dot(b.ba,b.ba));
          float s=smoothstep(.18,.62,a.g+(rn-.5)*.35)*smoothstep(.30,.75,a.b+(rn-.5)*.3)*step(-.5,a.a)*smoothstep(.50,.66,slope)*mix(1.,.45,smoothstep(2.,8.,a.a));
          s*=smoothstep(R0-1.,R0+R0*.18+.01,d+rn*R0*.12)*(1.-smoothstep(R1*.72,R1,d+rn*R1*.18));
          s*=step(.18,s);
          if(s<=0.||c.x!=c.x) {
            gl_Position=vec4(0.,0.,-2.,1.);
            return;
          }
          float H=.17*SZ*tall*e.z*s*(.75+.5*rn), t=e.y, an=position.z+rn*6.28;
          vec2 f=vec2(cos(an),sin(an)), sd=vec2(-f.y,f.x);
          vec2 q=position.xy*CELL*.9;
          float wind=.35*sin(uTime*1.9+c.x*.33+c.y*.21)+.25*sin(uTime*3.1+c.x*.9)+.4*vn(c*.05+uTime*.35);
          float ln=(e.w+wind*.35)*H*.8*t*t;
          vec2 xz=c+q+f*ln+sd*e.x*.0036*SZ*(1.+.5*rn)*(1.+d*.014);
          float gy=a.r+dot(b.ba,-(q+f*ln*.6));
          vP=vec3(xz.x,gy+H*t*(1.-.25*e.w*t)-.01,xz.y);
          vec3 gn=normalize(vec3(b.b,1.,b.a));
          vN=normalize(gn+vec3(f.x,0.,f.y)*.28*t+vec3(sd.x,0.,sd.y)*e.x*.25);
          vec3 al=gAlb(b);
          float l=dot(al,vec3(.27,.63,.1));
          vec3 straw=l*vec3(1.75,1.45,.62);
          vC=mix(al,straw,smoothstep(.55,.95,h2(id+position.xy)*.6+patchy*.45)*.42*t)*mix(.88,1.14,vn(c*.7));
          vT=t;
          gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
        }
      `,
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        ${GLSL_LIGHT}
        varying vec3 vP,vN,vC;
        varying float vT;
        void main() {
          vec3 n=normalize(vN), V=normalize(uEye-vP);
          float s=terrainSun(vP);
          if(s>0.) s*=cloudSun(vP);
          if(s>0.) s*=nearSun(vP,vec3(0.,1.,0.));
          float ao=mix(.42,1.,vT);
          float d=max((dot(n,uSunDir)+.25)/1.25,0.)+.45*vT*pow(max(dot(-V,uSunDir),0.),3.);
          gl_FragColor=vec4(haze(vC*mix(.70,1.26,vT)*(uSunE*s*d*mix(.65,1.,vT)+skyLight(n,ao)),vP),1.);
        }
      `,
    });
    const mesh = new THREE.Mesh(this.#lattice(g, cell, r0, r1), m);
    mesh.frustumCulled = false;
    this.g.add(mesh);
    return mesh;
  }
  #flowers() {
    const p = [],
      ix = [],
      e = [];
    for (let f = 0; f < 3; f++) {
      const o = p.length / 3,
        ox = Math.cos(f * 2.1) * 0.32,
        oz = Math.sin(f * 2.1) * 0.32;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * 6.283;
        p.push(Math.cos(a), i & 1 ? 0.25 : 0.05, Math.sin(a));
        e.push(ox, oz, f);
      }
      p.push(0, -0.12, 0);
      e.push(ox, oz, f);
      for (let i = 0; i < 6; i++) ix.push(o + i, o + ((i + 1) % 6), o + 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('e', new THREE.Float32BufferAttribute(e, 3));
    g.setIndex(ix);
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...this.u },
      vertexShader: `
        attribute vec2 cellId;
        attribute vec3 e;
        uniform vec3 uEye;
        uniform float uTime;
        ${CAP}
        varying vec3 vP,vC;
        float h2(vec2 p) {
          p=fract(p*vec2(.1031,.1030));
          p+=dot(p,p.yx+33.33);
          return fract((p.x+p.y)*p.x);
        }
        float vn(vec2 p) {
          vec2 i=floor(p),f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);
        }
        void main() {
          vec2 id=floor(uEye.xz/.62)+cellId, c=(id+vec2(h2(id+3.1),h2(id+7.7)))*.62;
          vec4 a=textureLod(uGA,gUv(c),0.), b=textureLod(uGB,gUv(c),0.);
          float rn=h2(id+1.7), d=distance(vec3(c.x,a.r,c.y),uEye);
          float field=vn(c*.055+31.), kind=vn(c*.083)*.7+rn*.3;
          float s=step(.55,a.g)*step(.8,a.b)*step(-.5,a.a)*(1.-smoothstep(1.,4.,a.a))*step(1.-smoothstep(.42,.75,field)*.75,rn)*(1.-smoothstep(26.,40.,d));
          s*=1.-smoothstep(${f(TREELINE + 250)},${f(TREELINE + 550)},a.r);
          if(s<=.02) {
            gl_Position=vec4(0.,0.,-2.,1.);
            return;
          }
          vec2 q=(e.xy+vec2(h2(id+e.z),h2(id-e.z))-.5)*.5;
          float sz=mix(.007,.0135,h2(id+e.z*3.))*s*(1.+d*.030);
          float H=mix(.10,.24,h2(id+e.z*9.));
          vec3 w=vec3(sin(uTime*2.+c.x),0.,cos(uTime*1.7+c.y))*.012;
          vP=vec3(c.x+q.x,a.r-dot(b.ba,q)+H,c.y+q.y)+w;
          vec2 tl=(vec2(h2(id+e.z*5.),h2(id+e.z*6.))-.5)*1.7;
          vP+=normalize(vec3(1.,-tl.x,0.))*position.x*sz+normalize(vec3(0.,-tl.y,1.))*position.z*sz+vec3(tl.x,1.,tl.y)*position.y*sz;
          vC=kind<.34?vec3(.62,.42,.03):kind<.52?vec3(.52,.52,.46):kind<.68?vec3(.36,.09,.24):vec3(.13,.10,.40);
          if(length(position.xz)<.1) vC=mix(vC,vec3(.6,.4,.03),.7);
          gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
        }
      `,
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        ${GLSL_LIGHT}
        varying vec3 vP,vC;
        void main() {
          float s=terrainSun(vP);
          if(s>0.) s*=cloudSun(vP);
          if(s>0.) s*=nearSun(vP,vec3(0.,1.,0.));
          gl_FragColor=vec4(haze(vC*(uSunE*s*max(uSunDir.y,.0)+skyLight(vec3(0.,1.,0.),.9)),vP),1.);
        }
      `,
    });
    const mesh = new THREE.Mesh(this.#lattice(g, 0.62, 0, 40), m);
    mesh.frustumCulled = false;
    this.g.add(mesh);
    return mesh;
  }
  #stones(i) {
    // split blocks: a sphere cut by random planes, then roughened
    const r = rng(101 + i * 17),
      g0 = new THREE.IcosahedronGeometry(1, i < 3 ? 6 : 4),
      P = g0.attributes.position,
      pl = [];
    for (let k = 0; k < 13; k++) {
      const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      pl.push([v, 0.5 + r() * 0.42]);
    }
    const sx = 1 + r() * 0.7,
      sy = 0.55 + r() * 0.4,
      d = new THREE.Vector3();
    const map = new Map(),
      pos = [],
      idx = [];
    for (let k = 0; k < P.count; k++) {
      d.fromBufferAttribute(P, k).normalize();
      const key = d
        .toArray()
        .map(v => v.toFixed(3))
        .join();
      let id = map.get(key);
      if (id == null) {
        let q = 1;
        for (const [n, h] of pl) {
          const c = d.dot(n);
          if (c > 0.02) q = Math.min(q, h / c);
        }
        q *= 1 + 0.025 * Math.sin(d.x * 17 + i) * Math.sin(d.y * 23) + 0.015 * Math.sin(d.z * 41 + d.x * 31);
        id = pos.length / 3;
        pos.push(d.x * q * sx, d.y * q * sy, d.z * q);
        map.set(key, id);
      }
      idx.push(id);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const cell = i < 3 ? 6.4 : 1.55,
      R = i < 3 ? 128 : 52,
      big = i < 3;
    const vs = `
      attribute vec2 cellId;
      uniform vec3 uEye;
      ${CAP}
      varying vec3 vP,vN,vC,vL;
      varying float vV,vH;
      float h2(vec2 p) {
        p=fract(p*vec2(.1031,.1030));
        p+=dot(p,p.yx+33.33);
        return fract((p.x+p.y)*p.x);
      }
      float vn(vec2 p) {
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);
      }
      void main() {
        vec2 id=floor(uEye.xz/${cell.toFixed(2)})+cellId, k=id+${(i * 37.7).toFixed(1)}, c=(id+vec2(h2(k),h2(k+5.5)))*${cell.toFixed(2)};
        vec4 a=textureLod(uGA,gUv(c),0.), b=textureLod(uGB,gUv(c),0.);
        float rn=h2(k+2.2), d=distance(vec3(c.x,a.r,c.y),uEye), slope=1./sqrt(1.+dot(b.ba,b.ba));
        float fld=smoothstep(.42,.74,vn(c*.045+${i.toFixed(1)}*3.)*.65+vn(c*.21)*.35);
        float s=mix(.12+.80*fld,.34*fld*fld,a.g)*(1.+2.2*smoothstep(${f(TREELINE + 400)},${f(TREELINE + 600)},a.r)*(1.-a.g))*smoothstep(${f(TREELINE - 750)},${f(TREELINE - 450)},a.r)*step(-.5,a.a)*(1.-smoothstep(3.,6.,a.a))*smoothstep(.78,.86,slope)*smoothstep(${big ? '1.0,1.9' : '.25,.6'},a.b);
        if(rn>s) {
          gl_Position=vec4(0.,0.,-2.,1.);
          return;
        }
        float q=h2(k+9.1), sz=${big ? 'mix(.22,1.15,q*q*q)' : 'mix(.05,.24,q*q)'}*(1.-smoothstep(${(R * 0.8).toFixed(1)},${R.toFixed(1)},d));
        float an=rn*47., t=(h2(k+4.4)-.5)*.7;
        mat2 Rm=mat2(cos(an),sin(an),-sin(an),cos(an)), T=mat2(cos(t),sin(t),-sin(t),cos(t));
        vec3 p=position, n=normal;
        p.xy=T*p.xy;
        n.xy=T*n.xy;
        p.xz=Rm*p.xz;
        n.xz=Rm*n.xz;
        vL=position*sz;
        vN=n;
        vec3 gn=normalize(vec3(b.b,1.,b.a)), gx=normalize(vec3(1.,-b.b,0.)), gz=cross(gx,gn);
        mat3 B=mat3(gx,gn,gz);
        vN=B*n;
        vP=vec3(c.x,a.r,c.y)+B*(p*sz-vec3(0.,sz*mix(.12,.42,h2(k+6.6)),0.));
        vH=p.y+mix(-.12,-.42,h2(k+6.6));
        vC=gAlb(b);
        vV=a.g;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }
    `;
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u },
      vertexShader: vs,
      fragmentShader: `
        precision highp sampler2DShadow;
        precision highp sampler2DArray;
        ${GLSL_LIGHT}
        uniform highp sampler2DArray uDetA;
        varying vec3 vP,vN,vC,vL;
        varying float vV,vH;
        void main() {
          vec3 nf=normalize(cross(dFdx(vP),dFdy(vP)));
          if(dot(nf,uEye-vP)<0.) nf=-nf;
          vec3 n=normalize(mix(normalize(vN),nf,.75)), a=abs(n);
          vec2 u=(a.y>max(a.x,a.z)?vL.xz:a.x>a.z?vL.zy:vL.xy)*.55;
          vec4 t=texture(uDetA,vec3(u,5.));
          vec4 t2=texture(uDetA,vec3(u*3.1+.3,2.));
          float l=dot(vC,vec3(.27,.63,.10));
          vec3 c=mix(vec3(.150,.147,.138),vec3(l)*1.15,.45)*(t.rgb*2.)*(t2.rgb*1.3+.35);
          float moss=smoothstep(.25,.8,n.y+t.a*.4-.4)*vV;
          c=mix(c,vC*.9,moss*.45);
          float s=terrainSun(vP);
          if(s>0.) s*=cloudSun(vP);
          if(s>0.) s*=nearSun(vP,n);
          c=mix(vC*.8,c,smoothstep(-.02,.16,vH+t.a*.12-.06));
          float ao=(smoothstep(-.9,.5,n.y)*.45+.55)*mix(.55,1.,smoothstep(0.,.45,vH));
          gl_FragColor=vec4(haze(c*(uSunE*s*max(dot(n,uSunDir),0.)+skyLight(n,ao)),vP),1.);
        }
      `,
    });
    const mesh = new THREE.Mesh(this.#lattice(g, cell, 0, R), m);
    mesh.frustumCulled = false;
    mesh.userData = {
      col: m,
      dep: new THREE.ShaderMaterial({ uniforms: { ...this.u }, vertexShader: vs, fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }' }),
    };
    this.g.add(mesh);
    return mesh;
  }
  update(cam, agl, terrain) {
    this.g.visible = agl < 110;
    if (!this.g.visible) return;
    const e = cam.position;
    this.t++;
    if (Math.hypot(e.x - this.at.x, e.z - this.at.z) > 6 || this.t % 20 === 0) {
      this.at.copy(e);
      const s = (2 * HALF) / RES,
        c = this.cam,
        x = Math.round(e.x / s) * s,
        z = Math.round(e.z / s) * s;
      c.position.set(x, 6000, z);
      c.lookAt(x, 0, z);
      c.updateMatrixWorld();
      this.u.uGO.value.set(x, z);
      const r = this.r,
        ac = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.rt);
      r.clear(true, true, false);
      terrain.capture(c, r);
      r.setRenderTarget(null);
      r.autoClear = ac;
    }
  }
  castInto(cam, r, i) {
    if (!this.g.visible || i > 1) return;
    for (const m of this.g.children) m.visible = !!m.userData.dep;
    for (const m of this.stones) m.material = m.userData.dep;
    r.render(this.g, cam);
    for (const m of this.g.children) m.visible = true;
    for (const m of this.stones) m.material = m.userData.col;
  }
}
