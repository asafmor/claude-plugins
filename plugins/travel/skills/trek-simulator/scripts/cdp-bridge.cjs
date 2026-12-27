// Runs under Windows node.exe: starts the Windows browser with a control pipe and relays it over stdio, so WSL needs no open port.
const { spawn } = require('child_process'),
  fs = require('fs'),
  path = require('path'),
  os = require('os');
const [size = '1920,1080', wish, ...flags] = process.argv.slice(2);
const dirs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
const exe = [
  wish,
  ...dirs.map(d => path.join(d, 'Google/Chrome/Application/chrome.exe')),
  ...dirs.map(d => path.join(d, 'Microsoft/Edge/Application/msedge.exe')),
].find(f => f && fs.existsSync(f));
if (!exe) {
  console.error('No Chrome or Edge found on Windows. Set CHROME to the full path of the browser.');
  process.exit(1);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trek-sim-'));
const c = spawn(
  exe,
  [
    '--headless=new',
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=' + dir,
    '--window-size=' + size,
    '--hide-scrollbars',
    '--mute-audio',
    ...flags,
    'about:blank',
  ],
  {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  },
);
process.stdin.pipe(c.stdio[3]);
c.stdio[4].pipe(process.stdout);
const end = () => {
  try {
    c.kill();
  } catch {}
  setTimeout(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
    process.exit(0);
  }, 700);
};
process.stdin.on('end', end);
process.stdin.on('close', end);
c.on('exit', end);
