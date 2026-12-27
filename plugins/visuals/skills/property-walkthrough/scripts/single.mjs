// A finished build -> one HTML file that opens with a double click, without server or internet.
//   node single.mjs DIST OUT.html
// The app must ask for its files through:  const at = (path) => globalThis.__FILES?.[path] || path;
// Works for one script, one optional stylesheet and any other files. fetch() and image loading accept the data: addresses; fetch() of a file next to a file:// page does not work, hence all this.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const [dist, out] = process.argv.slice(2),
  files = {};
const TYPE = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};
let html = readFileSync(join(dist, 'index.html'), 'utf8');
const put = (re, f) => {
    if (!re.test(html)) throw new Error('not found in index.html: ' + re);
    html = html.replace(re, f);
  },
  used = new Set(['index.html']),
  read = (p) => {
    used.add(p);
    return readFileSync(join(dist, p), 'utf8');
  };
if (/<link rel="stylesheet"/.test(html)) put(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/, (_, p) => '<style>' + read(p) + '</style>');
let js;
put(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/, (_, p) => {
  js = read(p).replaceAll('</script', '<\\/script');
  return '';
});
for (const e of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  const p = join(e.parentPath, e.name),
    k = relative(dist, p).split(sep).join('/');
  if (e.isFile() && !used.has(k)) files[k] = 'data:' + (TYPE[extname(k)] ?? 'application/octet-stream') + ';base64,' + readFileSync(p, 'base64');
}
put(/<\/body>/, () => '<script>globalThis.__FILES = ' + JSON.stringify(files) + '</script><script type="module">' + js + '</script></body>');
writeFileSync(out, html);
console.log(Object.keys(files).length, 'files,', (html.length / 1e6).toFixed(1), 'MB');
