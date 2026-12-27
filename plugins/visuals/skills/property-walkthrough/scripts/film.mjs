// Films the running app frame by frame. The page's clock stands still until a frame is saved, so the film is smooth however slow the computer is.
//   node film.mjs URL OUTDIR SCENES.mjs [scene,scene]     EVERY=15 saves only every 15th frame: a draft to look at as a contact sheet
//   node film.mjs join OUT.mp4 OUTDIR scene scene ...     cross-fades the scenes into one film (ffmpeg)
// SCENES.mjs exports { scenes: { name: async (f) => { ... } } }; see example/scenes.mjs. f has:
//   run(sec, fn?)       film; fn(0..1) is awaited before each frame
//   skip(sec)           let time pass without filming (after a change of mode, so that things settle)
//   js(fn, arg)         run code in the page        p   the Playwright page
//   to(x, y) click(sel) drag(x, y, sec) hide()      a visible mouse pointer that really works the interface
//   say(text)           caption, '' removes it
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const FPS = 60,
  FADE = 0.4,
  [mode, dirOut, third, only] = process.argv.slice(2);

function join(out, dir, names) {
  // the long way round through gbrp: ffmpeg's fast path from full-range JPEG to video colours makes the picture visibly darker
  const fine = 'flags=accurate_rnd+full_chroma_int+full_chroma_inp',
    colour = 'scale=' + fine + ',format=gbrp,scale=out_range=tv:out_color_matrix=bt709:' + fine + ',format=yuv420p,setsar=1,settb=1/' + FPS,
    len = names.map((n) => fs.readdirSync(dir + '/' + n).length / FPS);
  let graph = names.map((_, i) => '[' + i + ':v]' + colour + '[v' + i + ']').join(';'),
    last = 'v0',
    t = len[0];
  for (let i = 1; i < names.length; i++) {
    graph += ';[' + last + '][v' + i + ']xfade=transition=fade:duration=' + FADE + ':offset=' + (t - FADE).toFixed(4) + '[x' + i + ']';
    last = 'x' + i;
    t += len[i] - FADE;
  }
  graph += ';[' + last + ']fade=t=in:d=0.4,fade=t=out:st=' + (t - 0.5).toFixed(3) + ':d=0.5[o]';
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      ...names.flatMap((n) => ['-framerate', FPS, '-i', dir + '/' + n + '/f_%05d.jpg']),
      '-filter_complex',
      graph,
      '-map',
      '[o]',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '17',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-movflags',
      '+faststart',
      out,
    ].map(String),
    { stdio: 'inherit' },
  );
  console.log(out, t.toFixed(1) + ' s');
}

/** runs in the page before anything else: a clock that only moves when told to */
function clock() {
  const real = {
      now: performance.now.bind(performance),
      raf: requestAnimationFrame.bind(window),
      set: setTimeout.bind(window),
      clear: clearTimeout.bind(window),
    },
    V = (window.__clock = { on: false, t: 0, frames: [], timers: new Map() });
  let id = 1e9;
  performance.now = () => (V.on ? V.t : real.now());
  window.requestAnimationFrame = (f) => (V.on ? (V.frames.push(f), ++id) : real.raf(f));
  window.setTimeout = (f, ms = 0, ...a) => {
    if (!V.on) return real.set(f, ms, ...a);
    V.timers.set(++id, [V.t + (+ms || 0), () => f(...a)]);
    return id;
  };
  window.clearTimeout = (i) => {
    V.timers.delete(i) || real.clear(i);
  };
  V.start = () => {
    V.t = real.now();
    V.on = true;
  };
  V.step = async (ms) => {
    const end = V.t + ms;
    for (;;) {
      let next = null;
      for (const e of V.timers) if (e[1][0] <= end && (!next || e[1][0] < next[1][0])) next = e;
      if (!next) break;
      V.timers.delete(next[0]);
      V.t = Math.max(V.t, next[1][0]);
      next[1][1]();
      await 0;
    }
    V.t = end;
    for (const f of V.frames.splice(0)) f(V.t);
    for (const a of document.getAnimations()) {
      if (a.__t === undefined) {
        a.pause();
        a.__t = 0;
      }
      a.__t += ms;
      const stop = a.effect.getComputedTiming().endTime;
      if (a.__t >= stop) a.finish();
      else a.currentTime = a.__t;
    } // CSS animations have their own clock
  };
}

async function film(url, out, file) {
  const { open } = await import('./browser.mjs'),
    { b, p, logs, card } = await open(url, { width: 1536, height: 864, scale: 1.25, init: clock }),
    every = +(process.env.EVERY || 1); // 1536 x 864 at 1.25 is 1920 x 1080 with an interface that stays readable in a small player
  console.log(card);
  await p.evaluate(() => app.finish?.()); // light first: its calculation needs real time, not the film's
  await p.addStyleTag({
    content:
      '#f-cur{position:fixed;left:-4px;top:-2px;width:30px;z-index:9999;pointer-events:none;opacity:0;filter:drop-shadow(0 2px 3px #0006)}#f-rip{position:fixed;width:44px;height:44px;margin:-22px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1px #0005;z-index:9998;pointer-events:none;opacity:0}#f-cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:9997;pointer-events:none;padding:12px 24px;border-radius:12px;background:#1d2220;color:#fff;font:500 25px/1.2 Georgia,serif;white-space:nowrap;opacity:0}',
  });
  await p.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="f-rip"></div><div id="f-cap"></div><svg id="f-cur" viewBox="0 0 24 24"><path d="M4 2.5v17l4.6-4.3 2.9 6.6 3-1.3-2.9-6.5 6.3-.4z" fill="#fff" stroke="#1d2220" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    );
    __clock.start();
  });
  let dir,
    n,
    cur = [900, 700],
    shown = 0,
    ripple = 9,
    at = [0, 0],
    text = '',
    want = 0,
    cap = 0;
  const js = (fn, a) => p.evaluate(fn, a),
    ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  async function frame() {
    ripple += 1 / FPS;
    cap = Math.min(1, Math.max(0, cap + (want ? 1 : -1) / FPS / 0.35));
    await js(
      async ([ms, c, shown, r, at, cap, text]) => {
        const $ = (i) => document.getElementById('f-' + i).style,
          q = Math.min(1, r / 0.4);
        $('cur').transform = 'translate(' + c[0] + 'px,' + c[1] + 'px)';
        $('cur').opacity = shown;
        Object.assign($('rip'), { left: at[0] + 'px', top: at[1] + 'px', opacity: 1 - q, transform: 'scale(' + (0.35 + q * 0.9) + ')' });
        $('cap').opacity = cap * cap * (3 - 2 * cap);
        document.getElementById('f-cap').textContent = text;
        await __clock.step(ms);
      },
      [1000 / FPS, cur, shown, ripple, at, cap, text],
    );
    if (n++ % every === 0)
      await p.screenshot({ path: dir + '/f_' + String(Math.floor((n - 1) / every)).padStart(5, '0') + '.jpg', type: 'jpeg', quality: 93 });
  }
  const f = {
    p,
    js,
    async run(sec, fn) {
      const k = Math.round(sec * FPS);
      for (let i = 1; i <= k; i++) {
        await fn?.(i / k);
        await frame();
      }
    },
    async skip(sec) {
      for (let i = 0; i < sec * 30; i++) await js(() => __clock.step(33));
    },
    say(t) {
      want = t ? 1 : 0;
      if (t) text = t;
    },
    async to(x, y, sec) {
      const a = cur;
      shown = 1;
      await f.run(sec ?? Math.min(0.9, 0.3 + Math.hypot(x - a[0], y - a[1]) / 1900), async (t) => {
        const e = ease(t);
        cur = [a[0] + (x - a[0]) * e, a[1] + (y - a[1]) * e];
        await p.mouse.move(...cur);
      });
    },
    async click(sel) {
      if (sel) {
        const q = await p.locator(sel).boundingBox();
        await f.to(q.x + q.width / 2, q.y + q.height / 2);
      }
      ripple = 0;
      at = cur;
      await p.mouse.down();
      await f.run(0.07);
      await p.mouse.up();
      await f.run(0.05);
    },
    async drag(x, y, sec) {
      await p.mouse.down();
      await f.to(x, y, sec);
      await p.mouse.up();
    },
    hide() {
      shown = 0;
    },
  };
  const { scenes } = await import(pathToFileURL(file));
  for (const [name, scene] of Object.entries(scenes)) {
    if (only && !only.split(',').includes(name)) continue;
    dir = out + '/' + name;
    n = 0;
    cap = want = shown = 0;
    ripple = 9;
    text = '';
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await scene(f);
    console.log(name, (n / FPS).toFixed(1) + ' s');
  }
  if (logs.length) console.log(logs.join('\n'));
  await b.close();
}

if (mode === 'join') join(dirOut, third, process.argv.slice(5));
else await film(mode, dirOut, third);
