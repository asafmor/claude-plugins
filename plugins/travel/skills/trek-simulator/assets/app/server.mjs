// npm start: builds the app once, serves it on this machine only, opens the browser. Works offline.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url)),
  dist = path.join(root, 'dist'),
  pub = path.join(root, 'public'),
  port = +(process.env.PORT || 4321),
  url = 'http://localhost:' + port;
const newest = d => Math.max(...fs.readdirSync(d).map(f => fs.statSync(path.join(d, f)).mtimeMs)),
  built = path.join(dist, 'index.html');
if (!fs.existsSync(path.join(pub, 'data/tiles.json')) || !fs.existsSync(path.join(pub, 'data/tiles'))) {
  console.error('Map data is missing in public/data. Build it first: npm run data');
  process.exit(1);
}
if (
  !fs.existsSync(built) ||
  fs.statSync(built).mtimeMs < Math.max(newest(path.join(root, 'src')), fs.statSync(path.join(root, 'index.html')).mtimeMs)
)
  execSync('npx vite build', { cwd: root, stdio: 'inherit' });
const type = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const srv = http.createServer((q, r) => {
  let p;
  try {
    p = decodeURIComponent(q.url.split('?')[0]);
  } catch {
    r.writeHead(400).end();
    return;
  }
  if (p === '/') p = '/index.html';
  for (const base of [dist, pub]) {
    const f = path.join(base, p);
    if (!f.startsWith(base + path.sep)) break;
    const s = fs.statSync(f, { throwIfNoEntry: false });
    if (!s?.isFile()) continue;
    const tag = '"' + s.size.toString(36) + '-' + Math.round(s.mtimeMs).toString(36) + '"',
      h = { 'Content-Type': type[path.extname(f)] || 'application/octet-stream', ETag: tag, 'Cache-Control': 'no-cache' };
    if (q.headers['if-none-match'] === tag) {
      r.writeHead(304, h).end();
      return;
    }
    r.writeHead(200, { ...h, 'Content-Length': s.size });
    if (q.method === 'HEAD') r.end();
    else
      fs.createReadStream(f)
        .on('error', () => r.destroy())
        .pipe(r);
    return;
  }
  r.writeHead(404).end('Not found');
});
srv.on('error', e => {
  console.error(
    e.code === 'EADDRINUSE' ? 'Port ' + port + ' is taken. The map may already be running at ' + url + '. Otherwise: PORT=4400 npm start' : e.message,
  );
  process.exit(1);
});
srv.listen(port, '127.0.0.1', () => {
  console.log('The trek is at ' + url + '   (Ctrl+C stops it)');
  if (process.argv.includes('--no-open')) return;
  const wsl = fs.existsSync('/proc/sys/fs/binfmt_misc/WSLInterop') || !!process.env.WSL_DISTRO_NAME,
    [c, a] = wsl
      ? ['cmd.exe', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '', url]]
          : ['xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', cwd: wsl && fs.existsSync('/mnt/c') ? '/mnt/c' : root }).on('error', () => {});
});
