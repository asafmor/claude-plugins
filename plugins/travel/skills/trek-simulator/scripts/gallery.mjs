/**
 * Pictures of everything worth checking, in shots/: node tools/gallery.mjs [film|map|places|shots] ...   (npm run gallery; needs the map running, see MAP_URL)
 *   film    three moments of every film shot       map     title, whole trek, each leg in Follow and Eyes, dawn, dusk and night
 *   places  every place of trek.yaml, near and far shots   only prints the film's shot list as JSON, to edit and put under "film:" in trek.yaml
 */
import fs from 'node:fs';
import { launch, open, URL_ } from './chrome.mjs';
const what = process.argv.slice(2),
  want = k => !what.length || what.includes(k),
  b = await launch(1920, 1080);
if (what.includes('shots')) {
  const p = await open(b, URL_ + '/');
  console.log('[\n' + (await p.evaluate(() => app.shots.map(s => '  ' + JSON.stringify(s)))).join(',\n') + '\n]');
  b.kill();
  process.exit(0);
}
fs.mkdirSync('shots', { recursive: true });
let p = await open(b, URL_ + '/');
const snap = async (name, js, ...a) => {
  await p.evaluate(js, ...a);
  await p.waitForFunction('app.rig.blend >= 1 && !app.rig.fly', { timeout: 20000 }).catch(() => {}); // the camera has arrived
  await p.evaluate(() => app.settle(15000));
  await new Promise(r => setTimeout(r, 1500));
  await p.screenshot({ path: 'shots/' + name + '.jpg', type: 'jpeg', quality: 88 });
  console.log('shots/' + name + '.jpg');
};
if (want('map')) {
  await snap('00-title', () => {});
  await snap('01-whole-trek', () => app.begin(false));
  const legs = await p.evaluate(() => app.journey.legs.map(l => [l.id, l.kind, l.t0, l.t1]));
  for (const [id, kind, a, z] of legs) {
    for (const mode of ['follow', 'eyes'])
      await snap(
        `leg-${id}-${kind}-${mode}`,
        (c, m) => (app.toggle(false), app.seek(c, m), Object.assign(app.rig.fol, { want: 26, dist: 26 })),
        a + (z - a) * (mode === 'eyes' ? 0.62 : 0.4),
        mode,
      );
  }
  // the hour when the sun stands this high, going from noon towards morning (-1) or evening (1)
  const hour = (way, high) =>
    p.evaluate(
      (way, high) => {
        const day = Math.floor(app.journey.days[0].t0 / 1440) * 1440;
        let h = 12.5;
        while (Math.abs(h - 12.5) < 11 && app.sky.sunAt(app.journey.date(day + h * 60)).y > high) h += way * 0.05;
        return h;
      },
      way,
      high,
    );
  for (const [k, h] of [
    ['dawn', await hour(-1, 0.06)],
    ['noon', 12.5],
    ['dusk', await hour(1, -0.02)],
    ['night', 23.5],
  ])
    await snap(
      'light-' + k,
      h => ((app.sunHour = h), app.seek(app.journey.days[0].t0 + 90, 'follow'), Object.assign(app.rig.fol, { want: 60, dist: 60 })),
      h,
    );
  await p.evaluate(() => (app.sunHour = null));
  const f = await p.evaluate(async () => {
    app.seek(app.journey.days[0].t0 + 60, 'follow');
    app.toggle(true);
    await new Promise(r => setTimeout(r, 6000));
    app.toggle(false);
    return app.fps;
  });
  console.log('frames per second while walking (1920x1080): ' + f.toFixed(0));
}
if (want('places')) {
  const P = await p.evaluate(() => (app.intro ?? app.begin(false), app.places.map(q => [q.id, q.x, q.z])));
  for (const [id, x, z] of P)
    for (const [k, r] of [
      ['near', 38],
      ['far', 900],
    ])
      await snap(
        `place-${id}-${k}`,
        (x, z, r) =>
          new Promise(ok => {
            app.toggle(false);
            app.sunHour = 10;
            app.rig.goto(new app.THREE.Vector3(x, app.terrain.height(x, z), z), r, 0.3);
            setTimeout(ok, 4200);
          }),
        x,
        z,
        r,
      );
}
const seen = new Set(p.logs);
if (want('film')) {
  p = await open(b, URL_ + '/?film');
  const D = await p.evaluate(() => app.shots.map(s => s.d));
  for (let i = 0; i < D.length; i++) {
    await p.evaluate(i => app.film.start(i), i);
    for (const [k, u] of [
      ['a', 0.05],
      ['b', 0.5],
      ['c', 0.95],
    ]) {
      await p.evaluate(
        async (i, t) => {
          for (let k = 0; k < 14; k++) await app.film.frame(i, t, 1 / 30); // several frames, so clouds, exposure and labels settle
        },
        i,
        D[i] * u,
      );
      const f = `shots/film-${String(i).padStart(2, '0')}${k}.jpg`;
      await p.screenshot({ path: f, type: 'jpeg', quality: 88 });
    }
    console.log('film shot ' + i);
  }
}
for (const l of [...seen, ...new Set(p.logs)]) console.warn(l);
b.kill();
process.exit(0);
