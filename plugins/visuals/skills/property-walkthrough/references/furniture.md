# Furniture and fittings

## Where pieces come from

- **Bought or included furniture**: rebuild it from the documents. Real sizes if stated, otherwise estimated from photos next to things of known size (seat height 45 cm, table 74 cm, worktop 90 cm). Say which ones are estimates. Never change a size later to make a layout work.
- **Free designs**: model in code. Pieces share a style and proportions, stay small, and recolour cleanly.
- **Downloads** (`assets.py`, Poly Haven, CC0): best for plants, books, ceramics, food; things that are organic and small. Check triangle counts. For art, museums with open access (for example the Cleveland Museum of Art, CC0). Record source and licence at the moment of download. If a site answers with a bot check, respect it and use another source.

## Modelling in code

`furniture.py` uses Blender as a Python module. Its shapes cover most furniture: `box` (boards), `soft` (upholstery), `turned` (lathe), `tube` (legs, frames), `pillow` and `drape` (cloth simulation).

What separates good from cheap:

- **No sharp edges.** 2 to 4 mm of rounding on boards catches light along every edge.
- **Cushions bulge** and are slightly uneven; two next to each other are not identical.
- **Simulate cloth.** A duvet that falls on a mattress for 70 frames beats any hand-made fold, and takes seconds.
- **Texture sizes in metres**, grain along the longest side, each board shifted, so no two show the same knot.
- **Slots, not materials.** A mesh carries names such as `fabric`, `wood`, `metal`. The app maps names to finishes. That gives recolouring for free.
- **Edges of at most 10 cm** when light is stored per vertex, in even grids. A table top made of four corners gets four light values.

Then look, before anything enters the app:

```bash
uv run furniture.py build out && uv run furniture.py check out && uv run furniture.py sheet out sheet.png
```

`check` finds flipped faces (a sink and a table foot looked flat and wrong for days because of that), edges that are too long, pieces that float or have feet on one side only, and a back in front of the seat. That last one was a double minus sign in the rotation of an armchair. The user saw it at once; I had looked at the numbers.

## Into the app

The example shows the whole way: `furniture.py build public/furniture`, then `main.js` loads each GLB, takes one geometry per slot, and `slots` in `pieces.js` gives each slot its colour and roughness. Until a file exists the app uses a plain stand-in of the same size, so layout and light can start before the furniture is finished. Build a piece to its outer size in the documents: a sofa sold as 200 × 90 is 2.00 m wide *with* its arms.

## Objects on surfaces

Every vase and jar needs something under its whole base: cast rays down from the rim of the base, against the real geometry. A worktop has holes. A jar stood 3.5 cm over the edge of a sink because the check used the outline of the worktop.

## Fixed fittings

Kitchen, bathroom and wardrobes sell the property, so they deserve more care than loose furniture. Order and widths of units come from the plan and from any frontal picture. Real standards help: units in 15 cm steps, base 60 cm deep, wall units 35 cm deep and 50 to 60 cm above the worktop, taps and handles from product data.

## Packing for the web

Thirty megabytes of GLB became 11 to 12 MB as one file: positions as 16-bit integers within the bounding box of the piece, normals as 8 bit, UVs as 16 bit within their range, all pieces in one binary with a JSON header, gzip, unpacked in the browser with `DecompressionStream('gzip')`. Standard alternatives are `gltfpack` or meshopt compression; use them unless you want no decoder at all. Never let such a tool merge or reorder vertices after light has been stored per vertex.
