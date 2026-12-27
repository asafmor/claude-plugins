/**
 * Keeps one page open and does what it is told, for a quick look-and-change loop: node tools/drive.mjs [width] [height], then
 *   curl -s localhost:7788 -d '{"goto":"http://localhost:5173"}'
 *   curl -s localhost:7788 -d '{"js":"app.seek(1900,\\"follow\\"); await app.settle(); return app.fps", "shot":"shots/a.jpg"}'
 * Keys: goto, js (its return value comes back as v), shot, clip, size [w,h], mouse [{move,down,up,click,wheel,key,kdown,kup,wait}], quit. The answer also carries what the page logged.
 */
import http from 'node:http';
import { launch } from './chrome.mjs';
const [W = 1920, H = 1080] = process.argv.slice(2).map(Number),
  port = +(process.env.PORT || 7788),
  b = await launch(W, H);
let page,
  logs = [];
async function open(url) {
  page ??= (await b.pages())[0];
  page.removeAllListeners('console');
  page.removeAllListeners('pageerror');
  logs = [];
  page.on('console', m => logs.push('[' + m.type() + '] ' + m.text().slice(0, 1500)));
  page.on('pageerror', e => logs.push('[pageerror] ' + String(e.stack || e).slice(0, 1500)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
http
  .createServer(async (q, r) => {
    if (q.headers.origin) return r.writeHead(403).end(); // a web page in some browser, not curl
    let s = '';
    for await (const c of q) s += c;
    const out = {};
    try {
      const a = JSON.parse(s || '{}');
      if (a.quit) {
        r.end('{}');
        b.kill();
        setTimeout(() => process.exit(0), 1500);
        return;
      }
      if (a.goto) await open(a.goto);
      if (a.size) await page.setViewport({ width: a.size[0], height: a.size[1] });
      for (const m of a.mouse || []) {
        if (m.move) await page.mouse.move(...m.move, { steps: m.steps || 1 });
        if (m.down) await page.mouse.down({ button: m.down });
        if (m.up) await page.mouse.up({ button: m.up });
        if (m.click) await page.mouse.click(...m.click);
        if (m.wheel) await page.mouse.wheel({ deltaY: m.wheel });
        if (m.key) await page.keyboard.press(m.key);
        if (m.kdown) await page.keyboard.down(m.kdown);
        if (m.kup) await page.keyboard.up(m.kup);
        if (m.wait) await new Promise(f => setTimeout(f, m.wait));
      }
      if (a.js) out.v = await page.evaluate('(async()=>{' + a.js + '})()');
      if (a.shot)
        await page.screenshot({
          path: a.shot,
          type: a.shot.endsWith('png') ? 'png' : 'jpeg',
          ...(a.shot.endsWith('png') ? {} : { quality: 90 }),
          ...(a.clip ? { clip: a.clip } : {}),
        });
    } catch (e) {
      out.err = String(e.stack || e).slice(0, 1200);
    }
    const c = new Map();
    for (const l of logs.splice(0)) if (!/vite\]/.test(l)) c.set(l, (c.get(l) || 0) + 1);
    out.logs = [...c].slice(0, 12).map(([l, n]) => (n > 1 ? n + 'x ' : '') + l);
    r.end(JSON.stringify(out));
  })
  .listen(port, '127.0.0.1', () => console.log('ready on ' + port));
