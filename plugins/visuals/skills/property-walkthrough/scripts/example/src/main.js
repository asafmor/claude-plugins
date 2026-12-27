// The example app: a flat to walk through and to see from above, with traced light. Keys: 1 walk, 2 overview, WASD, L lamps.
//   ?live       calculate the light here even if a finished file is there
// For tests: window.app has ready, finish(), shot(...), plan(scale), saveLight(url).
import * as THREE from 'three';
import { H, WALLS, WALL_ID, OPENINGS, ROOMS, LAYOUT, SIZE, FITTINGS, SUN, START, NEVER, CEILING, HIP, stretches } from './plan.js';
import { buildShell, ATLAS_W } from './shell.js';
import { PIECES } from './pieces.js';
import { Light } from './light.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** in the single-file build every asset sits in the page itself */
const at = (path) => globalThis.__FILES?.[path] || path;
const canvas = document.getElementById('c'),
  r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
Object.assign(r, { toneMapping: THREE.AgXToneMapping });
Object.assign(r.shadowMap, { enabled: true, type: THREE.PCFShadowMap, autoUpdate: false });
const scene = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(60, 1, 0.05, 100),
  shell = buildShell();
/** pieces made in Blender take the place of the stand-ins in pieces.js: one geometry per slot, in the piece's own coordinates */
await Promise.all(
  Object.entries(PIECES)
    .filter(([, d]) => d.slots)
    .map(async ([k, d]) => {
      const { scene: s } = await new GLTFLoader().loadAsync(at('furniture/' + k + '.glb')).catch(() => ({}));
      if (!s) return console.warn('no furniture/' + k + '.glb: stand-in used');
      const parts = [];
      s.updateMatrixWorld(true);
      s.traverse((m) => {
        if (!m.isMesh) return;
        const [color, rough] = d.slots[m.material.name.split('.')[0]];
        parts.push({ g: m.geometry.applyMatrix4(m.matrixWorld), color, rough });
      });
      d.parts = () => parts.map((p) => ({ ...p, g: p.g.clone() }));
    }),
);
const THINGS = [...LAYOUT, ...FITTINGS].map((i) => ({ i, def: PIECES[i.k], parts: PIECES[i.k].parts(i) })),
  light = new Light(
    r,
    shell,
    THINGS.flatMap((t) => t.parts).reduce((n, p) => n + p.g.attributes.position.count, 0),
  );
const STUDIO = new THREE.Color('#d6d1c8'); // plain colours are not tone mapped. A real project shows a panorama here
/** the view: only haze and sky, because nobody knows what is out there. Replace it with the owner's photos */
const hazeC = Object.assign(document.createElement('canvas'), { width: 4, height: 512 }),
  hazeG = hazeC.getContext('2d'),
  haze = hazeG.createLinearGradient(0, 0, 0, 512);
for (const [k, c] of [
  [0, '#8fb4de'],
  [0.36, '#bcd4ec'],
  [0.485, '#eaf1f6'],
  [0.505, '#dfe3e2'],
  [0.6, '#c9ccc6'],
  [1, '#aeb0a8'],
])
  haze.addColorStop(k, c);
hazeG.fillStyle = haze;
hazeG.fillRect(0, 0, 4, 512);
const VIEW = new THREE.CanvasTexture(hazeC);
Object.assign(VIEW, { mapping: THREE.EquirectangularReflectionMapping, colorSpace: THREE.SRGBColorSpace });
const app = (window.app = { THREE, r, scene, cam, light, mode: 'walk', lamps: 1, ex: 0, ready: false });

const EXT = [0, 1, 2, 3].map((i) => Math[i % 2 ? 'max' : 'min'](...Object.values(WALLS).map((w) => w[i]))),
  centre = new THREE.Vector3((EXT[0] + EXT[1]) / 2, 0, (EXT[2] + EXT[3]) / 2);

// On a thin edge the middle of a pixel can lie outside the triangle. Light and shadow extrapolated out there sparkle; centroid keeps them inside
for (const k of ['shadowmap_pars_vertex', 'shadowmap_pars_fragment'])
  THREE.ShaderChunk[k] = THREE.ShaderChunk[k].replace(/varying vec/g, 'centroid varying vec');

app.lampU = { value: 1 };
app.floorU = { value: 0 };
// ---------- one surface shader for everything. Finishes differ by uniforms only: every #define is another program, and Direct3D takes seconds to build each one
const cut = { value: new Float32Array(WALL_ID.length + 2).fill(99) }; // height at which each wall is cut off
/** wood for the floor, grain along the picture's height. Get one: assets.py get public t:oak_veneer_01:1k */
const oak = await new THREE.TextureLoader().loadAsync(at('textures/oak_veneer_01/Diffuse.jpg')).catch(() => {
  console.warn('no picture of oak: painted streaks used');
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }),
    g = c.getContext('2d');
  g.fillStyle = '#b08d66';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = i % 2 ? 'rgba(90,60,30,.06)' : 'rgba(235,205,165,.06)';
    g.fillRect(Math.random() * 512, 0, 1 + Math.random() * 3, 512);
  }
  return new THREE.CanvasTexture(c);
});
Object.assign(oak, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
/** pattern: 1 oak planks, 2 tiles. wall: furniture that is cut away together with this wall */
function surface({ color = '#fff', rough = 0.9, glow = 0, pattern = 0 }, baked, wall = NEVER) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, dithering: true }),
    glowU = { value: glow };
  m.defines = { ...m.defines, [baked]: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light.uniforms, {
      uCut: cut,
      uGlow: glowU,
      uLamp: app.lampU,
      uPattern: { value: pattern },
      uWall: { value: wall },
      uFloor: app.floorU,
      tOak: { value: oak },
    });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform sampler2D tLightA, tLightB; uniform float uFade, uAtlasH, uWall; varying vec3 vW; centroid varying float vWall; centroid varying vec3 vE; centroid varying vec2 vLm;
      #ifdef FURNITURE
      attribute float lid;
      #else
      attribute vec2 lm; attribute float wid;
      #endif`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
      vW = (modelMatrix*vec4(transformed, 1.)).xyz;
      #ifdef FURNITURE
      { int i = int(lid + .5); ivec2 t = ivec2(i % ${ATLAS_W}, int(uAtlasH) + i/${ATLAS_W}); vE = mix(texelFetch(tLightA, t, 0).rgb, texelFetch(tLightB, t, 0).rgb, uFade); vWall = uWall; vLm = vec2(0.); }
      #else
      vE = vec3(0.); vWall = wid; vLm = lm;
      #endif`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform sampler2D tLightA, tLightB; uniform vec2 uLightSize; uniform float uFade, uCut[${WALL_ID.length + 2}], uGlow, uLamp, uPattern, uFloor; uniform sampler2D tOak; varying vec3 vW; centroid varying float vWall; centroid varying vec3 vE; centroid varying vec2 vLm;`,
      )
      .replace(
        '#include <map_fragment>',
        `if (vW.y > uCut[int(vWall + .5)]) discard;
      vec2 wx = dFdx(vW.xz), wy = dFdy(vW.xz);
      if (uPattern == 1.) { // oak planks, 190 mm (printed) x 1.9 m (assumed), along x
        float row = floor(vW.z/.19), a = fract(sin(row*127.1)*43758.5), s = vW.x/1.9 + a, b = floor(s); vec2 rnd = fract(sin(vec2(row*12.9 + b*78.2, row*39.3 + b*11.1))*43758.5);
        vec2 e = vec2(min(fract(s), 1. - fract(s))*1.9, min(fract(vW.z/.19), 1. - fract(vW.z/.19))*.19), px = vec2(length(vec2(wx.x, wy.x)), length(vec2(wx.y, wy.y)));
        vec3 c = textureGrad(tOak, vec2(vW.z, vW.x)/1.4 + rnd*7., wx.yx/1.4, wy.yx/1.4).rgb; c = mix(vec3(dot(c, vec3(.333))), c, .8)*(.86 + .28*rnd.x);
        vec2 j = clamp((.0012 - e)/max(px, vec2(1e-5)) + .5, 0., 1.)*min(vec2(1.), .0024/px); diffuseColor.rgb = c*(1. - .55*max(j.x, j.y)); }
      if (uPattern == 2.) { // tiles 600 x 600 (printed), full tile in the shower corner
        vec2 t = (vec2(5.5, 5.7) - vW.xz)/.6, k = floor(t); float r = fract(sin(k.x*12.9 + k.y*78.2)*43758.5); vec2 e = min(fract(t), 1. - fract(t))*.6, px = vec2(length(vec2(wx.x, wy.x)), length(vec2(wx.y, wy.y)));
        vec2 j = clamp((.0015 - e)/max(px, vec2(1e-5)) + .5, 0., 1.)*min(vec2(1.), .003/px); diffuseColor.rgb *= (.97 + .06*r)*(1. - .35*max(j.x, j.y)); }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `
      #ifdef FURNITURE
      vec3 baked = max(vE, vec3(uFloor)); // from above one sees backs of furniture and pieces of wall that nothing lights: black, so give them a little
      #else
      vec3 baked = max(mix(texture2D(tLightA, vLm/uLightSize).rgb, texture2D(tLightB, vLm/uLightSize).rgb, uFade), vec3(int(vWall + .5) < ${NEVER} ? uFloor : 0.));
      #endif
      irradiance += mix(vec3(dot(baked, vec3(.2126, .7152, .0722))), baked, .45); // correct bounced light makes white walls beige next to a wooden floor. Eyes adapt to that, a picture does not`,
      )
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb*uGlow*uLamp*1.6;');
  };
  return m;
}

// ---------- the scene
const FINISH = {
    floor: { color: '#b08d66', rough: 0.5, pattern: 1 }, // the colour is what bounced light sees; the picture comes from the shader
    tile: { color: '#a8a199', rough: 0.5, pattern: 2 },
    ceiling: { color: '#f4f3ef' },
    trim: { color: '#efeeea', rough: 0.45 },
    outside: { color: '#a9a398' },
  },
  rays = [],
  lamps = [],
  solid = [];
for (const [k, geometry] of Object.entries(shell.geos)) {
  const f = k.startsWith('paint:') ? { color: k.slice(6) } : FINISH[k],
    m = new THREE.Mesh(geometry, surface(f, 'SHELL'));
  m.receiveShadow = true;
  m.frustumCulled = false;
  scene.add(m);
  rays.push({ geometry, matrix: m.matrixWorld, color: m.material.color });
}
const wallOf = (i) => (i.wall === 'ceiling' ? CEILING : i.wall ? WALL_ID.indexOf(i.wall) : NEVER);
for (const { i, def, parts } of THINGS) {
  const g = new THREE.Group(),
    box = new THREE.Box3();
  g.position.set(i.x, 0, i.z);
  g.rotation.y = i.r || 0;
  g.updateMatrixWorld(true);
  scene.add(g);
  for (const p of parts) {
    const m = new THREE.Mesh(p.g, surface(p, 'FURNITURE', wallOf(i)));
    m.castShadow = !p.glow;
    m.receiveShadow = true;
    g.add(m);
    m.updateMatrixWorld(true);
    p.g.computeBoundingBox();
    box.union(p.g.boundingBox);
    const first = light.place(p.g, m.matrixWorld);
    p.g.setAttribute(
      'lid',
      new THREE.Float32BufferAttribute(
        Float32Array.from({ length: p.g.attributes.position.count }, (_, k) => first + k),
        1,
      ),
    );
    if (!p.glow) rays.push({ geometry: p.g, matrix: m.matrixWorld, color: m.material.color, first });
  }
  if (def.light) {
    const [x, y, z, k] = def.light,
      v = new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
    lamps.push({ p: v.toArray(), r: 0.05, c: [1 * k, 0.74 * k, 0.48 * k] });
  }
  if (!def.flat) {
    const c = box.getCenter(new THREE.Vector3()).applyMatrix4(g.matrixWorld),
      h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    solid.push({ x: c.x, z: c.z, hx: def.solid || h.x, hz: def.solid || h.z, c: Math.cos(i.r || 0), s: Math.sin(i.r || 0) });
  }
}
// walls as boxes: for the sun's shadow (an invisible solid, so no sliver of light comes through a corner), for collisions, and as lids on cut walls
const boxes = [],
  caps = [];
for (const id of WALL_ID) {
  const [x0, x1, z0, z1] = WALLS[id],
    { alongX, list } = stretches(id),
    add = (a, b, y0, y1) => boxes.push(alongX ? [a, b, y0, y1, z0, z1] : [x0, x1, y0, y1, a, b]);
  for (const [a, b] of list) {
    add(a, b, 0, H);
    caps.push([alongX ? [a, b, z0, z1] : [x0, x1, a, b], WALL_ID.indexOf(id), 0, 0]);
    solid.push(
      alongX
        ? { x: (a + b) / 2, z: (z0 + z1) / 2, hx: (b - a) / 2, hz: (z1 - z0) / 2, c: 1, s: 0 }
        : { x: (x0 + x1) / 2, z: (a + b) / 2, hx: (x1 - x0) / 2, hz: (b - a) / 2, c: 1, s: 0 },
    );
  }
  for (const q of OPENINGS.filter((o) => o.wall === id)) {
    caps.push([alongX ? [q.a, q.b, z0, z1] : [x0, x1, q.a, q.b], WALL_ID.indexOf(id), q.y0, q.y1]); // over a window there is wall again, and under it
    if (q.y0) add(q.a, q.b, 0, q.y0);
    add(q.a, q.b, q.y1, H);
    if (q.glass)
      solid.push(
        alongX
          ? { x: (q.a + q.b) / 2, z: (z0 + z1) / 2, hx: (q.b - q.a) / 2, hz: (z1 - z0) / 2, c: 1, s: 0 }
          : { x: (x0 + x1) / 2, z: (q.a + q.b) / 2, hx: (x1 - x0) / 2, hz: (q.b - q.a) / 2, c: 1, s: 0 },
      );
  }
}
for (const {
  x: [a, b],
  z: [c, d],
} of ROOMS)
  boxes.push([a - 0.25, b + 0.25, H, H + 0.2, c - 0.25, d + 0.25], [a - 0.25, b + 0.25, -0.2, -0.01, c - 0.25, d + 0.25]); // roof and slab, one pair per room: an L is not its bounding box
const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.DoubleSide });
for (const [a, b, c, d, e, f] of boxes) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, d - c, f - e).translate((a + b) / 2, (c + d) / 2, (e + f) / 2), hidden);
  m.castShadow = true;
  scene.add(m);
}
for (const i of LAYOUT.filter((q) => SIZE[q.k].lid)) {
  const w = SIZE[i.k].w / 2 - 0.002,
    t = SIZE[i.k].d / 2;
  caps.push([i.r ? [i.x - t, i.x + t, i.z - w, i.z + w] : [i.x - w, i.x + w, i.z - t, i.z + t], wallOf(i), 0, 0, SIZE[i.k].lid]);
}
const lids = caps.map(([[a, b, c, d], id, y0, y1, top = H]) => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(b - a, d - c).rotateX(-Math.PI / 2).translate((a + b) / 2, 0, (c + d) / 2),
    new THREE.MeshBasicMaterial({ color: '#6f6a62' }),
  );
  Object.assign(m.userData, { id, y0, y1, top });
  scene.add(m);
  return m;
});

const sun = new THREE.DirectionalLight(new THREE.Color(...SUN.light), 0.66),
  dir = new THREE.Vector3(...SUN.dir).normalize();
sun.castShadow = true;
sun.target.position.copy(centre).setY(1);
sun.position.copy(sun.target.position).addScaledVector(dir, 20);
Object.assign(sun.shadow, { bias: -0.0002, normalBias: 0.01, radius: 2.5 });
sun.shadow.mapSize.set(4096, 4096);
const R = Math.hypot(EXT[1] - EXT[0], EXT[3] - EXT[2], H) / 2 + 0.3;
Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 40 }); // as tight as possible: every metre costs sharpness
scene.add(sun, sun.target);
r.shadowMap.needsUpdate = true;
light.scene(rays);
light.set({ sunDir: dir.toArray(), sun: SUN.light, lamps });

// ---------- camera
// shift lens: small tilts move the picture instead of tilting the camera, so walls stay upright, as in architectural photographs
cam.shift = 0;
cam.updateProjectionMatrix = function () {
  THREE.PerspectiveCamera.prototype.updateProjectionMatrix.call(this);
  if (this.shift) {
    this.projectionMatrix.elements[9] += Math.tan(this.shift) / Math.tan((this.fov * Math.PI) / 360);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
};
const me = (app.me = { ...START, pitch: -0.08 }),
  orbit = (app.orbit = { yaw: 0.45, pitch: 0.95, d: 17 }),
  keys = new Set(),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** how far a circle has to move to leave a turned box: [dx, dz] or null */
function push(b, x, z, rad) {
  const dx = x - b.x,
    dz = z - b.z,
    lx = dx * b.c - dz * b.s,
    lz = dx * b.s + dz * b.c,
    ex = lx - clamp(lx, -b.hx, b.hx),
    ez = lz - clamp(lz, -b.hz, b.hz),
    d = Math.hypot(ex, ez);
  if (d >= rad) return null;
  let px, pz;
  if (d > 1e-5) {
    px = (ex / d) * (rad - d);
    pz = (ez / d) * (rad - d);
  } else {
    const ax = b.hx - Math.abs(lx),
      az = b.hz - Math.abs(lz);
    px = ax < az ? Math.sign(lx || 1) * (ax + rad) : 0;
    pz = ax < az ? 0 : Math.sign(lz || 1) * (az + rad);
  }
  return [px * b.c + pz * b.s, -px * b.s + pz * b.c];
}
function look(p, yaw, pitch, fov = 60) {
  const s = clamp(pitch, -0.2, 0.2),
    q = pitch - s;
  cam.fov = fov;
  cam.shift = s;
  cam.position.copy(p);
  cam.lookAt(p.x + Math.sin(yaw) * Math.cos(q), p.y + Math.sin(q), p.z + Math.cos(yaw) * Math.cos(q));
}
/** cutaway: no ceilings, inner walls to hip height, outer walls that stand in the way almost to the floor */
function cutaway(yaw) {
  WALL_ID.forEach((id, i) => {
    const n = WALLS[id][4];
    cut.value[i] = !n || HIP.includes(id) ? 1 : n[0] * Math.sin(yaw) + n[1] * Math.cos(yaw) > 0.1 ? 0.12 : 99;
  });
  cut.value[CEILING] = -9;
}
function lidsUp(visible) {
  app.floorU.value = visible ? 0.3 * app.mean : 0;
  for (const m of lids) {
    const { id, y0, y1, top } = m.userData,
      h = Math.min(top, cut.value[id]);
    m.visible = visible && (h <= y0 || h >= y1);
    m.position.y = h + 0.001;
  }
}
function move(dt) {
  scene.background = app.mode === 'walk' ? VIEW : STUDIO;
  r.toneMappingExposure = app.ex;
  const f = keys.has('KeyW') - keys.has('KeyS'),
    s = keys.has('KeyD') - keys.has('KeyA');
  if (app.mode === 'walk') {
    if (f || s) {
      const v = (1.35 * dt) / Math.hypot(f, s);
      me.x += (Math.sin(me.yaw) * f - Math.cos(me.yaw) * s) * v;
      me.z += (Math.cos(me.yaw) * f + Math.sin(me.yaw) * s) * v;
      for (let k = 0; k < 4; k++)
        for (const b of solid) {
          const q = push(b, me.x, me.z, 0.19);
          if (q) {
            me.x += q[0];
            me.z += q[1];
          }
        }
    }
    look(new THREE.Vector3(me.x, 1.62, me.z), me.yaw, me.pitch);
    cut.value.fill(99);
  } else {
    const { yaw, pitch, d } = orbit;
    cam.fov = 34;
    cam.shift = 0;
    cam.position.set(centre.x + Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, centre.z + Math.cos(yaw) * Math.cos(pitch) * d);
    cam.lookAt(centre);
    cutaway(yaw);
  }
  lidsUp(app.mode !== 'walk');
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Digit1') app.mode = 'walk';
  if (e.code === 'Digit2') app.mode = 'above';
  if (e.code === 'KeyL') {
    app.lampU.value = app.lamps ^= 1;
    light.set({ lampK: app.lamps });
    light.start();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  if (app.mode === 'walk') {
    me.yaw += e.movementX * 0.0042;
    me.pitch = clamp(me.pitch + e.movementY * 0.0042, -1.2, 1.2);
  } else {
    orbit.yaw -= e.movementX * 0.006;
    orbit.pitch = clamp(orbit.pitch + e.movementY * 0.006, 0.35, 1.5);
  }
});
canvas.addEventListener(
  'wheel',
  (e) => {
    orbit.d = clamp(orbit.d * Math.exp(e.deltaY * 0.001), 5, 25);
  },
  { passive: true },
);

// ---------- exposure from the light itself, once per result. Measuring the picture instead would pump while walking
let metered = -1;
async function expose() {
  if (metered === light.gen) return;
  metered = light.gen;
  const E = await light.pixels();
  /* read in the background: a blocking read stops the picture */ let s = 0,
    n = 0;
  for (let i = 0; i < light.atlasH * ATLAS_W * 4; i += 4 * 97)
    if (E[i + 3] >= 0) {
      const l = 0.2126 * E[i] + 0.7152 * E[i + 1] + 0.0722 * E[i + 2];
      if (l > 1e-4) {
        s += Math.log(l);
        n++;
      }
    }
  if (n) app.ex = 1.9 / (app.mean = Math.exp(s / n)) ** 0.6;
}

// ---------- frame loop. The next slice of light is sent only when the card has finished the last one: a queue would freeze the picture
const gl = r.getContext(),
  info = document.getElementById('info');
let fence = null,
  sent = 0,
  rows = 32,
  last = 0;
function work() {
  if (light.done) return;
  if (fence) {
    if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(fence);
    const ms = performance.now() - sent;
    rows = ms < 14 ? Math.min(light.rows, rows * 1.3 + 1) : ms > 22 ? Math.max(16, rows * 0.7) : rows;
  }
  light.tick(Math.round(rows));
  fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  sent = performance.now();
  gl.flush();
}
function size() {
  const w = innerWidth,
    h = innerHeight,
    k = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) {
    r.setPixelRatio(k);
    r.setSize(w, h, false);
    cam.aspect = w / h;
  }
}
/** nothing is shown before the first clean light: a black or speckled first picture is what people remember */
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!app.manual) {
    size();
    work();
    light.ease(dt);
    info.textContent = light.done ? '' : 'light ' + Math.round(light.gen * 10) + '%';
    if (!light.first) {
      expose();
      move(dt);
      r.render(scene, cam);
      app.ready ||= app.ex > 0;
    }
  }
  requestAnimationFrame(frame);
}

/** a still from anywhere, for tests and pictures: eye, target, lens */
app.shot = (x, y, z, tx, ty, tz, fov = 60) => {
  const above = y > H; // from above: cut the walls that stand in the way, no shift lens
  app.manual = true;
  scene.background = above ? STUDIO : VIEW;
  r.toneMappingExposure = app.ex;
  if (above) cutaway(Math.atan2(x - tx, z - tz));
  else cut.value.fill(99);
  lidsUp(above);
  if (above) {
    cam.fov = fov;
    cam.shift = 0;
    cam.position.set(x, y, z);
    cam.lookAt(tx, ty, tz);
  } else look(new THREE.Vector3(x, y, z), Math.atan2(tx - x, tz - z), Math.atan2(ty - y, Math.hypot(tx - x, tz - z)), fov);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  r.render(scene, cam);
  return canvas.toDataURL('image/png');
};
/** straight down without perspective, every wall cut at height h: to lay over the plan. Pixel 0,0 is EXT[0], EXT[2] */
app.plan = (scale = 100, h = 1.2) => {
  app.manual = true;
  const w = canvas.width / scale,
    d = canvas.height / scale,
    o = new THREE.OrthographicCamera(EXT[0], EXT[0] + w, -EXT[2], -EXT[2] - d, 0.1, 50);
  o.position.set(0, 20, 0);
  o.rotation.x = -Math.PI / 2;
  o.updateMatrixWorld();
  cut.value.fill(h);
  lidsUp(true);
  scene.background = new THREE.Color('#fff');
  r.toneMappingExposure = app.ex;
  r.render(scene, o);
  return canvas.toDataURL('image/png');
};
app.finish = async () => {
  while (!light.done) {
    light.tick(light.rows);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    await new Promise((q) => setTimeout(q));
  }
  light.ease(9);
  await expose();
  app.ready = true;
};
app.saveLight = async (url) => {
  await app.finish();
  return (await fetch(url, { method: 'POST', body: await light.encode() })).ok;
};

size();
if (new URLSearchParams(location.search).has('live') || !(await light.load(at('light/day.png')))) light.start();
else app.shipped = true;
requestAnimationFrame(frame);
