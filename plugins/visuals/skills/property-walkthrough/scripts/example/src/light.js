// Light for the whole property, traced on the graphics card and kept in one texture: light map texels of the shell first, then one texel per furniture vertex.
//
// How it works. Every texel is a sample point. A pass shoots one ray per texel and reads the light at the hit from the PREVIOUS generation's result,
// so each generation adds a bounce for the price of a single ray. Between generations a filter removes noise. Early generations are far too grainy to
// show: they only feed the next one. After about 40 passes the picture is clean, after a few hundred it is final.
import * as THREE from 'three';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, CENTER } from 'three-mesh-bvh';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { WALLS, OPENINGS, ROOMS } from './plan.js';
import { ATLAS_W as W, buried } from './shell.js';

const LAMPS = 32;
/** [passes, keep the sum for the next generation]. The first ones build up bounces, the last ones average */
const PLAN = [[1], [2], [3], [4], [6], [12], [12, 1], [32, 1], [64, 1], [128, 1]];
const FIRST_SHOWN = 7; // one earlier, white walls still show faint clouds

/** windows as seen by the tracer: corner + width, direction along the wall + height, room. Aiming half of the rays at them removes most of the noise */
const WINDOWS = OPENINGS.filter((q) => q.glass).map((q) => {
  const [x0, x1, z0, z1] = WALLS[q.wall],
    alongX = x1 - x0 > z1 - z0,
    c = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
  const room = ROOMS.findIndex(
    (r) => Object.values(r.sides).flat().includes(q.wall) && (alongX ? q.a >= r.x[0] && q.b <= r.x[1] : q.a >= r.z[0] && q.b <= r.z[1]),
  );
  return { a: alongX ? [q.a, q.y0, c, q.b - q.a] : [c, q.y0, q.a, q.b - q.a], b: [alongX ? 1 : 0, alongX ? 0 : 1, q.y1 - q.y0, room] };
});
if (!WINDOWS.length) WINDOWS.push({ a: [0, -99, 0, 0], b: [1, 0, 0, -9] }); // a shader cannot have an empty array
const N = WINDOWS.length;

const FULL = 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }';
const TRACE = /* glsl */ `
precision highp float; precision highp int; precision highp isampler2D; precision highp usampler2D;
#define INFINITY 1e20
#define PI 3.14159265359
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.bvh_ray_functions}
layout(location=0) out vec4 oLight; // sum of irradiance, number of valid samples
layout(location=1) out vec4 oNoise; // sum of squared luminance
uniform BVH bvh; uniform sampler2D tPos, tNrm, tCache, tAlbedo, tWhere; uniform vec2 uSize; uniform float uAtlasH, uSky, uLampK; uniform int uPass, uLamps;
uniform vec4 uRoom[${ROOMS.length}], uWinA[${N}], uWinB[${N}], uLampP[${LAMPS}]; uniform vec3 uLampC[${LAMPS}], uSunDir, uSun;

uint state; float rnd(){ state = state*747796405u + 2891336453u; uint w = ((state >> ((state >> 28u) + 4u)) ^ state)*277803737u; return float(((w >> 22u) ^ w) >> 8u)/16777216.; }
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
vec3 cosine(vec3 n, vec2 u){ float s = n.z >= 0. ? 1. : -1., a = -1./(s + n.z), b = n.x*n.y*a, r = sqrt(u.x), p = 2.*PI*u.y; return normalize(mat3(vec3(1. + s*n.x*n.x*a, s*b, -s*n.x), vec3(b, s + n.y*n.y*a, -n.y), n)*vec3(r*cos(p), r*sin(p), sqrt(max(0., 1. - u.x)))); }
int roomOf(vec3 p){ for (int i = 0; i < ${ROOMS.length}; i++) if (p.x > uRoom[i].x && p.x < uRoom[i].y && p.z > uRoom[i].z && p.z < uRoom[i].w) return i; return -1; }
/** the view outside. Put a small HDR version of the panorama here, so that the light in the room matches what is seen through the window */
vec3 sky(vec3 d){ return uSky*mix(vec3(.30, .27, .22), mix(vec3(1., .98, .95), vec3(.50, .66, .95), clamp(d.y*1.4, 0., 1.)), smoothstep(-.03, .03, d.y)); }

struct Hit { uvec4 face; vec3 bary, n; float dist, side; };
bool trace(vec3 o, vec3 d, out Hit h){ return bvhIntersectFirstHit(bvh, o, d, h.face, h.n, h.bary, h.side, h.dist); }
bool free(vec3 o, vec3 d, float max_){ Hit h; return !trace(o, d, h) || h.dist > max_; }
vec3 albedo(Hit h){ return texelFetch1D(tAlbedo, h.face.x).rgb; } // one colour per object is enough for bounced light
/** light that arrives at the hit, from the previous generation. tWhere: light map position of a corner, or -1 - index of a furniture vertex */
vec3 lightAt(Hit h){
  vec2 a = texelFetch1D(tWhere, h.face.x).xy, b = texelFetch1D(tWhere, h.face.y).xy, c = texelFetch1D(tWhere, h.face.z).xy;
  if (a.x >= 0.) return textureLod(tCache, (a*h.bary.x + b*h.bary.y + c*h.bary.z)/uSize, 0.).rgb;
  vec3 id = -1. - vec3(a.x, b.x, c.x), sum = vec3(0.); for (int k = 0; k < 3; k++) { int i = int(id[k] + .5); sum += h.bary[k]*texelFetch(tCache, ivec2(i % ${W}, int(uAtlasH) + i/${W}), 0).rgb; } return sum;
}
vec3 windowNormal(int k){ return vec3(uWinB[k].y, 0., -uWinB[k].x); }
vec3 windowPoint(int k, vec2 u){ return uWinA[k].xyz + vec3(uWinB[k].x, 0., uWinB[k].y)*u.x*uWinA[k].w + vec3(0., u.y*uWinB[k].z, 0.); }
/** chance per solid angle that aiming at window k gives direction d */
float windowPdf(int k, vec3 p, vec3 d){ vec3 m = windowNormal(k); float dm = dot(d, m); if (abs(dm) < 1e-5) return 0.; float t = dot(uWinA[k].xyz - p, m)/dm; if (t <= 0.) return 0.; vec3 r = p + d*t - uWinA[k].xyz; float s = dot(r.xz, uWinB[k].xy); return s > 0. && s < uWinA[k].w && r.y > 0. && r.y < uWinB[k].z ? t*t/(uWinA[k].w*uWinB[k].z*abs(dm)) : 0.; }

/** one lamp per pass, picked by how much it would give without obstacles. Picking evenly would need far more passes with twenty spots in the ceiling */
vec3 lampLight(vec3 p, vec3 n, float u){
  float w[${LAMPS}], sum = 0.; vec3 jitter = vec3(rnd(), rnd(), rnd())*2. - 1.;
  for (int i = 0; i < uLamps; i++) { vec3 v = uLampP[i].xyz + jitter*uLampP[i].w - p; float d2 = max(dot(v, v), .0025); w[i] = lum(uLampC[i])*max(0., dot(n, v))/(d2*sqrt(d2)); sum += w[i]; }
  if (sum <= 0.) return vec3(0.); u *= sum; int j = uLamps - 1; for (int i = 0; i < uLamps; i++) { u -= w[i]; if (u <= 0. && w[i] > 0.) { j = i; break; } } if (w[j] <= 0.) return vec3(0.);
  vec3 v = uLampP[j].xyz + jitter*uLampP[j].w - p; float d = length(v); return free(p, v/d, d - .02) ? uLampC[j]/lum(uLampC[j])*sum*uLampK : vec3(0.);
}

void main(){
  ivec2 px = ivec2(gl_FragCoord.xy); vec4 P = texelFetch(tPos, px, 0); oLight = oNoise = vec4(0.); if (P.w < .5) discard;
  vec3 n = normalize(texelFetch(tNrm, px, 0).xyz), p = P.xyz + n*.002; int room = roomOf(p), windows = 0; for (int k = 0; k < ${N}; k++) if (int(uWinB[k].w) == room) windows++;
  // each texel has its own random offset into the same evenly spread sequence: less noise than plain random numbers
  uint seed = uint(px.x)*1973u + uint(px.y)*9277u*2048u; state = seed ^ 2654435769u; rnd(); vec2 u0 = vec2(rnd(), rnd()); float g0 = rnd(), l0 = rnd(), s0 = rnd(); state = seed + uint(uPass)*26699u; rnd();
  float i = float(uPass); vec2 u = fract(u0 + vec2(.7548776662, .5698402910)*i); float g = fract(g0 + .6180339887*i), aim = windows > 0 ? .5 : 0.;
  vec3 E = vec3(0.), d;

  // 1. gather: half of the rays go to the windows, the rest anywhere
  if (g < aim) { int want = int(g/aim*float(windows)), k = 0; for (int q = 0; q < ${N}; q++) if (int(uWinB[q].w) == room && want-- == 0) k = q; d = normalize(windowPoint(k, u) - p); } else d = cosine(n, u);
  float c = dot(n, d), pdf = (1. - aim)*max(c, 0.)/PI; for (int k = 0; k < ${N}; k++) if (int(uWinB[k].w) == room) pdf += aim/float(windows)*windowPdf(k, p, d);
  if (c > 0. && pdf > 1e-6) {
    Hit h;
    if (!trace(p, d, h)) E += sky(d)*c/pdf;
    else if (h.side < 0.) return; // sees the back of a surface: this point lies inside something. It stays empty and the filter fills it from its neighbours
    else { vec3 q = p + d*h.dist, L = lightAt(h); if (roomOf(q + h.n*.01) < 0) { float s = dot(h.n, uSunDir); if (s > 0. && free(q + h.n*.002, uSunDir, 1e5)) L += uSun*s; } E += albedo(h)/PI*L*c/pdf; }
  }
  // 2. sunlight on the floor lights the whole room, but a random ray hardly ever finds that patch. So follow the sun in through a window and connect
  if (windows > 0 && lum(uSun) > 0.) {
    int want = int(fract(s0 + .7071067812*i)*float(windows)), k = 0; for (int q = 0; q < ${N}; q++) if (int(uWinB[q].w) == room && want-- == 0) k = q;
    vec3 o = windowPoint(k, fract(u0.yx + vec2(.8566748839, .7338918566)*i)); float through = abs(dot(windowNormal(k), uSunDir)); Hit h;
    if (free(o, uSunDir, 1e5) && trace(o, -uSunDir, h) && h.side > 0.) {
      vec3 q = o - uSunDir*h.dist, v = q - p; float d2 = max(dot(v, v), .02), l = length(v); v /= max(l, 1e-4); float a = dot(n, v), b = -dot(h.n, v); // the floor under d2 keeps single points next to the patch from exploding
      if (a > 0. && b > 0. && free(p, v, l - .004)) E += albedo(h)/PI*uSun*a*b/d2*through*uWinA[k].w*uWinB[k].z*float(windows);
    }
  }
  // 3. lamps
  if (uLamps > 0 && uLampK > 0.) E += lampLight(p, n, fract(l0 + .6180339887*i));
  oLight = vec4(E, 1.); float l = lum(E); oNoise = vec4(l*l, 0., 0., 0.);
}`;

/** noise filter. Neighbours count when they differ by no more than their own noise explains, so real shadows stay. Runs five times with growing steps */
const FILTER = /* glsl */ `
precision highp float; layout(location=0) out vec4 o; uniform sampler2D tSum, tNoise, tNrm, tNear0, tNear1; uniform float uAtlasH, uStep; uniform bool uFirst;
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
vec4 read(ivec2 p){ vec4 a = texelFetch(tSum, p, 0); if (!uFirst) return a; if (a.a < .5) return vec4(0., 0., 0., -1.); float n = a.a; a.rgb /= n; float l = lum(a.rgb); return vec4(a.rgb, max(texelFetch(tNoise, p, 0).r/n - l*l, .02*l*l)/n + 1e-8); } // light, variance (-1: no light here yet)
float near(ivec2 p, int i, out ivec2 q){ q = p;
  if (float(p.y) < uAtlasH) { ivec2 d = ivec2(i % 5, i/5) - 2; q = p + d*int(uStep); if (q.x < 0 || q.y < 0 || q.x >= ${W} || float(q.y) >= uAtlasH || texelFetch(tNrm, q, 0).w != texelFetch(tNrm, p, 0).w) return 0.; vec3 k = vec3(.375, .25, .0625); return k[abs(d.x)]*k[abs(d.y)]; }
  if (i == 0) return .3; if (i > 8) return 0.; ivec2 a = ivec2(p.x, p.y - int(uAtlasH)); float j = i < 5 ? texelFetch(tNear0, a, 0)[i - 1] : texelFetch(tNear1, a, 0)[i - 5]; if (j < 0.) return 0.; int k = int(j + .5); q = ivec2(k % ${W}, int(uAtlasH) + k/${W}); return .1; }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy), q; o = vec4(0., 0., 0., -1.); if (texelFetch(tNrm, p, 0).w < .5) return;
  vec4 a = read(p); float m1 = 0., m2 = 0., v = 0., s = 0.; for (int i = 0; i < 25; i++) { float k = near(p, i, q); if (k <= 0.) continue; vec4 c = read(q); if (c.a < 0.) continue; v += k*c.a; s += k; float l = lum(c.rgb); if (l > m1) { m2 = m1; m1 = l; } else m2 = max(m2, l); }
  if (s <= 0.) return; float sigma = sqrt(v/s), top = uFirst && m2 > 0. ? 1.2*m2 : 1e9; vec3 E = vec3(0.); float sum = 0., V = 0.;
  for (int i = 0; i < 25; i++) { float k = near(p, i, q); if (k <= 0.) continue; vec4 c = read(q); if (c.a < 0.) continue; c.rgb *= min(1., top/max(lum(c.rgb), 1e-6)); // a single stray sample may not outshine all its neighbours: once the blur has spread it, it is a blotch
    float w = k*(a.a < 0. ? 1. : exp(-abs(lum(c.rgb) - lum(a.rgb))/(3.2*sigma + .012*lum(a.rgb) + 1e-5))); E += c.rgb*w; sum += w; V += w*w*c.a; }
  o = vec4(E/max(sum, 1e-7), V/max(sum*sum, 1e-9));
}`;

/** finished light as a picture (see encode), back to numbers */
const DECODE = `precision highp float; layout(location=0) out vec4 o; uniform sampler2D t; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int h = textureSize(t, 0).y/2; o = vec4(0., 0., 0., -1.); if (p.y >= h) return;
  ivec3 a = ivec3(texelFetch(t, p, 0).rgb*255. + .5); int c = a.g + 256*int(texelFetch(t, p + ivec2(0, h), 0).g*255. + .5); if (c == 0) return; vec3 q = vec3(a.r, 0, a.b)/255.; q.g = max(0., 1. - q.r - q.b); o = vec4(q/max(dot(q, vec3(.2126, .7152, .0722)), 1e-4)*exp2(float(c)/64. - 20.), 1.); }`;

export class Light {
  /** vertices: how many the furniture has in all. Pieces that are swapped in later need room too */
  constructor(renderer, shell, vertices) {
    const VROWS = Math.ceil(vertices / W) || 1;
    this.r = renderer;
    this.atlasH = shell.atlasH;
    this.H = shell.atlasH + VROWS;
    this.next = 0;
    for (const e of ['EXT_color_buffer_float', 'EXT_float_blend', 'OES_texture_float_linear']) renderer.extensions.get(e);
    const n = W * this.H * 4,
      data = (a, h) => {
        const t = new THREE.DataTexture(a, W, h, THREE.RGBAFormat, THREE.FloatType);
        t.needsUpdate = true;
        return t;
      };
    this.pos = new Float32Array(n);
    this.pos.set(shell.pos);
    this.nrm = new Float32Array(n);
    this.nrm.set(shell.nrm);
    this.near = [0, 1].map(() => new Float32Array(W * VROWS * 4).fill(-1));
    this.tPos = data(this.pos, this.H);
    this.tNrm = data(this.nrm, this.H);
    this.tNear = this.near.map((a) => data(a, VROWS));
    const target = (type, count = 1) =>
      new THREE.WebGLRenderTarget(W, this.H, {
        count,
        type,
        minFilter: type === THREE.FloatType ? THREE.NearestFilter : THREE.LinearFilter,
        magFilter: type === THREE.FloatType ? THREE.NearestFilter : THREE.LinearFilter,
        depthBuffer: false,
      });
    this.sum = target(THREE.FloatType, 2);
    this.work = [target(THREE.HalfFloatType), target(THREE.HalfFloatType)];
    this.shown = [target(THREE.HalfFloatType), target(THREE.HalfFloatType)];
    this.cache = target(THREE.HalfFloatType);
    /** for the materials: old light, new light, how far the change has come */
    this.uniforms = {
      tLightA: { value: this.shown[0].texture },
      tLightB: { value: this.shown[1].texture },
      uFade: { value: 1 },
      uLightSize: { value: new THREE.Vector2(W, this.H) },
      uAtlasH: { value: this.atlasH },
    };
    const v4 = (n) => Array.from({ length: n }, () => new THREE.Vector4()),
      v3 = (n) => Array.from({ length: n }, () => new THREE.Vector3());
    const mat = (fragmentShader, u, add) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: FULL,
        fragmentShader,
        uniforms: Object.fromEntries(Object.entries(u).map(([k, value]) => [k, { value }])),
        depthTest: false,
        depthWrite: false,
        ...(add
          ? {
              transparent: true,
              blending: THREE.CustomBlending,
              blendSrc: THREE.OneFactor,
              blendDst: THREE.OneFactor,
              blendSrcAlpha: THREE.OneFactor,
              blendDstAlpha: THREE.OneFactor,
            }
          : { blending: THREE.NoBlending }),
      });
    this.bvh = new MeshBVHUniformStruct();
    this.albedo = new FloatVertexAttributeTexture();
    this.where = new FloatVertexAttributeTexture();
    this.where.overrideItemSize = 2;
    this.tracer = mat(
      TRACE,
      {
        bvh: this.bvh,
        tPos: this.tPos,
        tNrm: this.tNrm,
        tCache: this.cache.texture,
        tAlbedo: this.albedo,
        tWhere: this.where,
        uSize: new THREE.Vector2(W, this.H),
        uAtlasH: this.atlasH,
        uSky: 11,
        uLampK: 1,
        uPass: 0,
        uLamps: 0,
        uRoom: ROOMS.map((r) => new THREE.Vector4(...r.x, ...r.z)),
        uWinA: WINDOWS.map((q) => new THREE.Vector4(...q.a)),
        uWinB: WINDOWS.map((q) => new THREE.Vector4(...q.b)),
        uLampP: v4(LAMPS),
        uLampC: v3(LAMPS),
        uSunDir: new THREE.Vector3(0, 1, 0),
        uSun: new THREE.Vector3(),
      },
      true,
    );
    this.filter = mat(FILTER, {
      tSum: null,
      tNoise: this.sum.textures[1],
      tNrm: this.tNrm,
      tNear0: this.tNear[0],
      tNear1: this.tNear[1],
      uAtlasH: this.atlasH,
      uStep: 1,
      uFirst: true,
    });
    this.decoder = mat(DECODE, { t: null });
    this.quad = new FullScreenQuad(this.tracer);
    this.gen = PLAN.length;
    this.first = true;
  }
  /** room in the texture for the vertices of one mesh. Returns the index of the first */
  place(geometry, matrix) {
    const P = geometry.attributes.position,
      N = geometry.attributes.normal,
      at = this.next,
      v = new THREE.Vector3(),
      nm = new THREE.Matrix3().getNormalMatrix(matrix);
    this.next += P.count;
    if (this.next > W * (this.H - this.atlasH)) throw new Error('more vertices than the light was made for');
    for (let i = 0; i < P.count; i++) {
      const k = (this.atlasH * W + at + i) * 4;
      v.fromBufferAttribute(P, i).applyMatrix4(matrix);
      this.pos.set([...v.toArray(), buried(v.toArray(), 0.004) ? 0 : 1], k); // inside a wall it would look out of its open top
      this.nrm.set([...v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(), 1], k);
    }
    neighbours(geometry).forEach((j, q) => {
      if (j >= 0) this.near[(q % 8) >> 2][(at + (q >> 3)) * 4 + (q & 3)] = at + j;
    });
    return at;
  }
  /** what rays can hit: [{ geometry, matrix, color, first }]. Leave out glass and lampshades: light passes through them */
  scene(list) {
    let nv = 0,
      ni = 0;
    for (const o of list) {
      nv += o.geometry.attributes.position.count;
      ni += o.geometry.index.count;
    }
    const p = new Float32Array(nv * 3),
      c = new Float32Array(nv * 4),
      w = new Float32Array(nv * 2),
      ix = new Uint32Array(ni),
      v = new THREE.Vector3();
    let a = 0,
      b = 0;
    for (const { geometry: g, matrix, color, first } of list) {
      const lm = g.attributes.lm,
        n = g.attributes.position.count;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(g.attributes.position, i)
          .applyMatrix4(matrix)
          .toArray(p, (a + i) * 3);
        c.set([color.r, color.g, color.b, 1], (a + i) * 4);
        w.set(lm ? [lm.getX(i), lm.getY(i)] : [-1 - first - i, 0], (a + i) * 2);
      }
      for (let i = 0; i < g.index.count; i++) ix[b + i] = g.index.array[i] + a;
      a += n;
      b += g.index.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    this.bvh.updateFrom(new MeshBVH(g, { strategy: CENTER, maxLeafTris: 6 }));
    this.albedo.updateFrom(new THREE.BufferAttribute(c, 4));
    this.where.updateFrom(new THREE.BufferAttribute(w, 2));
    for (const t of [this.tPos, this.tNrm, ...this.tNear]) t.needsUpdate = true;
  }
  set({ sunDir, sun, sky, lamps, lampK }) {
    const u = this.tracer.uniforms;
    if (sunDir) u.uSunDir.value.set(...sunDir).normalize();
    if (sun) u.uSun.value.set(...sun);
    if (sky !== undefined) u.uSky.value = sky;
    if (lampK !== undefined) u.uLampK.value = lampK;
    if (lamps) {
      u.uLamps.value = lamps.length;
      lamps.forEach((l, i) => {
        u.uLampP.value[i].set(...l.p, l.r);
        u.uLampC.value[i].set(...l.c);
      });
    }
  }
  clear(t) {
    const o = this.r.getRenderTarget();
    this.r.setRenderTarget(t);
    this.r.setClearColor(0, 0);
    this.r.clear(true, false, false);
    this.r.setRenderTarget(o);
  }
  /** calculate from nothing. The cache is wiped too, or a bright noon would go on bouncing around in the evening */
  start() {
    this.gen = 0;
    this.row = this.passes = this.base = this.seed = 0;
    this.clear(this.sum);
    this.clear(this.cache);
  }
  get done() {
    return this.gen >= PLAN.length;
  }
  get rows() {
    return this.atlasH + Math.ceil(this.next / W);
  }
  draw(material, target) {
    const r = this.r,
      t = r.getRenderTarget(),
      a = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(r);
    r.setRenderTarget(t);
    r.autoClear = a;
  }
  /** a slice of work: this many lines of one pass. Small slices keep the picture moving; the caller decides how many it can afford */
  tick(rows) {
    if (this.done) return;
    const n = Math.min(rows, this.rows - this.row),
      s = this.sum;
    this.tracer.uniforms.uPass.value = this.seed + this.passes;
    s.scissorTest = true;
    s.scissor.set(0, this.row, W, n);
    this.draw(this.tracer, s);
    s.scissorTest = false;
    this.row += n;
    if (this.row < this.rows) return;
    this.row = 0;
    this.passes++;
    const [want, keep] = PLAN[this.gen];
    if (this.passes - this.base < want) return;
    this.publish(this.gen >= FIRST_SHOWN);
    this.gen++;
    if (keep) this.base = this.passes;
    else {
      this.seed += this.passes;
      this.passes = this.base = 0;
      this.clear(this.sum);
    }
  }
  /** filter the sum, hand it to the next generation and, if clean enough, to the screen */
  publish(show) {
    const u = this.filter.uniforms;
    let src = this.sum.textures[0],
      i = 0;
    for (const [k, step] of [1, 2, 4, 8, 1].entries()) {
      u.tSum.value = src;
      u.uFirst.value = k === 0;
      u.uStep.value = step;
      this.draw(this.filter, this.work[i]);
      src = this.work[i].texture;
      i ^= 1;
    }
    u.tSum.value = src;
    u.uStep.value = 1;
    this.draw(this.filter, this.cache);
    if (show) this.show(() => this.draw(this.filter, this.shown[1]));
  }
  /** new light fades in over the old one: a jump would flash */
  show(draw) {
    this.shown.reverse();
    draw();
    const u = this.uniforms;
    u.tLightA.value = this.shown[0].texture;
    u.tLightB.value = this.shown[1].texture;
    u.uFade.value = this.first ? 1 : 0;
    this.first = false;
  }
  ease(dt) {
    const f = this.uniforms.uFade;
    if (f.value >= 1) return false;
    f.value = Math.min(1, f.value + dt * 3);
    return true;
  }
  async pixels() {
    const a = new Uint16Array(W * this.H * 4);
    await this.r.readRenderTargetPixelsAsync(this.shown[1], 0, 0, W, this.H, a);
    return Float32Array.from(a, THREE.DataUtils.fromHalfFloat);
  }

  /** finished light as a lossless picture to ship with the app. Two halves on top of each other: [red share, brightness low byte, blue share], [-, brightness high byte, -].
   *  Brightness is logarithmic in steps of 1/64 stop: 8 bits would show bands on a white wall */
  async encode() {
    const E = await this.pixels(),
      h = this.rows,
      o = new ImageData(W, h * 2),
      d = o.data.fill(255);
    for (let i = 0; i < W * h; i++) {
      const [r, g, b] = E.subarray(i * 4, i * 4 + 3),
        l = 0.2126 * r + 0.7152 * g + 0.0722 * b,
        s = Math.max(1e-9, r + g + b),
        c = E[i * 4 + 3] < 0 || !(l > 0) ? 0 : Math.max(1, Math.min(2047, Math.round((Math.log2(l) + 20) * 64)));
      d.set([Math.round((r / s) * 255), c & 255, Math.round((b / s) * 255)], i * 4);
      d.set([0, c >> 8, 0], (W * h + i) * 4);
    }
    const c = new OffscreenCanvas(W, h * 2);
    c.getContext('2d').putImageData(o, 0, 0);
    return c.convertToBlob({ type: 'image/png' });
  }
  /** show light made earlier for exactly this layout. Milliseconds instead of a calculation */
  async load(url) {
    const r = await fetch(url).catch(() => null); // next to a file:// page fetch throws
    if (!r?.ok || !r.headers.get('content-type')?.startsWith('image/')) return false; // a dev server answers a missing file with index.html and status 200
    const image = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }),
      t = new THREE.Texture(image);
    if (image.height !== this.rows * 2) {
      console.warn('light was made for another layout');
      return false;
    }
    Object.assign(t, { flipY: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, needsUpdate: true });
    this.decoder.uniforms.t.value = t;
    this.draw(this.decoder, this.cache);
    this.show(() => this.draw(this.decoder, this.shown[1]));
    t.dispose();
    image.close();
    this.gen = PLAN.length;
    return true;
  }
}

/** up to 8 neighbours per vertex for the filter: across texture seams, not across hard edges */
function neighbours(g) {
  const P = g.attributes.position,
    N = g.attributes.normal,
    n = P.count,
    at = new Map(),
    same = new Int32Array(n),
    out = new Int32Array(n * 8).fill(-1),
    cnt = new Uint8Array(n),
    dot = (a, b) => N.getX(a) * N.getX(b) + N.getY(a) * N.getY(b) + N.getZ(a) * N.getZ(b);
  for (let i = 0; i < n; i++) {
    const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 4e3)).join(),
      l = at.get(k) || at.set(k, []).get(k),
      f = l.find((j) => dot(i, j) > 0.5);
    same[i] = f ?? i;
    if (f === undefined) l.push(i);
  }
  const add = (a, b) => {
      if (a !== b && cnt[a] < 8 && dot(a, b) > 0.35 && !out.subarray(a * 8, a * 8 + cnt[a]).includes(b)) out[a * 8 + cnt[a]++] = b;
    },
    ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [same[ix[i]], same[ix[i + 1]], same[ix[i + 2]]];
    add(a, b);
    add(b, a);
    add(b, c);
    add(c, b);
    add(c, a);
    add(a, c);
  }
  for (let i = 0; i < n; i++) if (same[i] !== i) out.copyWithin(i * 8, same[i] * 8, same[i] * 8 + 8);
  return out;
}
