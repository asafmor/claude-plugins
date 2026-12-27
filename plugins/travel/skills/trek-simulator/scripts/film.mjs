/** Renders the film frame by frame: node tools/film.mjs [out.mp4] [width=3840] [fps=60] [first-last shot]. Needs ffmpeg and the map running (npm start; MAP_URL if it is elsewhere). */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { launch, open, URL_ } from './chrome.mjs';
const [out = 'film.mp4', W = 3840, F = 60, part = ''] = process.argv.slice(2),
  w = +W,
  fps = +F,
  b = await launch(w, Math.round((w * 9) / 16)),
  p = await open(b, URL_ + '/?film');
await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: w / 1920 });
const D = await p.evaluate(() => app.shots.map(s => s.d)),
  [a, z] = part ? part.split('-').map(Number) : [0, D.length - 1],
  cdp = await p.createCDPSession();
const total = D.slice(a, z + 1).reduce((s, d) => s + Math.round(d * fps), 0),
  dur = total / fps;
const ff = spawn(
  'ffmpeg',
  [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    '-framerate',
    fps,
    '-i',
    '-',
    '-vf',
    `fade=in:st=0:d=0.8,fade=out:st=${(dur - 1.2).toFixed(2)}:d=1.2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
  ].concat([
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    process.env.CRF ?? 20,
    '-maxrate',
    '60M',
    '-bufsize',
    '120M',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-movflags',
    '+faststart',
    out,
  ]),
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
ff.on('error', e => {
  console.error('ffmpeg: ' + e.message);
  process.exit(1);
});
let n = 0,
  late = 0;
const t0 = Date.now();
for (let i = a; i <= z; i++) {
  await p.evaluate(i => app.film.start(i), i);
  for (let k = 0, m = Math.round(D[i] * fps); k < m; k++, n++) {
    late += await p.evaluate((i, t, dt) => app.film.frame(i, t, dt), i, k / fps, 1 / fps);
    // the clip's scale is what makes this a full-size picture; without it Chrome hands back 1920 wide
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 96,
      optimizeForSpeed: true,
      clip: { x: 0, y: 0, width: 1920, height: 1080, scale: w / 1920 },
    });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await once(ff.stdin, 'drain');
  }
  console.log(`shot ${i}: ${n}/${total} frames, ${((Date.now() - t0) / 1000 / n).toFixed(2)} s each, ${late} waited too long for map tiles`);
}
ff.stdin.end();
const [code] = await once(ff, 'close');
for (const l of new Set(p.logs)) console.warn(l);
b.kill();
process.exit(code);
