import puppeteer from 'puppeteer-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const FLAGS = [
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--force-device-scale-factor=1',
];
const wsl = () => fs.existsSync('/mnt/c/Windows') && /microsoft/i.test(fs.readFileSync('/proc/version', 'utf8'));

/** Headless Chrome with the real graphics card. CHROME names another browser; inside WSL it is the Windows one, because Linux browsers there only get a slow software renderer. */
export async function launch(w = 1920, h = 1080) {
  if (!wsl() || process.env.CHROME?.startsWith('/')) {
    const b = await puppeteer.launch({
      ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
      headless: true,
      defaultViewport: { width: w, height: h },
      args: [...FLAGS, `--window-size=${w},${h}`],
    });
    b.kill = () => b.close();
    return b;
  }
  const js = execFileSync('wslpath', ['-w', fileURLToPath(new URL('./cdp-bridge.cjs', import.meta.url))])
    .toString()
    .trim();
  const node = process.env.WIN_NODE ?? '/mnt/c/Program Files/nodejs/node.exe';
  if (!fs.existsSync(node))
    throw new Error('Node.js for Windows is needed to reach the Windows browser from WSL: install it, or set WIN_NODE to node.exe');
  const p = spawn(node, [js, w + ',' + h, process.env.CHROME ?? '', ...FLAGS], { stdio: ['pipe', 'pipe', 'inherit'], cwd: '/mnt/c' });
  const tr = { send: m => p.stdin.write(m + '\0'), close: () => p.stdin.end() };
  let parts = [];
  p.stdout.on('data', d => {
    let i;
    while ((i = d.indexOf(0)) >= 0) {
      parts.push(d.subarray(0, i));
      d = d.subarray(i + 1);
      const m = Buffer.concat(parts).toString();
      parts = [];
      setImmediate(() => tr.onmessage?.(m));
    }
    if (d.length) parts.push(d);
  });
  p.on('exit', () => tr.onclose?.());
  const b = await puppeteer.connect({ transport: tr, defaultViewport: { width: w, height: h } });
  b.kill = () => p.stdin.end();
  return b;
}

/** open the map and wait until it can draw */
export async function open(b, url, wait = 240000) {
  const p = (await b.pages())[0] ?? (await b.newPage()),
    logs = [];
  p.on('console', m => ['error', 'warn'].includes(m.type()) && logs.push('[' + m.type() + '] ' + m.text().slice(0, 1500)));
  p.on('pageerror', e => logs.push('[page] ' + String(e.stack ?? e).slice(0, 1500)));
  p.logs = logs;
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction('window.app?.ready || document.body.dataset.err', { timeout: wait });
  const err = await p.evaluate(() => document.body.dataset.err);
  if (err) throw new Error('the map did not start: ' + err + '\n' + logs.join('\n'));
  const gpu = await p.evaluate(() => {
    const g = app.renderer.getContext(),
      x = g.getExtension('WEBGL_debug_renderer_info');
    return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?';
  });
  if (/swiftshader|llvmpipe|basic render/i.test(gpu))
    console.warn('Slow software renderer: ' + gpu + '. Set CHROME to a browser that can use the graphics card.');
  return p;
}
export const URL_ = process.env.MAP_URL ?? 'http://localhost:4321';
