import * as THREE from 'three';
import { U, GLSL_LIGHT } from './shared.js';
/** Mountain streams and waterfalls: ribbons laid in their beds, dark where they run flat, white where they fall. */
export class Streams {
  constructor(scene) {
    this.scene = scene;
  }
  async load() {
    const a = new Float32Array(await (await fetch('data/streams.bin')).arrayBuffer()),
      n = a.length / 5,
      P = new Float32Array(n * 6),
      D = new Float32Array(n * 6),
      S = new Float32Array(n * 8),
      ix = [];
    let id = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 5,
        first = a[o + 3] < 0,
        last = i === n - 1 || a[o + 8] < 0,
        p = first ? o : o - 5,
        q = last ? o : o + 5,
        dx = a[q] - a[p],
        dy = a[q + 1] - a[p + 1],
        dz = a[q + 2] - a[p + 2],
        L = Math.hypot(dx, dz) || 1;
      if (first) id = Math.random();
      for (let k = 0; k < 2; k++) {
        P.set([a[o], a[o + 1], a[o + 2]], (i * 2 + k) * 3);
        D.set([-dz / L, 0, dx / L], (i * 2 + k) * 3);
        S.set([k * 2 - 1, Math.abs(a[o + 3]) * (first || last ? 0.3 : 1), a[o + 4] + id * 500, Math.max(0, -dy / L)], (i * 2 + k) * 4);
      }
      if (!first) ix.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(D, 3));
    g.setAttribute('st', new THREE.BufferAttribute(S, 4));
    g.setIndex(ix);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
        uniforms: U,
        vertexShader: `
          attribute vec4 st;
          uniform vec3 uEye;
          varying vec3 vP;
          varying vec4 vS;
          varying float vD;
          void main() {
            float d=distance(position,uEye);
            vD=d;
            float f=smoothstep(.35,.9,st.w);
            vec3 p=position+normal*st.x*max(st.y*.5*(1.+f*.5),d*.0007*f);
            p.y+=.10+d*.0022;
            vP=p;
            vS=st;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          }
        `,
        fragmentShader: `
          precision highp sampler2DShadow;
          precision highp sampler2DArray;
          ${GLSL_LIGHT}
          varying vec3 vP;
          varying vec4 vS;
          varying float vD;
          void main() {
            float t=vS.z, f=smoothstep(.34,1.,vS.w+(vnoise(vec2(t*.21,3.))-.5)*.45), q=t-uTime*(1.1+3.6*f), x=vS.x*max(vS.y,.6)*.5+(vnoise(vec2(t*.8,7.))-.5)*.5;
            float fine=1.-smoothstep(9.,38.,vD), mid=1.-smoothstep(30.,120.,vD), a=vnoise(vec2(x*5.5,q*.75)), b=mix(.5,vnoise(vec2(x*13.,q*2.1+5.)),mid), c=mix(.5,vnoise(vec2(x*31.,q*4.6)),fine), n=a*.46+b*.32+c*.22, rk=vnoise(vec2(x*3.3+11.,t*1.25))*.65+vnoise(vec2(x*8.,t*3.1))*.35; // streaks run with the water, stones stay
            float foam=mix(smoothstep(.60,.82,rk*.55+n*.62),smoothstep(.22,.72,n)*.85+.10,f), edge=smoothstep(1.,.62,abs(vS.x)+(vnoise(vec2(t*1.7,sign(vS.x)*3.))*.6+vnoise(vec2(t*5.3,sign(vS.x)*9.))*.4-.35)*.75);
            float al=edge*mix(.88,smoothstep(.16,.52,n+f*.16),f)*mix(1.-smoothstep(500.,1500.,vD),1.-smoothstep(6000.,11000.,vD),f);
            if(!(al>.01)) discard;
            vec3 N=normalize(vec3((a-.5)*.9+(c-.5)*.8,1.,(b-.5)*1.1)), V=normalize(uEye-vP);
            float s=terrainSun(vP);
            if(s>0.) s*=cloudSun(vP);
            if(s>0.) s*=nearSun(vP,N);
            float F=.03+.97*pow(clamp(1.-dot(N,V),0.,1.),5.);
            vec3 R=reflect(-V,N);
            R.y=abs(R.y)+.05;
            vec3 L=uSunE*s*mix(max(uSunDir.y,0.),.8,f)+skyLight(N,.9);
            vec3 bed=mix(vec3(.013,.016,.011),vec3(.050,.043,.030),smoothstep(.35,.75,rk));
            gl_FragColor=vec4(haze(mix(mix(bed*L,textureLod(uSkyHz,normalize(R),2.).rgb,min(F*.55,.22)),vec3(.56,.60,.62)*L*mix(.38,1.,smoothstep(.3,.75,n)),foam),vP),al);
          }
        `,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 1;
    this.scene.add(m);
    this.mesh = m;
  }
}
