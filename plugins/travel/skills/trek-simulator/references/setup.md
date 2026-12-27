# Setup and trouble

## What is needed

| | |
| --- | --- |
| Computer | A desktop or laptop with a real graphics card for the app. Tested on an RTX 5070 Ti only, at 60 to 100 frames per second in 1600 x 900; expect less on small cards. The build uses the processor (tested with 16 threads and 23 GB of memory) and 3 to 6 GB of disk per trek |
| `uv` | Runs the Python tools and installs what they need. `curl -LsSf https://astral.sh/uv/install.sh | sh` or `winget install astral-sh.uv` |
| Node 20 or newer | App, checks and pictures |
| Chrome or Edge | Pictures and film. The app itself runs in any browser with WebGL 2 |
| `ffmpeg` | Film only |

Downloads need no account and no key.

## Environment variables

| Name | Does |
| --- | --- |
| `PORT` | Port of `npm start`, default 4321, and of `tools/drive.mjs`, default 7788 |
| `WORKERS` | Processes the build uses, default all cores but two, 14 at most. Fewer when memory is short |
| `MAP_URL` | Where the picture and film tools find the running app, default `http://localhost:4321` |
| `CHROME` | Path to another browser |
| `WIN_NODE` | WSL only: path to `node.exe` |
| `OVERPASS_URL` | Another OpenStreetMap server |
| `CRF` | Film quality for ffmpeg, default 20, lower is better |

## Windows with WSL

Browsers inside WSL draw with the processor: one frame takes seconds, and pictures come out wrong. `tools/chrome.mjs` therefore starts the Windows browser through `node.exe` and talks to it over a pipe, without opening a port. It needs Node for Windows in `C:\Program Files\nodejs` (or `WIN_NODE`).

Keep the project on the Linux disk, not under `/mnt/c`: thousands of small files are ten times slower there. Don't build in `/tmp` when that is a memory disk, because downloads reach several GB.

## Trouble

| Sign | Cause and fix |
| --- | --- |
| `Overpass gave no answer` or long waits with 504 | Server overloaded. Run the same command again later, or set `OVERPASS_URL` (`data-sources.md`) |
| A step breaks off | Run `npm run data` again. Finished steps and downloads are kept. `uv run tools/build.py tiles` finishes one step, `uv run tools/build.py tiles --redo` makes all its files again |
| `A worker process was killed` | Memory ran out. Close other programs or use fewer processes: `WORKERS=4 npm run data`. Don't build two treks at once |
| `a point lies 400 m from the nearest path` | The place is mapped elsewhere, or the path isn't on OpenStreetMap. Look it up with `find`, or use a GPX track |
| Leg is far too long | The route took a road around. Add `via` points |
| `... % of this crossing runs over land` | Add `via` points on the water for the boat |
| App stays on the loading screen | Open the browser console. `document.body.dataset.err` holds the message. A shader error names the line |
| Black or empty terrain after editing a shader | A `//` comment in front of code on the same line. Shaders here have one statement per line for that reason |
| `Slow software renderer` | The browser has no graphics card. Set `CHROME`, or see WSL above |
| Few frames per second | Another program uses the graphics card, or the window is very large (the app draws at most 4.2 million pixels; lower that number in `src/main.js` for a small card). `max_trees` helps in dense forest |
| Pictures differ from the browser | The tools take what `MAP_URL` serves. After changing `src/`, restart `npm start` (it builds again) or point `MAP_URL` at `npm run dev` |
