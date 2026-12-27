import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
export const OV = {
  tDepth: { value: null },
  uRes: { value: new THREE.Vector2() },
  uNF: { value: new THREE.Vector2() },
  uTime: { value: 0 },
  uNow: { value: new THREE.Vector2() },
  uDim: { value: 0 },
  uWide: { value: 1 },
  uXray: { value: 0 },
  uFar: { value: 0 },
}; // uXray: how much of a hidden route shows through a ridge; uFar: every day at full strength; both from high up only
const DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uRes,uNF;
  float sceneZ(vec2 uv) {
    float d=texture(tDepth,uv).r;
    return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));
  }
`;

/** Final pass: writes the graded picture to the screen, then draws map graphics on top in display colours. */
export class OverlayPass extends Pass {
  constructor(camera) {
    super('Overlay');
    this.needsDepthTexture = true;
    this.needsSwap = false;
    this.cam = camera;
    this.scene3 = new THREE.Scene();
    this.lines = new THREE.Scene();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.mix = new FullScreenQuad(
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { t: { value: this.rt.texture } },
        vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ gl_FragColor=texture2D(t,u); }',
      }),
    );
    this.copy = new FullScreenQuad(
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: { t: { value: null }, k: { value: 1 } },
        vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: `
          uniform sampler2D t;
          uniform float k;
          varying vec2 u;
          void main() {
            vec3 c=max(texture2D(t,u).rgb,0.)*k;
            c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
            float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
            gl_FragColor=vec4(c+(n-.5)/255.,1.);
          }
        `,
      }),
    );
  }
  setDepthTexture(t) {
    OV.tDepth.value = t;
  }
  render(r, input) {
    this.copy.material.uniforms.t.value = input.texture;
    r.setRenderTarget(this.renderToScreen ? null : input);
    this.copy.render(r);
    r.getDrawingBufferSize(OV.uRes.value);
    OV.uNF.value.set(this.cam.near, this.cam.far);
    const a = r.autoClear,
      S = OV.uRes.value;
    if (this.rt.width !== S.x || this.rt.height !== S.y) this.rt.setSize(S.x, S.y);
    r.setRenderTarget(this.rt);
    r.setClearColor(0, 0);
    r.clear();
    r.autoClear = false;
    r.render(this.lines, this.cam);
    r.setRenderTarget(this.renderToScreen ? null : input);
    this.mix.render(r);
    r.render(this.scene3, this.cam);
    r.autoClear = a;
  }
}

/** Route ribbon: screen-space width, soft depth test, faint where a ridge hides it. */
export class Trail {
  constructor(scene, journey) {
    this.g = new THREE.Group();
    scene.add(this.g);
    this.m = [];
    for (const l of journey.legs) {
      const st = l.trek ? 1 : 2,
        n = Math.floor((l.n - 1) / st) + 1,
        P = new Float32Array(n * 6),
        A = new Float32Array(n * 6),
        S = new Float32Array(n * 4),
        ix = [];
      for (let k = 0; k < n; k++) {
        const i = Math.min(l.n - 1, k * st),
          a = Math.max(0, i - 2),
          b = Math.min(l.n - 1, i + 2),
          dx = l.x[b] - l.x[a],
          dy = l.y[b] - l.y[a],
          dz = l.z[b] - l.z[a];
        for (let s = 0; s < 2; s++) {
          const o = k * 2 + s;
          P.set([l.x[i], l.y[i] + (l.kind === 'gondola' ? 0 : 0.12), l.z[i]], o * 3);
          A.set([dx, dy, dz], o * 3);
          S.set([s * 2 - 1, i * l.step], o * 2);
        }
        if (k) {
          const o = k * 2;
          ix.push(o - 2, o - 1, o, o, o - 1, o + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('dir', new THREE.BufferAttribute(A, 3));
      g.setAttribute('sd', new THREE.BufferAttribute(S, 2));
      g.setIndex(ix);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          ...OV,
          uCol: { value: new THREE.Color(l.color).convertLinearToSRGB() },
          uS: { value: 0 },
          uAct: { value: 0 },
          uDash: { value: l.kind === 'bus' ? 1 : l.trek ? 0 : 0.6 },
        },
        vertexShader: `
          attribute vec3 dir;
          attribute vec2 sd;
          uniform vec2 uRes;
          uniform float uAct,uDash,uWide;
          varying float vE,vS,vZ,vW,vPx;
          varying vec4 vC;
          void main() {
            vec4 v=viewMatrix*vec4(position,1.);
            vec4 c=projectionMatrix*v, d=projectionMatrix*(viewMatrix*vec4(position+normalize(dir)*max(.5,-v.z*.002),1.));
            vec2 q=(d.xy/d.w-c.xy/c.w)*uRes;
            float L=length(q);
            q=L>1e-4?q/L:vec2(1.,0.);
            float px=uRes.y*.5*projectionMatrix[1][1]/max(c.w,.1), sc=uRes.y/1080.;
            float w=clamp(px*.42,mix(1.5,2.3,uAct)*uWide*sc*(uDash>0.?.8:1.),5.5*sc);
            vPx=1./max(px,1e-3);
            vW=w+1.6*sc;
            vE=sd.x*vW;
            vS=sd.y;
            vZ=-v.z;
            c.xy+=vec2(-q.y,q.x)*vE/uRes*2.*c.w;
            if(-v.z<.2) c=vec4(0.,0.,-2.,1.);
            vC=c;
            gl_Position=c;
          }
        `,
        fragmentShader:
          DEPTH +
          `
            uniform vec3 uCol;
            uniform float uS,uAct,uDash,uTime,uDim,uXray,uFar;
            varying float vE,vS,vZ,vW,vPx;
            void main() {
              float sc=uRes.y/1080., w=vW-1.6*sc, e=abs(vE), core=smoothstep(w+.7,w-.7,e), rim=smoothstep(vW+.2,vW-1.2,e);
              float z=sceneZ(gl_FragCoord.xy/uRes), hid=smoothstep(.0,1.,(vZ-z-(.12+vZ*.015))/(.2+vZ*.026));
              float walked=smoothstep(1.,-1.,(vS-uS)/max(vPx,.3));
              vec3 c=mix(uCol,mix(uCol,vec3(1.),.72),walked*uAct*smoothstep(w*.62,w*.30,e));
              float a=mix(mix(.36,1.,uFar),1.,uAct);
              if(uDash>0.) {
                float p=vPx*mix(24.,14.,step(.8,uDash)<.5?0.:1.)*sc;
                p=exp2(ceil(log2(p)));
                float f=abs(fract(vS/p)-.5)*2.;
                core*=smoothstep(.62,.5,f);
                rim*=smoothstep(.74,.6,f);
              }
              float near=smoothstep(4.,70.,vZ);
              vec3 o=mix(vec3(.05,.06,.08),c,core);
              a*=max(core,rim*.5)*mix(1.,uXray,hid)*mix(1.,uDash>0.?smoothstep(8.,12.,abs(vS-uS)):smoothstep(.75,1.5,abs(vS-uS)),uAct)*mix(.30,1.,near)*(1.-uDim);
              if(a<.004) discard;
              gl_FragColor=vec4(o*a,a);
            }
          `,
      });
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = l.trek ? 2 : 1;
      this.g.add(m);
      this.m.push(m);
    }
  }
  update(s) {
    this.m.forEach((m, i) => {
      const u = m.material.uniforms,
        on = s.leg.i === i ? 1 : 0;
      u.uAct.value += (on - u.uAct.value) * 0.12;
      u.uS.value = i < s.leg.i ? 1e9 : i > s.leg.i ? -1e9 : s.s;
    });
  }
}

/** "You are here": a small disc + stem that stays readable from any distance, and shows through ridges as an outline. */
export class Beacon {
  constructor(scene) {
    this.p = new THREE.Vector3();
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { ...OV, uP: { value: this.p }, uCol: { value: new THREE.Color() }, uA: { value: 1 } },
      vertexShader: `
        uniform vec3 uP;
        uniform vec2 uRes;
        varying vec2 q;
        varying float vZ,vB;
        void main() {
          q=position.xy;
          vec4 v=viewMatrix*vec4(uP,1.);
          vZ=-v.z;
          vec4 c=projectionMatrix*v;
          float s=uRes.y/1080.;
          c.xy+=vec2(q.x*30.,q.y*30.+34.)*s/uRes*2.*c.w;
          gl_Position=vZ<.3?vec4(0.,0.,-2.,1.):c;
        }
      `,
      fragmentShader:
        DEPTH +
        `
          uniform vec3 uCol,uP;
          uniform float uTime,uA;
          varying vec2 q;
          varying float vZ;
          void main() {
            vec2 p=q*30.;
            float r=length(p), w=1.1;
            float ring=smoothstep(11.+w,11.-w,r), dot_=smoothstep(7.+w,7.-w,r);
            vec2 t=p+vec2(0.,11.);
            float stem=smoothstep(1.6,.6,abs(p.x))*step(p.y,-10.)*step(-34.,p.y);
            float tip=smoothstep(3.6,2.2,length(p+vec2(0.,33.)));
            float a=max(max(ring,stem),tip);
            float sh=smoothstep(17.,9.,r)*.35;
            vec3 c=mix(vec3(1.),uCol,dot_);
            gl_FragColor=vec4(mix(vec3(0.),c,step(.01,a)*min(1.,a*1.3)),max(a,sh)*uA);
            if(gl_FragColor.a<.004) discard;
          }
        `,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 3), this.mat);
    m.geometry.translate(0, -0.35, 0);
    m.frustumCulled = false;
    m.renderOrder = 5;
    scene.add(m);
    this.mesh = m;
  }
  update(p, color, eye) {
    this.p.copy(p);
    this.p.y += 2.1;
    this.mat.uniforms.uCol.value.set(color).convertLinearToSRGB();
    this.mat.uniforms.uA.value = THREE.MathUtils.smoothstep(eye.distanceTo(p), 45, 90) * (this.k ?? 1);
  }
}
