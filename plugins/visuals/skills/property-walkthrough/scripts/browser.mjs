// Chrome with the real graphics card, also from inside WSL. Needs: npm i -D playwright-core, and npx playwright-core install chromium
//   node browser.mjs URL OUTDIR VIEWS.json      stills. VIEWS.json: { "sofa": [x, y, z,  tx, ty, tz,  fov], ... } go to app.shot(),
//                                               { "top": 100 } goes to app.plan(100), pixels per metre, for plan.py overlay
// CHROME=/path/to/chrome uses another browser. GPU=NVIDIA picks the card by name inside WSL.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const wsl = fs.existsSync('/proc/version') && /microsoft/i.test(fs.readFileSync('/proc/version', 'utf8'));
/** opens the page, waits for window.app.ready, and collects errors in logs */
export async function open(url, { width = 1600, height = 900, scale = 1, init } = {}) {
  const b = await chromium.launch({
    ...(process.env.CHROME && { executablePath: process.env.CHROME }),
    // in WSL only a real window gets the graphics card (through Mesa's d3d12 driver), so it opens far to the left of the screen
    ...(wsl
      ? {
          headless: false,
          args: ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu', '--window-position=-3000,0'],
          env: { ...process.env, GALLIUM_DRIVER: 'd3d12', MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.GPU ?? 'NVIDIA' },
        }
      : { args: ['--ignore-gpu-blocklist'] }),
  });
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: scale }),
    logs = [];
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text().slice(0, 1500)));
  p.on('pageerror', (e) => logs.push('page error: ' + String(e.stack ?? e).slice(0, 1500)));
  if (init) await p.addInitScript(init);
  const broken = new Promise((_, no) => {
    p.on('pageerror', no);
    p.on('response', (r) => r.status() >= 500 && no(new Error(r.status() + ' ' + r.url())));
  });
  await p.goto(url);
  await Promise.race([p.waitForFunction('window.app?.ready', null, { timeout: 240000 }), broken]).catch(async (e) => {
    await b.close();
    throw new Error('the app did not start: ' + e.message + '\n' + logs.join('\n'));
  });
  broken.catch(() => {}); // later errors are only collected
  const card = await p.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2'),
      x = g?.getExtension('WEBGL_debug_renderer_info');
    return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'no WebGL2';
  });
  if (/swiftshader|llvmpipe|basic render|no WebGL2/i.test(card)) console.warn('SLOW SOFTWARE RENDERER, timings mean nothing: ' + card);
  return { b, p, logs, card };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [url, out, views] = process.argv.slice(2),
    { b, p, logs, card } = await open(url);
  console.log(card);
  fs.mkdirSync(out, { recursive: true });
  await p.evaluate(() => app.finish?.()); // light first
  for (const [name, v] of Object.entries(JSON.parse(fs.readFileSync(views, 'utf8'))))
    fs.writeFileSync(
      out + '/' + name + '.png',
      Buffer.from((await p.evaluate((a) => (a.length ? app.shot(...a) : app.plan(a)), v)).split(',')[1], 'base64'),
    );
  if (logs.length) console.log(logs.join('\n'));
  await b.close();
}
