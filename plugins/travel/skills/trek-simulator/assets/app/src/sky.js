import * as THREE from 'three';
import {
  AerialPerspectiveEffect,
  StarsGeometry,
  getECIToECEFRotationMatrix,
  PrecomputedTexturesLoader,
  SkyLightProbe,
  SkyMaterial,
  getSunDirectionECEF,
  getMoonDirectionECEF,
  getSunLightColor,
} from '@takram/three-atmosphere';
import { CloudsEffect } from '@takram/three-clouds';
import { Geodetic, Ellipsoid, STBNLoader, DataTextureLoader, parseUint8Array, radians } from '@takram/three-geospatial';
import { U } from './shared.js';
import { WORLD } from './config.js';

/** Physically based sky, sun, volumetric clouds, placed at the real spot on Earth and real date. */
export class Sky {
  /** ground: typical altitude of the route; clouds: altitude of their base */
  constructor(renderer, camera, ground, clouds) {
    const E = Ellipsoid.WGS84,
      o = new Geodetic(radians(WORLD.lon), radians(WORLD.lat), 0).toECEF(),
      e = new THREE.Vector3(),
      n = new THREE.Vector3(),
      u = new THREE.Vector3();
    E.getEastNorthUpVectors(o, e, n, u);
    this.toECEF = new THREE.Matrix4().makeBasis(e, u, n.clone().negate()).setPosition(o);
    this.rot = new THREE.Matrix3().setFromMatrix4(this.toECEF).transpose();
    this.r = renderer;
    this.sunE = new THREE.Vector3();
    this.moonE = new THREE.Vector3();
    this.sun = new THREE.Vector3(0, 1, 0);
    this.exposure = 8;
    this.moon = new THREE.Vector3();
    this.date = new Date();
    this.probePos = new THREE.Vector3(0, ground, 0);
    this.aerial = new AerialPerspectiveEffect(camera, { sunLight: false, skyLight: false, sky: false, correctGeometricError: false });
    this.aerial.worldToECEFMatrix.copy(this.toECEF);
    this.clouds = new CloudsEffect(camera);
    this.clouds.worldToECEFMatrix.copy(this.toECEF);
    U.uECEF.value.copy(this.toECEF);
    const [lo, hi, ci] = this.clouds.cloudLayers;
    lo.altitude = clouds;
    lo.height = 520;
    hi.altitude = clouds + 50;
    hi.height = 1050;
    ci.altitude = Math.max(8200, clouds + 3000);
    ci.densityScale = 0.0011;
    this.clouds.localWeatherVelocity.set(1.6e-5, 0);
    this.clouds.shapeVelocity.set(0.0012, 0, 0);
    this.radius = o.length();
    this.clouds.temporalUpscale = false;
    this.clouds.clouds.minStepSize = 20;
    this.clouds.events.addEventListener('change', ev => {
      const m = { atmosphereOverlay: 'overlay', atmosphereShadow: 'shadow', atmosphereShadowLength: 'shadowLength' }[ev.property];
      if (m) this.aerial[m] = this.clouds[ev.property];
    });
    this.probe = new SkyLightProbe();
    this.probe.worldToECEFMatrix.copy(this.toECEF);
    this.skyMat = new SkyMaterial({ sun: false, moon: false, ground: true, groundAlbedo: new THREE.Color(0.12, 0.14, 0.1) });
    this.skyMat.worldToECEFMatrix?.copy(this.toECEF);
    const sane = m => {
      m.fragmentShader = m.fragmentShader.replace(
        'outputColor.a = 1.0;',
        'outputColor = vec4((floatBitsToUint(outputColor.r + outputColor.g + outputColor.b) & 0x7f800000u) == 0x7f800000u ? vec3(.02, .03, .05) : min(outputColor.rgb, 6e4), 1.);',
      );
      return m;
    }; // single rays come out NaN (tested on the bits: the D3D compiler drops isnan and comparisons); one such texel would spread through every mip of the cube
    sane(this.skyMat);
    this.cubeScene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMat);
    q.frustumCulled = false;
    this.cubeScene.add(q);
    this.back = new THREE.Mesh(
      q.geometry,
      sane(new SkyMaterial({ sun: true, moon: true, moonAngularRadius: 0.0065, depthTest: false, depthWrite: false })),
    );
    this.back.material.worldToECEFMatrix.copy(this.toECEF);
    this.back.frustumCulled = false;
    this.back.renderOrder = -9; // sky behind silhouettes, so antialiased ridges never blend with black
    const glow = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { uGlow: U.uGlow, uMoon: { value: this.moon }, uS: { value: this.sun }, uTw: (this.uTw = { value: new THREE.Vector2() }) },
      vertexShader:
        'varying vec3 d; void main(){ vec4 p=inverse(projectionMatrix)*vec4(position.xy,1.,1.); d=transpose(mat3(viewMatrix))*(p.xyz/p.w); gl_Position=vec4(position.xy,1.,1.); }',
      // The atmosphere tables turn magenta once the sun is down, so dusk is painted: warm band over the sunken sun, pink opposite, deep blue above. Then airglow and moonlit air.
      fragmentShader: `
        uniform vec3 uGlow,uMoon,uS;
        uniform vec2 uTw;
        varying vec3 d;
        void main() {
          vec3 v=normalize(d);
          float e=max(v.y,0.), h=exp(-e*2.6), a=clamp(dot(normalize(v.xz+1e-5),normalize(uS.xz+1e-5))*.5+.5,0.,1.), w=pow(a,2.4), low=clamp(-uS.y/.12,0.,1.);
          vec3 c=mix(vec3(.30,.42,.70),vec3(.16,.27,.62),smoothstep(.0,.75,e));
          c=mix(c,vec3(.72,.74,.70),w*exp(-e*5.5)*.8);
          c+=vec3(1.9,.86,.26)*w*exp(-e*(12.+16.*low))*(1.-.35*low);
          c+=vec3(.50,.17,.20)*(1.-w)*exp(-(e-.16)*(e-.16)*100.)*(1.-smoothstep(.1,.6,low));
          c*=mix(1.,.55,(1.-w)*exp(-e*9.));
          gl_FragColor=vec4(c*uTw.y+uGlow*(.5+.9*h+1.6*pow(max(dot(v,uMoon),0.),24.)*step(0.,uMoon.y)),1.-uTw.x);
        }
      `,
    });
    const g1 = new THREE.Mesh(q.geometry, glow),
      g2 = new THREE.Mesh(q.geometry, glow);
    g1.frustumCulled = g2.frustumCulled = false;
    g1.renderOrder = -8;
    this.back.add(g1);
    this.cubeScene.add(g2);
    g2.renderOrder = 1;
    this.glow = g1;
    this.starMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uR: { value: new THREE.Matrix3() }, uK: { value: 0 }, uPx: { value: 1 }, uTime: U.uTime },
      vertexShader: `
        attribute float magnitude;
        attribute vec3 color;
        uniform mat3 uR;
        uniform float uPx,uTime,uK;
        varying vec3 vC;
        void main() {
          vec3 p=uR*position;
          float m=mix(-2.,8.,magnitude), b=pow(10.,-.4*(m-2.4)), e=smoothstep(-.01,.22,p.y);
          float tw=1.+.28*(1.-e)*sin(uTime*7.+position.x*900.+position.y*500.);
          float s=clamp(1.3+1.1*pow(b,.35),1.4,4.2)*uPx;
          vC=color*min(b,14.)*uK*e*tw*2.2/(s*s)*uPx*uPx;
          gl_PointSize=s*1.6;
          vec4 c=projectionMatrix*vec4(mat3(viewMatrix)*p*100.,1.);
          gl_Position=p.y<-.02?vec4(0.,0.,-2.,1.):c;
        }
      `,
      fragmentShader: 'varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; gl_FragColor=vec4(vC*exp(-dot(q,q)*3.2),1.); }',
    });
    this.cubeRT = new THREE.WebGLCubeRenderTarget(64, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cube = new THREE.CubeCamera(1, 1e5, this.cubeRT);
    this.cube.position.set(0, ground + 200, 0);
    U.uSkyCube.value = U.uSkyHz.value = this.cubeRT.texture;
    this.cubeSun = new THREE.Vector3(9, 9, 9);
  }
  async load() {
    const base = 'data/sky/',
      tx = new PrecomputedTexturesLoader({ format: 'binary' }).setType(this.r),
      man = new Promise((ok, no) => {
        const t = tx.load(base, ok, undefined, no);
        this.tex = t;
      });
    fetch(base + 'stars.bin')
      .then(r => r.arrayBuffer())
      .then(b => {
        this.stars = new THREE.Points(new StarsGeometry(b), this.starMat);
        this.stars.frustumCulled = false;
        this.stars.renderOrder = -7;
        this.back.add(this.stars);
      });
    await man;
    Object.assign(this.aerial, this.tex);
    Object.assign(this.clouds, this.tex);
    Object.assign(this.skyMat, this.tex);
    Object.assign(this.back.material, this.tex);
    this.probe.irradianceTexture = this.tex.irradianceTexture;
    const T = THREE,
      png = f =>
        new T.TextureLoader().loadAsync(base + f).then(t => {
          t.minFilter = T.LinearMipmapLinearFilter;
          t.wrapS = t.wrapT = T.RepeatWrapping;
          t.colorSpace = T.NoColorSpace;
          t.needsUpdate = true;
          return t;
        });
    const vol = (f, s) =>
      new Promise((ok, no) =>
        new DataTextureLoader(T.Data3DTexture, parseUint8Array, {
          width: s,
          height: s,
          depth: s,
          format: T.RedFormat,
          minFilter: T.LinearFilter,
          magFilter: T.LinearFilter,
          wrapS: T.RepeatWrapping,
          wrapT: T.RepeatWrapping,
          wrapR: T.RepeatWrapping,
          colorSpace: T.NoColorSpace,
        }).load(base + f, ok, undefined, no),
      );
    const [weather, turb, shape, detail, stbn] = await Promise.all([
      png('local_weather.png'),
      png('turbulence.png'),
      vol('shape.bin', 128),
      vol('shape_detail.bin', 32),
      new STBNLoader().loadAsync(base + 'stbn.bin'),
    ]);
    Object.assign(this.clouds, {
      localWeatherTexture: weather,
      turbulenceTexture: turb,
      shapeTexture: shape,
      shapeDetailTexture: detail,
      stbnTexture: stbn,
    });
    this.aerial.stbnTexture = stbn;
  }
  /** hand the volumetric clouds' shadow map to the ground shaders */
  shareShadow() {
    const s = this.clouds.atmosphereShadow;
    U.uCloudOn.value = s?.map && this.clouds.coverage > 0.01 && this.sun.y > 0.02 ? 1 : 0;
    if (!U.uCloudOn.value) return;
    U.uCloud.value = s.map;
    for (let i = 0; i < 3; i++) U.uCloudM.value[i].copy(s.matrices[Math.min(i, s.cascadeCount - 1)]);
    U.uCloudTop.value = this.radius + s.topHeight;
    U.uSunECEF.value.copy(this.aerial.sunDirection);
  }
  sunAt(d) {
    return getSunDirectionECEF(d).applyMatrix3(this.rot).normalize();
  }
  setDate(d) {
    this.date = d;
    const s = getSunDirectionECEF(d),
      m = getMoonDirectionECEF(d);
    for (const t of [this.aerial, this.clouds, this.skyMat, this.back.material, this.probe]) t.sunDirection.copy(s);
    this.aerial.moonDirection.copy(m);
    this.back.material.moonDirection.copy(m);
    this.sun.copy(s).applyMatrix3(this.rot).normalize();
    this.moon.copy(m).applyMatrix3(this.rot).normalize();
    const p = this.probePos.clone().applyMatrix4(this.toECEF),
      c = getSunLightColor(this.tex.transmittanceTexture, p, s),
      soft = THREE.MathUtils.smoothstep(this.sun.y, -0.012, 0.012);
    U.uSunE.value.set(c.r, c.g, c.b).multiplyScalar(soft / Math.PI);
    this.probe.position.copy(this.probePos);
    this.probe.updateMatrixWorld();
    this.probe.update();
    const k = this.probe.sh.coefficients[0];
    U.uSkyE.value.copy(k).multiplyScalar(Math.sqrt(Math.PI) / Math.PI); // full upward irradiance / pi
    const y = this.sun.y,
      S = THREE.MathUtils.smoothstep,
      dark = S(-y, 0.07, 0.17),
      mo = dark * S(this.moon.y, 0.0, 0.16),
      wasMoon = this.byMoon;
    this.byMoon = y < -0.05 && this.moon.y > 0.02;
    this.swap = wasMoon !== this.byMoon;
    U.uSunDir.value.copy(this.byMoon ? this.moon : this.sun);
    if (this.byMoon) U.uSunE.value.set(0.6, 0.78, 1).multiplyScalar(0.0042 * mo);
    const k2 = S(-y, -0.012, 0.03),
      A = 0.0085 * Math.exp(Math.min(0, y) / 0.048);
    this.uTw.value.set(k2, A * k2);
    U.uGlow.value.set(0.27, 0.38, 0.66).multiplyScalar(dark * (0.0002 + 0.00026 * mo));
    U.uSkyE.value
      .lerp(new THREE.Vector3(0.46, 0.55, 0.86).multiplyScalar(A * 1.15), k2)
      .add(new THREE.Vector3(0.36, 0.5, 0.84).multiplyScalar(dark * (0.0013 + 0.0009 * mo)));
    this.clear = 1 - 0.97 * S(-y, 0.01, 0.1);
    U.uNight.value = S(-y, -0.03, 0.06);
    this.starMat.uniforms.uK.value = S(-y, 0.08, 0.24) * 0.1 * (1 - 0.45 * mo);
    this.starMat.uniforms.uPx.value = this.r.getDrawingBufferSize(new THREE.Vector2()).y / 1080;
    this.glow.visible = k2 > 0;
    if (this.stars) this.stars.visible = this.starMat.uniforms.uK.value > 0;
    if (dark > 0) this.starMat.uniforms.uR.value.setFromMatrix4(getECIToECEFRotationMatrix(d)).premultiply(this.rot);
    const lum = v => v.x * 0.27 + v.y * 0.63 + v.z * 0.1;
    this.exposure = 10 * Math.min(9, (0.4 / Math.max(1e-6, lum(U.uSunE.value) * Math.max(U.uSunDir.value.y, 0) + lum(U.uSkyE.value))) ** 0.36);
    U.uBounce.value
      .set(0.115, 0.12, 0.085)
      .multiply(U.uSunE.value)
      .multiplyScalar(Math.max(U.uSunDir.value.y, 0) * 1.6);
    if (this.cubeSun.angleTo(this.sun) > 0.004) {
      this.cubeSun.copy(this.sun);
      this.cube.update(this.r, this.cubeScene);
    }
  }
}
