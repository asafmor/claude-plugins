import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U, ROOT } from './shared.js';
import { WORLD, f } from './config.js';
const CELL = (2 * ROOT) / 4096; // metres per cell of the height map

/** Mountain shadows: for every 8 m cell, how high the shadow of the surrounding ridges reaches. Swept in slices so the sun can move freely. */
export class RidgeShadows {
  constructor(r, heights) {
    const S = 4096,
      mips = [{ data: heights, width: S, height: S }];
    for (let s = S / 2; s >= 64; s /= 2) {
      const a = mips.at(-1).data,
        w = s * 2,
        d = new Float32Array(s * s);
      for (let y = 0, i = 0; y < s; y++)
        for (let x = 0; x < s; x++, i++) {
          const k = y * 2 * w + x * 2;
          d[i] = Math.max((a[k] + a[k + 1] + a[k + w] + a[k + w + 1]) / 4, Math.max(a[k], a[k + 1], a[k + w], a[k + w + 1]) - (CELL * 1024) / s);
        }
      mips.push({ data: d, width: s, height: s });
    }
    const t = (this.tex = new THREE.DataTexture(heights, S, S, THREE.RedFormat, THREE.FloatType));
    t.mipmaps = mips;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.r = r;
    this.rt = new THREE.WebGLRenderTarget(S, S, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    U.uOvH.value = t;
    U.uTS.value = this.rt.texture;
    this.sun = new THREE.Vector3();
    this.side = 0;
    this.row = 0;
    this.S = S;
    this.hold = 0;
    this.q = new FullScreenQuad(
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: { H: { value: t }, sun: { value: this.sun } },
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: `
          uniform sampler2D H;
          uniform vec3 sun;
          out vec4 o;
          void main() {
            vec2 uv=gl_FragCoord.xy/4096.;
            float h=textureLod(H,uv,0.).r, L=max(length(sun.xz),1e-4), t=max(sun.y,.004)/L, best=-300., bd=20., d=${f(CELL * 1.9)};
            vec2 dir=sun.xz/L;
            for(int i=0;i<140;i++) {
              vec2 q=uv+dir*d/${f(2 * ROOT)};
              if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.)))) break;
              float z=textureLod(H,q,log2(max(1.,d*.05/${f(CELL)}))).r-d*t-h;
              if(z>best) {
                best=z;
                bd=d;
              }
              if(d*t+h>${f(WORLD.top)}) break;
              d=d*1.05+${f(CELL / 4)};
            }
            float w=clamp(2.+bd*.011,2.5,70.);
            o=vec4(best,w,best,w);
          }
        `,
      }),
    );
  }
  #slice(rows) {
    const g = this.r.getContext(),
      a = this.r.autoClear;
    this.r.autoClear = false;
    this.rt.scissorTest = true;
    this.rt.scissor.set(0, this.row, this.S, rows);
    this.r.setRenderTarget(this.rt);
    g.colorMask(!this.side, !this.side, !!this.side, !!this.side);
    this.q.render(this.r);
    g.colorMask(true, true, true, true);
    this.r.setRenderTarget(null);
    this.r.autoClear = a;
    this.row += rows;
  }
  /** instant: recompute now (time jumps); otherwise sweep over ~16 frames and cross-fade */
  update(sun, instant) {
    if (sun.y < -0.02) return;
    if (instant || !this.init) {
      for (const s of [0, 1]) {
        this.side = s;
        this.row = 0;
        this.sun.copy(sun);
        this.#slice(this.S);
      }
      U.uTSMix.value = 1;
      this.side = 0;
      this.row = 0;
      this.init = true;
      this.next = sun.clone();
      return;
    }
    if (this.row === 0) {
      if (this.sun.angleTo(sun) < 0.0015) return;
      this.sun.copy(sun);
    }
    if (this.row < this.S) this.#slice(this.S / 16);
    else {
      const k = U.uTSMix,
        goal = this.side,
        s = 1 / 14;
      k.value += goal ? s : -s;
      if (goal ? k.value >= 1 : k.value <= 0) {
        k.value = goal;
        this.side ^= 1;
        this.row = 0;
      }
    }
  }
}

/** Three stabilised cascades in one 4096 atlas for everything close to the viewer. */
export class NearShadows {
  constructor(r) {
    this.r = r;
    const rt = (this.rt = new THREE.WebGLRenderTarget(4096, 4096, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: true }));
    rt.depthTexture = new THREE.DepthTexture(4096, 4096, THREE.FloatType);
    rt.depthTexture.compareFunction = THREE.LessEqualCompare;
    rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
    U.uCS.value = rt.depthTexture;
    this.cams = [0, 1, 2].map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 6000));
    this.casters = [];
    this.base = [28, 130, 620];
    this.c = new THREE.Vector3();
  }
  update(cam, sun, agl, ground, terrain) {
    const on = sun.y > 0.03;
    U.uCSOn.value = on ? 1 : 0;
    if (!on) return;
    const k = Math.min(9, Math.max(1, agl / 45)),
      f = new THREE.Vector3();
    cam.getWorldDirection(f);
    const r = this.r,
      ac = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.rt);
    this.rt.scissorTest = false;
    r.clear(true, true, false);
    for (let i = 0; i < 3; i++) {
      const R = this.base[i] * k,
        L = this.cams[i],
        c = this.c.copy(cam.position).addScaledVector(f, Math.min(R * 0.62, i ? 1e9 : 1e9));
      c.y = Math.max(ground(c.x, c.z), cam.position.y - agl - R * 0.3);
      L.left = -R;
      L.right = R;
      L.top = R;
      L.bottom = -R;
      L.up.set(0, 0, -1);
      L.position.copy(c).addScaledVector(sun, 3000);
      L.lookAt(c);
      L.updateMatrixWorld();
      const t = (2 * R) / 2048,
        q = c.applyMatrix4(L.matrixWorldInverse.copy(L.matrixWorld).invert()),
        ox =
          q.x -
          Math.round((q.x + L.position.dot(new THREE.Vector3().setFromMatrixColumn(L.matrixWorld, 0))) / t) * t +
          L.position.dot(new THREE.Vector3().setFromMatrixColumn(L.matrixWorld, 0)),
        oy =
          q.y -
          Math.round((q.y + L.position.dot(new THREE.Vector3().setFromMatrixColumn(L.matrixWorld, 1))) / t) * t +
          L.position.dot(new THREE.Vector3().setFromMatrixColumn(L.matrixWorld, 1));
      L.left -= ox;
      L.right -= ox;
      L.top -= oy;
      L.bottom -= oy;
      L.updateProjectionMatrix();
      U.uCSM.value[i].multiplyMatrices(L.projectionMatrix, L.matrixWorldInverse);
      U.uCSTex.value.setComponent(i, t);
      const x = i === 1 ? 2048 : 0,
        y = i === 2 ? 2048 : 0;
      this.rt.viewport.set(x, y, 2048, 2048);
      this.rt.scissor.set(x, y, 2048, 2048);
      r.setRenderTarget(this.rt);
      terrain.castInto(L, r, i);
      for (const s of this.casters) s(L, r, i, R);
    }
    r.setRenderTarget(null);
    r.autoClear = ac;
  }
}
