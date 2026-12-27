import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect } from 'postprocessing';
import { DitheringEffect } from '@takram/three-geospatial-effects';
import { U, ROOT } from './shared.js';
import { Terrain } from './terrain.js';
import { RidgeShadows, NearShadows } from './shadows.js';
import { Sky } from './sky.js';
import { GradeEffect } from './grade.js';
import { TREK, WORLD } from './config.js';
import { direct } from './direct.js';
import { Streams } from './streams.js';
import { Journey } from './journey.js';
import { OverlayPass, Trail, Beacon, OV } from './overlay.js';
import { Rig } from './rig.js';
import { Labels } from './labels.js';
import { UI } from './ui.js';
import { Flora } from './flora.js';
import { Cover } from './cover.js';
import { Built } from './built.js';
import { Movers } from './mover.js';

const Q = new URLSearchParams(location.search),
  app = (window.app = { THREE, U });
const renderer = (app.renderer = new THREE.WebGLRenderer({
  antialias: false,
  depth: false,
  stencil: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: Q.has('cap'),
}));
// ponytail: live play is capped near 2560x1440 so 4K screens stay fluid; the film renders at full size
const sharp = () =>
  renderer.setPixelRatio(/film/.test(location.search) ? devicePixelRatio : Math.min(devicePixelRatio, Math.sqrt(4.2e6 / (innerWidth * innerHeight))));
sharp();
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
renderer.domElement.className = 'gl';
renderer.domElement.tabIndex = 0;
document.body.prepend(renderer.domElement);
const bP = new THREE.Vector3(),
  scene = (app.scene = new THREE.Scene()),
  cam = (app.cam = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 2e5));
const composer = (app.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 }));

async function detail() {
  // scanned ground materials: 10 layers of colour ratio + height, 10 of normals
  const b = new Uint8Array(await new Response((await fetch('data/detail.bin')).body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()),
    S = 1024,
    K = S * S * 10;
  const mk = (d, f) => {
    const t = new THREE.DataArrayTexture(d, S, S, 10);
    t.format = f;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    renderer.initTexture(t);
    return t;
  };
  U.uDetA.value = mk(b.subarray(0, K * 4), THREE.RGBAFormat);
  U.uDetN.value = mk(b.subarray(K * 4), THREE.RGFormat);
}
async function boot() {
  const [tiles, jd, places, pois, lakes] = await Promise.all(
      ['tiles', 'journey', 'places', 'pois', 'lakes'].map(f => fetch('data/' + f + '.json').then(r => r.json())),
    ),
    J = (app.journey = new Journey(jd)),
    huts = (app.huts = places.filter(p => p.l)),
    pads = huts.map(p => [p.x, p.z, p.y, p.a, -p.l / 2 - 1.5, p.l / 2 + 1.5, -p.w / 2 - 1.5, p.w / 2 + 4.5]),
    look = TREK.look ?? {},
    deck = (app.deck = look.clouds ?? Math.min(WORLD.top + 100, J.frame.hi + 2300)); // cloud base: over the summits, but not out of sight above a low route
  app.places = places;
  const terrain = (app.terrain = new Terrain(renderer, scene, tiles, pads)),
    sky = (app.sky = new Sky(renderer, cam, J.frame.y, deck));
  scene.add(sky.back);
  const [ov] = await Promise.all([
    terrain.job('overview', 'data/overview.bin'),
    sky.load(),
    (app.flora = new Flora(renderer, scene)).load(),
    detail(),
    new THREE.TextureLoader().loadAsync('data/overview.webp').then(t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.flipY = false;
      t.anisotropy = 4;
      t.needsUpdate = true;
      U.uOvC.value = t;
    }),
  ]);
  app.ridge = new RidgeShadows(renderer, ov.h);
  app.near = new NearShadows(renderer);
  app.cover = new Cover(renderer, scene);
  app.built = new Built(scene);
  await Promise.all([app.built.load(places), new Streams(scene).load()]);
  app.near.casters.push(
    (c, r, i, R) => app.built.castInto(c, r, i, R),
    (c, r, i) => app.cover.castInto(c, r, i),
    (c, r, i, R) => app.flora.castInto(c, r, i, R),
  );
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(new EffectPass(cam, sky.clouds, sky.aerial));
  app.grade = new GradeEffect();
  composer.addPass(
    new EffectPass(
      cam,
      (app.bloom = new BloomEffect({ luminanceThreshold: 0.8, luminanceSmoothing: 0.3, intensity: 0.24, mipmapBlur: true, radius: 0.7 })),
      app.grade,
      new DitheringEffect(),
    ),
  );
  composer.inputBuffer.depthTexture.type = THREE.FloatType;
  composer.inputBuffer.depthTexture.format = THREE.DepthFormat;
  composer.inputBuffer.dispose();
  const over = (app.over = new OverlayPass(cam));
  composer.addPass(over);
  app.movers = new Movers(
    scene,
    J,
    (x, z) => terrain.height(x, z),
    huts.map(p => [p.x, p.z]),
  );
  app.near.casters.push((c, r, i, R) => app.movers.castInto(c, r, i, R));
  app.trail = new Trail(over.lines, J);
  app.beacon = new Beacon(over.scene3);
  app.s = J.at(J.clock);
  const ground = (x, z) => terrain.height(x, z);
  app.rig = new Rig(cam, renderer.domElement, ground);
  app.rig.top = (x, z) => app.built.top(x, z);
  app.rig.seat = (s, h, o) => app.movers.seat(s, h, o);
  app.labels = new Labels(document.querySelector('#labels'), places, pois, lakes, nearRoute(J), ground, o => app.ui.info(o));
  app.ui = new UI(app);
  app.rig.onmode = m => app.ui.cam(m);
  renderer.domElement.addEventListener('dblclick', e => {
    const p = app.rig.pick(e.clientX, e.clientY);
    if (p) app.rig.goto(p, Math.max(120, cam.position.distanceTo(p) * 0.35));
  });
  app.setSpeed(60);
  app.setClouds((look.cloudiness ?? 30) / 100);
  document.querySelector('#r-cloud').value = look.cloudiness ?? 30;
  // the film's shot list, and from its first shot the view behind the title
  app.H = (x, z) =>
    ov.h[
      Math.min(4095, Math.max(0, Math.floor(((z + ROOT) / ROOT) * 2048))) * 4096 + Math.min(4095, Math.max(0, Math.floor(((x + ROOT) / ROOT) * 2048)))
    ];
  app.shots =
    TREK.film ??
    direct({ J, H: app.H, lakes, places, sun: d => sky.sunAt(d), crowd: (x, z, r) => app.flora.crowd(x, z, r), roof: (x, z) => app.built.top(x, z) });
  {
    const s = app.shots.find(s => s.fly) ?? {
        fly: [
          [J.frame.x, J.frame.z + J.frame.half, 900],
          [J.frame.x, J.frame.z, 900],
        ],
        look: [[J.frame.x, J.frame.z, 0]],
      },
      p = ([x, z, h]) => new THREE.Vector3(x, typeof h === 'string' ? +h.slice(1) : terrain.height(x, z) + h, z),
      a = p(s.fly[0]),
      v = p(s.look[0]).sub(a);
    app.jump = true;
    app.rig.pos.copy(a);
    app.rig.yaw = Math.atan2(-v.x, -v.z);
    app.rig.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
    app.drift = p(s.fly[1]).sub(a).setY(0).setLength(2.8);
    app.sunHour = s.hour?.[0] ?? 8;
    app.introDay = J.legs.find(l => l.id === s.leg)?.t0 ?? J.start;
  }
  await warm();
  if (Q.has('film')) {
    const F = await import('./film.js');
    app.film = new F.Film(app);
  }
  app.ready = true;
  renderer.setAnimationLoop(tick);
  if (Q.get('film') === 'play') app.film.play();
}
/** metres from a point to the walked route, to about 200 m */
function nearRoute(J) {
  const P = J.legs.filter(l => l.trek).flatMap(l => l.x.filter((_, i) => i % 100 === 0).map((x, i) => [x, l.z[i * 100]]));
  return (x, z) => Math.sqrt(P.reduce((b, p) => Math.min(b, (p[0] - x) ** 2 + (p[1] - z) ** 2), 1e18));
}
/** draw one hidden frame in the busiest place, so shaders are compiled before anyone presses start */
async function warm() {
  const J = app.journey,
    r = app.rig,
    keep = [r.pos.clone(), r.mode];
  J.clock = J.start + 4;
  app.s = J.at(J.clock);
  const p = app.s.p,
    g = app.movers.g,
    vis = g.children.map(m => m.visible);
  cam.position.set(p.x + 6, p.y + 3, p.z + 6);
  cam.lookAt(p);
  app.lock = true;
  app.fast = true;
  for (let i = 0; i < 3; i++) {
    app.frame(0.016);
    await new Promise(f => setTimeout(f, 30));
  }
  g.children.forEach(m => (m.visible = true));
  app.flora.group.visible = true;
  renderer.setRenderTarget(composer.inputBuffer);
  await renderer.compileAsync(scene, cam);
  const dep = [];
  scene.traverse(m => {
    if (m.userData.dep) (dep.push([m, m.material]), (m.material = m.userData.dep));
  });
  renderer.setRenderTarget(app.near.rt);
  await renderer.compileAsync(scene, cam);
  dep.forEach(([m, k]) => (m.material = k));
  renderer.setRenderTarget(null);
  app.near.update(cam, U.uSunDir.value, 3, (x, z) => app.terrain.height(x, z), app.terrain);
  g.children.forEach((m, i) => (m.visible = vis[i]));
  app.lock = false;
  app.fast = false;
  J.clock = J.start;
  app.s = J.at(J.clock);
  r.pos.copy(keep[0]);
}
/* ---- journey control ---- */
app.playing = false;
app.speed = 60;
app.sunHour = null;
app.toggle = p => {
  app.playing = p ?? !app.playing;
  if (app.playing && app.journey.clock >= app.journey.end) app.journey.clock = app.journey.start;
  app.ui.playing(app.playing);
};
app.setSpeed = s => {
  app.speed = s;
  app.ui.speed(s);
};
app.seek = (c, mode) => {
  const p = app.s.p.clone();
  app.journey.clock = c;
  app.s = app.journey.at(c);
  if (app.s.p.distanceTo(p) > 400) {
    app.rig.init = false;
    app.rig.fol.head = Math.atan2(-app.s.h.x, -app.s.h.z);
  }
  if (mode) app.camera(mode);
};
app.scrub = (c, on) => {
  if (on) {
    if (app.scrubbing == null) app.scrubbing = app.playing;
    app.playing = false;
    app.seek(c);
  } else {
    app.playing = app.scrubbing;
    app.scrubbing = null;
  }
};
app.jumpDay = d => {
  const l = app.journey.legs.find(l => l.trek && l.day === d);
  if (!l) return;
  app.seek(l.t0 + 2.4);
  if (app.rig.mode === 'free') app.camera('follow');
  if (app.rig.mode === 'follow') Object.assign(app.rig.fol, { want: 30, yaw: 0.38, pitch: 0.2 });
};
app.camera = m => {
  if (m === 'film' && !app.playing) app.toggle(true);
  app.rig.set(m);
};
app.layer = (k, on) => {
  if (k === 'trail') app.trail.g.visible = on;
  else app.labels.show[k] = on;
};
const cover = () =>
  app.cloudiness < 0.02
    ? 0
    : (0.12 + app.cloudiness * 0.5) * (app.sky.clear ?? 1) * (1 - 0.8 * THREE.MathUtils.smoothstep(cam.position.y, app.deck + 50, app.deck + 3500));
app.setClouds = c => {
  app.cloudiness = c;
  app.sky.clouds.coverage = cover();
  document.querySelector('#o-cloud').textContent = c < 0.02 ? 'Clear' : c < 0.35 ? 'Fair' : c < 0.7 ? 'Broken' : 'Overcast';
};
app.flyTo = o =>
  app.rig.goto(
    new THREE.Vector3(o.x, app.terrain.height(o.x, o.z), o.z),
    o.k === 'peak' ? 1500 : o.k === 'lake' ? 500 + (o.info.area || 0) ** 0.5 * 1.6 : o.k === 'town' ? 2200 : 210,
    o.k === 'peak' ? 0.3 : 0.38,
  );
app.overview = () => {
  const { x, y, z, half } = app.journey.frame;
  app.rig.goto(new THREE.Vector3(x, y, z), half * 2.65, 0.62, WORLD.lat < 0 ? Math.PI : 0); // from the sunny side
};
/** first time the trek comes by a place: arrival rather than departure */
app.visit = o => {
  const B = app.journey.legs
      .map(l => {
        let b = [90, null];
        for (let i = l.n - 1; i >= 0; i -= 3) {
          const d = Math.hypot(l.x[i] - o.x, l.z[i] - o.z);
          if (d < b[0]) b = [d, l.t[i]];
        }
        return b;
      })
      .filter(b => b[1] != null),
    m = Math.min(...B.map(b => b[0])),
    b = B.find(b => b[0] < m + 45);
  return b ? { clock: b[1], date: app.journey.date(b[1]) } : null;
};
app.begin = play => {
  app.sunHour = null;
  document.body.classList.remove('intro');
  document.querySelector('#intro').classList.add('off');
  renderer.domElement.focus();
  if (play) {
    Object.assign(app.rig.fol, { want: 28, dist: 28, yaw: 0.34, pitch: 0.24 });
    app.seek(app.journey.start);
    app.camera('follow');
    app.setSpeed(60);
    app.toggle(true);
  } else app.overview();
};
const drift = dt => {
  if (document.body.classList.contains('intro')) {
    app.rig.pos.addScaledVector(app.drift, dt);
    app.rig.yaw += dt * 0.0009;
    app.sunHour += dt * 0.0016;
  }
};
app.advance = dt => {
  const J = app.journey,
    K = app.rig.keys;
  let c = J.clock;
  const hand = (K.has('ArrowUp') || K.has('ArrowRight') ? 1 : 0) - (K.has('ArrowDown') || K.has('ArrowLeft') ? 1 : 0);
  if (hand) {
    if (app.playing) app.toggle(false);
    app.hand = Math.min(1, (app.hand || 0) + dt * 2);
    const l = app.s.leg,
      v = (K.has('ShiftLeft') || K.has('ShiftRight') ? 22 : 4.2) * (l.kind === 'walk' ? 1 : 3) * app.hand;
    let q = app.s.s + hand * v * dt,
      i = l.i;
    if (app.s.night || app.s.wait) {
      if (hand > 0) {
        i++;
        q = 0.01;
      } else q = l.len - 0.5;
    }
    if (q < 0) {
      i--;
      q = i < 0 ? 0 : J.legs[i].len - 0.1;
      i = Math.max(0, i);
    } else if (q >= l.len && i === l.i) {
      i++;
      q = 0;
      if (i >= J.legs.length) {
        i--;
        q = l.len;
      }
    }
    const m = J.legs[i],
      u = Math.min(m.n - 1.001, q / m.step),
      a = Math.floor(u);
    c = m.t[a] + (m.t[a + 1] - m.t[a]) * (u - a);
    if (app.s.rest && hand > 0) c = Math.max(c, app.s.rest.t1 + 1e-3);
  } else {
    app.hand = 0;
    if (app.playing) c += J.rate(app.speed, app.s) * dt;
  }
  if (c >= J.end) {
    c = J.end;
    if (app.playing) app.toggle(false);
  }
  J.clock = c;
  const was = app.s.p.clone();
  app.s = J.at(c);
  app.v = app.s.p.distanceTo(was) / Math.max(dt, 1e-4);
};
app.sunDate = () => {
  const J = app.journey;
  return app.sunHour == null
    ? J.date()
    : J.date(Math.floor((document.body.classList.contains('intro') ? app.introDay : J.clock) / 1440) * 1440 + app.sunHour * 60);
};
app.view = (x, y, z, tx, ty, tz, fov) => {
  app.lock = true;
  cam.position.set(x, y, z);
  cam.lookAt(tx, ty, tz);
  if (fov) cam.fov = fov;
  cam.updateMatrixWorld();
};
/** how much of the view lies in mountain shade, so the exposure can open up as an eye would */
let n = 0;
const shade = () => {
  const S = U.uSunDir.value,
    g = app.terrain;
  const y = app.sky.sun.y;
  if (y < 0.03) return 1 - 0.45 * THREE.MathUtils.smoothstep(-y, 0.08, 0.22);
  let hit = 0,
    dark = 0;
  for (const x of [0.2, 0.5, 0.8])
    for (const y of [0.42, 0.62, 0.85]) {
      const p = app.rig.pick(innerWidth * x, innerHeight * y);
      if (!p) continue;
      hit++;
      for (let t = 40; t < 7000; t *= 1.33)
        if (g.height(p.x + S.x * t, p.z + S.z * t) > p.y + S.y * t + 3) {
          dark++;
          break;
        }
    }
  return hit < 3 ? 0 : THREE.MathUtils.smoothstep(dark / hit, 0.35, 1);
};
let last = performance.now();
app.fps = 0;
app.step = null;
function tick(now = performance.now()) {
  const dt = app.fixedDt ?? Math.min(0.1, (now - last) / 1000);
  app.fps += (1000 / Math.max(1, now - last) - app.fps) * 0.05;
  last = now;
  app.frame(dt);
}
app.loop = on => renderer.setAnimationLoop(on ? tick : null);
app.frame = dt => {
  U.uTime.value += dt;
  OV.uTime.value = U.uTime.value;
  app.step?.(dt);
  drift(dt);
  app.advance(dt);
  const d = app.sunDate();
  if (Math.abs(d - (app.lastSun || 0)) > 4000) {
    if (Math.abs(d - (app.lastSun || 0)) > 24e5) app.jump = true;
    app.lastSun = +d;
    app.sky.setDate(d);
    if (app.sky.swap) app.jump = true;
    app.built.lamp.value = U.uNight.value * 0.03;
  }
  if (!app.lock) app.rig.update(dt, app.s);
  const g = app.terrain.height(cam.position.x, cam.position.z),
    agl = (app.agl = Math.max(0.5, cam.position.y - g));
  cam.near = Math.min(60, Math.max(0.15, agl * 0.12));
  cam.far = 1.6e5;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  U.uEye.value.copy(cam.position);
  app.terrain.update(cam, dt, app.fast);
  app.ridge.update(U.uSunDir.value, app.jump);
  app.jump = false;
  app.flora.update(cam, app.terrain.f);
  app.built.update(cam);
  app.movers.update(app.s, app.v ?? 0, dt, cam);
  app.cover.update(cam, agl, app.terrain);
  app.near.update(cam, U.uSunDir.value, agl, (x, z) => app.terrain.height(x, z), app.terrain);
  const f = app.rig.fol,
    cut = U.uCut.value;
  cut.set(app.s.p.x, app.s.p.z, THREE.MathUtils.damp(cut.z, !app.lock && app.rig.mode === 'follow' && f.dist < 170 ? 1 : 0, 5, dt));
  if (n++ % 8 === 0)
    app.shade = Math.max(
      shade(),
      agl > 60
        ? 0
        : 0.6 *
            THREE.MathUtils.smoothstep(
              app.flora.near.reduce((q, m) => q + m.geometry.instanceCount, 0),
              500,
              2400,
            ),
    );
  app.eyeShade = THREE.MathUtils.damp(app.eyeShade ?? app.shade, app.shade, app.fast ? 60 : 1.3, dt);
  const x = app.sky.exposure * (1 + 2.1 * app.eyeShade ** 1.8);
  app.grade.set('exposure', x);
  app.grade.set('night', U.uNight.value);
  {
    const L = U.uLampP.value;
    L.w = 0;
    if (U.uNight.value > 0)
      for (const p of app.huts)
        if (p.model !== 'camp' && Math.hypot(p.x - cam.position.x, p.z - cam.position.z) < 500) L.set(p.x, p.y + 3, p.z, U.uNight.value * 0.011);
  }
  app.bloom.luminanceMaterial.threshold = 6.4 / x;
  app.bloom.luminanceMaterial.smoothing = 2.4 / x;
  app.sky.clouds.coverage = cover();
  app.sky.shareShadow();
  OV.uXray.value = 0.16 * THREE.MathUtils.smoothstep(agl, 500, 1500);
  OV.uFar.value = THREE.MathUtils.smoothstep(agl, 500, 1500);
  OV.uWide.value = 1 + 0.95 * THREE.MathUtils.smoothstep(agl, 2500, 8000);
  app.trail.update(app.s);
  app.beacon.k = THREE.MathUtils.damp(
    app.beacon.k ?? 1,
    app.labels.hidden(cam.position, bP.copy(app.s.p).setY(app.s.p.y + 3)) ? (app.lock ? 0 : 0.4) : 1,
    app.jump ? 1e3 : 6,
    dt,
  );
  app.beacon.update(app.s.p, app.s.leg.trek ? app.s.leg.color : '#e0342b', cam.position);
  app.beacon.mesh.visible = !app.beacon.off && !document.body.classList.contains('intro');
  renderer.info.reset();
  composer.render(dt);
  app.labels.update(cam, innerWidth, innerHeight, document.body.classList.contains('intro'));
  app.ui.update(app.s);
  if (!app.loaded && app.terrain.stats.nodes > 20) {
    const p = app.terrain.pending;
    app.maxP = Math.max(app.maxP || 40, p);
    app.ui.progress(p < 6 ? 1 : 0.35 + 0.6 * (1 - p / app.maxP));
    if (p < 6) app.loaded = true;
  }
};
addEventListener('resize', () => {
  sharp();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
});
app.settle = async (ms = 20000) => {
  app.fast = true;
  const t = performance.now();
  let calm = 0;
  while (performance.now() - t < ms) {
    await new Promise(r => setTimeout(r, 60));
    calm = app.terrain.pending ? 0 : calm + 1;
    if (calm > 8) break;
  }
  app.fast = false;
  return app.terrain.pending;
};
boot().catch(e => {
  console.error(e.stack || e);
  document.body.dataset.err = e;
  const f = document.querySelector('#fail');
  f.classList.add('on');
  f.textContent =
    'The map could not start: ' +
    (e.message || e) +
    '. Check that the map data is in public/data and that Chrome has hardware acceleration turned on, then reload.';
});
