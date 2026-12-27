// Runs JavaScript in a page of ANY browser on this computer, for example Chrome on Windows while you work inside WSL.
//   node remote.mjs [PORT=5400] [APP=http://127.0.0.1:5173] [SAVEDIR=.]
//   open http://localhost:5400/ in that browser, then:
//   curl -s --data-binary @test.js 'http://127.0.0.1:5400/__run?t=60000'     -> {"v": result} or {"e": error}. test.js is a function body; it may await and return
// In the page: await fetch('/__save/name.png', { method: 'POST', body: blob }) writes SAVEDIR/name.png
// window.__slow lists WebGL calls that took over 25 ms, window.__long the browser's long tasks.
// ?salt in the address makes every shader new to the browser and the driver: the real time of a first visit.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [port = 5400, app = 'http://127.0.0.1:5173', dir = '.'] = process.argv.slice(2),
  queue = [],
  results = new Map();
let waiting = null,
  id = 0;

function inPage() {
  const P = WebGL2RenderingContext.prototype;
  if (new URLSearchParams(location.search).has('salt')) {
    const f = P.shaderSource,
      k = 1e6 + Math.floor(Math.random() * 1e8);
    P.shaderSource = function (s, t) {
      const test =
        this.getShaderParameter(s, this.SHADER_TYPE) === this.VERTEX_SHADER
          ? 'if (gl_VertexID == -' + k + ') { gl_Position = vec4(0.); return; }'
          : 'if (gl_FragCoord.x < -' + k + '.) discard;';
      return f.call(
        this,
        s,
        t.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, (m) => m + test),
      );
    };
  }
  window.__slow = [];
  window.__long = [];
  window.__err = [];
  for (const k of Object.getOwnPropertyNames(P)) {
    const d = Object.getOwnPropertyDescriptor(P, k),
      f = d.value;
    if (typeof f !== 'function') continue;
    P[k] = function (...a) {
      const t = performance.now(),
        r = f.apply(this, a),
        ms = performance.now() - t;
      if (ms > 25) window.__slow.push([Math.round(t), k, Math.round(ms)]);
      return r;
    };
  }
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({
    type: 'longtask',
    buffered: true,
  });
  addEventListener('error', (e) => window.__err.push(String(e.message).slice(0, 300)));
  (async () => {
    for (;;)
      try {
        const r = await fetch('/__next');
        if (r.status !== 200) continue;
        const { id, js } = await r.json();
        let o;
        try {
          o = { v: await (0, eval)('(async () => {' + js + '\n})()') };
        } catch (e) {
          o = { e: String(e.stack || e).slice(0, 1500) };
        }
        await fetch('/__res?id=' + id, { method: 'POST', body: JSON.stringify(o) });
      } catch {
        await new Promise((q) => setTimeout(q, 400));
      }
  })();
}
const body = async (q) => {
  const c = [];
  for await (const x of q) c.push(x);
  return Buffer.concat(c);
};

http
  .createServer(async (q, a) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/__next') {
      if (queue.length) return a.end(JSON.stringify(queue.shift()));
      waiting?.writeHead(204).end();
      waiting = a;
      setTimeout(() => {
        if (waiting === a) {
          waiting = null;
          a.writeHead(204).end();
        }
      }, 20000);
      return;
    }
    if (u.pathname === '/__res') {
      results.get(u.searchParams.get('id'))?.((await body(q)).toString());
      return a.end();
    }
    if (u.pathname === '/__run') {
      if (q.headers.origin) return a.writeHead(403).end(); // only from the command line, not from some web page
      const job = { id: String(++id), js: (await body(q)).toString() },
        t = setTimeout(() => done('{"e":"timeout: is the page open?"}'), +(u.searchParams.get('t') || 300000));
      const done = (r) => {
        clearTimeout(t);
        results.delete(job.id);
        a.end(r);
      };
      results.set(job.id, done);
      if (waiting) {
        waiting.end(JSON.stringify(job));
        waiting = null;
      } else queue.push(job);
      return;
    }
    if (u.pathname.startsWith('/__save/') && q.method === 'POST') {
      const f = path.join(dir, path.basename(u.pathname));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(f, await body(q));
      console.log('saved', f);
      return a.end('ok');
    }
    try {
      // everything else comes from the app's own server
      const r = await fetch(app + q.url, { headers: { accept: q.headers.accept ?? '*/*' } }),
        type = r.headers.get('content-type') ?? 'application/octet-stream';
      let b = Buffer.from(await r.arrayBuffer());
      if (type.includes('text/html')) b = b.toString().replace('<head>', () => '<head><script>(' + inPage + ')()</script>');
      a.writeHead(r.status, { 'content-type': type, 'cache-control': 'no-store' }).end(b);
    } catch (e) {
      a.writeHead(502).end(String(e));
    }
  })
  .listen(+port, '127.0.0.1', () => console.log('http://localhost:' + port + ' shows ' + app));
