# Reading the documents

## Get everything out first

```bash
uv run plan.py pages  brochure.pdf work/brochure          # pictures of all pages, text.txt
uv run plan.py images brochure.pdf work/brochure/img      # embedded pictures at their real size
```

Look at every page, also the dull ones. What turned out to matter most:

- **Embedded pictures** are often much larger than on the page. A frontal kitchen render gives the order and widths of the units; swatches give real colours; an aerial photo gives the surroundings.
- **Text** holds sizes the drawings lack: thickness of tiles, model names, colour codes, heights.
- **The contract and its supplements beat the brochure.** Brochure renders show a different unit, better finishes and furniture that is not included. If the buyer chose options, make a table: item, choice, page, how it appears in the model.

Keep personal data (names, passport numbers, prices, signatures) out of notes, code, file names and web searches. If you search for a product, search for the product only.

## A table of facts

One line per dimension or finish: value, source (file and page), and one of *printed*, *measured*, *assumed*. It answers "why is this wall here" weeks later, and the assumed lines go into the final report. Usually assumed: ceiling height, height of doors and glazing, sill heights, depth of window reveals, size of the TV, everything outside.

When two documents disagree, or a text contains an obvious mistake, tell the user and say which one you used. Do not quietly pick one.

## From plan to metres

**First see whether the plan is drawn or a picture.** `uv run plan.py rects brochure.pdf 12` lists the filled shapes, lines and texts of a drawn (vector) plan with exact corners. Walls are then the dark filled ones; with `--scale` (points per metre) and `--origin` you read metres and need none of the pixel work below. It makes step 4 easy too: rooms, sofa and bed all give the scale.

For a picture:

1. Find a printed dimension on *any* drawing of the same building at the same scale, not only on this unit.
2. `uv run plan.py crop brochure.pdf 12 0.5 0.45 1 1 plan.png --width 2000`
3. `uv run plan.py runs plan.png --every 40` prints where dark stretches begin and end along rows and columns. Pick the rows that cross walls and doorways cleanly.
4. Scale = pixels between two faces / printed metres. Check it with at least three things whose size you know: worktop 0.60 m deep, inner doors 0.80 m, single bed 0.90 m, inner walls 0.10 m, outer walls 0.20 to 0.30 m. They must agree within 2 %. If not, the plan is stretched, or it is a drawing "not to scale": then the printed numbers win and the picture only gives the arrangement.
5. Run it again with `--scale` and `--origin` to read metres directly.

After the shell is built, check all of it at once: `{ "top": 100 }` in the views for `browser.mjs` gives a straight top view with 100 pixels per metre, and `plan.py overlay` lays the plan over it in magenta. Walls that are off by 2 cm are obvious.

Decide early what a number means: the clear size between finished walls, or between raw walls. Plans often state the raw size. 1.5 cm of plaster on each side is enough to make a wardrobe not fit.

## Axes and directions

- x to the right on the plan, z down on the plan, y up, metres, origin in an inner corner. Then the plan and a straight top view look the same, and errors jump out.
- A piece of furniture faces +z at rotation 0, so it faces (sin r, cos r) at rotation r. In Blender the front is −y, which glTF turns into +z.
- Write down the compass bearing of the plan's axes from the north arrow. The sun's direction for each time of day follows from that: height and bearing for the place and a typical date. Buyers know where the evening sun comes in, and they will check.

## What the documents leave out

Expect gaps in important places: no entrance drawn, a bathroom without fittings, a window that the specification never mentions, a north arrow that contradicts the text. If the user cannot answer now, take the solution an architect would find most likely (an entrance on a free stretch of wall that leads to the largest room, wet fittings along one wall), mark it as *assumed* in the plan file, build it as plain as possible, and put it at the top of the report. Do not stop, and do not decorate a guess.

## Ask instead of guessing

Worth a question to the user, because a wrong guess costs a day: is furniture bought or proposed; which of several options was chosen; where the entrance is and which way doors open; what they see from the window (ask for phone photos: a real view beats any model); ceiling height.
