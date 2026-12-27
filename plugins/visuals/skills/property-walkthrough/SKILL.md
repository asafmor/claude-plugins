---
name: property-walkthrough
description: Turn a floor plan, brochure or sales documents of a flat, house, office or shop into a 3D walkthrough in the browser that looks like a professional render - walk through it, see it from above with cut-away walls like in The Sims, follow residents, try furniture designs, change finishes and time of day, and take stills or film a demo video. Built with Three.js and Blender as code. Use this whenever someone wants to see, furnish, sell, rent or redesign a property in 3D, asks for a virtual tour, dollhouse view, floor plan to 3D, home staging, interior visualisation or a layout check, or has such an app that sparkles, looks bleached, leaks light, runs slowly in Chrome on Windows, or puts chairs in silly places.
---

# property-walkthrough

How to build a walkthrough of a real property from its documents. This comes from one long project (a small flat, seven furniture designs, a finished app and a film) and from everything its owner sent back. It is experience and worked examples, not a framework: each property needs its own code, and you will write most of it.

You get three things here: the order of work that avoids doing things twice, references to read when you reach a subject, and small tested scripts for the parts that are the same every time. `scripts/example/` is a complete miniature (an L-shaped flat with three rooms, light traced on the graphics card, walking, cutaway) that you can run, read and take apart.

## Rules that cost the most when broken

1. **The documents win.** Measure the plan, read every page, and keep a list: what is printed, what is measured, what is assumed. Tell the user about contradictions, do not settle them yourself. Ask whether the furniture is already bought: if so, you may move it but never resize or replace it.
2. **Plan as data, one coordinate system.** Walls, openings and rooms live in one small file in metres. Geometry, light, collisions, cutaway and camera paths all read it.
3. **Light makes it look real, more than models or textures.** Plan for it from the start, and never show unfinished light: hold the old picture until the new one is clean.
4. **Look, with your own eyes, all the time.** Most bad faults were in plain view in a picture nobody had opened: a sofa back in front of the seat, a jar half over the sink, a chair staring at a wall. Render, open the picture, crop, compare. Numbers come second.
5. **Test in the user's real browser on the user's real graphics driver.** Chrome on Windows (Direct3D 11) needs 1 to 8 seconds to build a large shader the first time. Tests inside WSL did not show that at all.
6. **Be honest at the end.** Say what was assumed, what was not tested, and which part is still weakest.

## Before you start

Ask, in one go: who will look at this and on what device; which documents are binding; is the furniture bought or free; which rooms and which views matter; one design or several; must people edit things live; one file to send around, or a web page; is a film wanted. The answers to "live editing" and "what device" decide the light and most of the work.

Then set the level with the user. A single still, a static tour and an editable Sims-like app differ by a factor of ten in work.

## Order of work

Each step ends with something you looked at. Shapes and layout before light, because light is calculated for one exact arrangement.

1. **Read the sources.** All pages as pictures, all text, all embedded images. Make the table of facts and assumptions. → `references/sources.md`, `scripts/plan.py`
2. **Plan as data, then the bare shell.** Lay the plan over a straight top view: every wall and window must coincide. → `references/building.md`, `scripts/example/src/plan.js`, `plan.py overlay`
3. **A thin line through everything.** One room, a grey sofa, real light, walking, in the user's browser. Performance surprises show up here, where they are cheap.
4. **Furniture and fixed fittings.** Look at a sheet of every piece before it enters the app. → `references/furniture.md`, `scripts/furniture.py`, `scripts/assets.py`
5. **Layout.** Check with numbers, then look from above and from the door. → `references/layout.md`, `scripts/layout.mjs`
6. **Light and surfaces.** → `references/light.md`, `references/look.md`
7. **Moving around.** Walk, follow, overview, sitting, residents. → `references/moving.md`
8. **Interface and editor**, only as much as was asked. → `references/app.md`
9. **Speed**, measured in the real browser with cold caches. → `references/speed.md`
10. **Two full rounds of criticism** by a fresh subagent that has never seen the project. Fix, and repeat. → `references/testing.md`
11. **Final light, stills, film, single file.** Only now, because each depends on everything before. → `references/film.md`, `references/app.md`

## References

| File | Read it when |
|---|---|
| `references/sources.md` | you have PDFs, brochures, contracts or photos and need true dimensions |
| `references/building.md` | you build walls, windows, doors, cutaway, or the view outside |
| `references/furniture.md` | you model, download, recolour or pack furniture |
| `references/layout.md` | you place furniture, or someone says the layout is strange |
| `references/light.md` | you choose how to light it, or light leaks, sparkles, or is slow to change |
| `references/look.md` | it looks flat, bleached, beige, plastic or glittery |
| `references/speed.md` | it stutters, loads slowly, or freezes on first use |
| `references/moving.md` | you make cameras, collisions, path finding, people, sitting |
| `references/app.md` | you make the interface, the editor, saving, quality settings, or the single file |
| `references/testing.md` | you verify anything. Contains the symptom table and the critic prompt |
| `references/film.md` | someone wants stills or a video of the app |

## Scripts

Copy what you need into the project (`tools/`), and change it there. The `.mjs` files that open a browser need `npm i -D playwright-core` and `npx playwright-core install chromium`. The Python ones run with `uv run` and fetch what they need.

| Script | What it does |
|---|---|
| `plan.py` | PDF pages, embedded pictures and crops; exact corners from a drawn plan, wall edges from a picture of one, in metres; the plan laid over your model |
| `assets.py` | finds and downloads CC0 textures, models and skies from Poly Haven, with a credits file |
| `furniture.py` | Blender as a Python module: shapes, upholstery, pillows and duvets by cloth simulation, export, a check for faults (flipped faces, missing feet, back in front), and a rendered sheet |
| `layout.mjs` | overlaps, furniture in walls, width of walking routes, legroom, chairs that cannot slide back, seats facing a wall, and a drawing |
| `browser.mjs` | opens the app with the real graphics card, also inside WSL, and takes stills from a list of views |
| `remote.mjs` | runs test code in any browser on the machine, such as Chrome on Windows from WSL. Finds slow shaders, simulates a first visit, saves files from the page |
| `frames.py` | contact sheets, contrast times five, and scans for sparkling pixels and flashing frames |
| `film.mjs` | films the running app frame by frame with a visible pointer and captions, then joins the scenes |
| `single.mjs` | the build as one HTML file that opens with a double click |
| `example/` | the miniature app. `npm install && npm run dev`. It starts with plain stand-ins; with `uv run ../furniture.py build public/furniture` and `uv run ../assets.py get public t:oak_veneer_01:1k` it uses real pieces and a real floor |

The scripts expect a few things on `window.app`: `ready` (true at the first good picture), `finish()` (complete the light), `shot(x, y, z, tx, ty, tz, fov)` (a still as data URL; from above the ceiling with the cutaway), `plan(pixels per metre)` (straight from above, no perspective). Give your app the same from day one; every test depends on it.

The example is a start, not a standard. It has no reflections, no window glass, no fabric weave, a plain gradient for the view, a bathroom of stand-ins and no editor. The references say how the original project did those.

## What stays hard

Say this to the user early rather than late. Human faces and natural movement stay the weakest part of anything made this way. A view outside that is modelled and not photographed looks modelled. Traced light needs seconds to settle after an edit. Sizes taken from photos are estimates. And phones, Firefox and Safari need their own tests; the original project never got them.
