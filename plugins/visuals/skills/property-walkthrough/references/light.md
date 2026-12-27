# Light

This is what makes people say "is that a photo?". It is also the largest piece of work, so choose the simplest way that fits.

## Choose

| Need | Way |
|---|---|
| Stills only | Render in Blender Cycles. No browser light at all |
| A tour, nothing can be changed | Bake light maps in Blender Cycles offline, load them as textures. Probably the least work; the original project did not try it |
| A few fixed designs, day and evening | One light map per design and time of day, baked with either tool |
| People move furniture and see the light change | Trace in the browser on the graphics card. This is what `scripts/example/src/light.js` does |

Combine them: ship finished maps for the designs that come with the app, and trace only after an edit. Opening the original app went from 12 to 22 seconds of calculation down to 2 to 4 seconds that way, and changing the design from 9 to 13 seconds down to under one.

Screen-space tricks (SSAO, SSGI) and a few point lights do not come close, and they shimmer.

## How the tracer works

Read `light.js` with this in mind.

1. **One texture holds all light**: light map texels of the shell, then one texel per furniture vertex. Everything that needs light is a "sample point" with position and normal.
2. **One ray per point and pass.** The ray does not continue bouncing: it reads the light at the place it hits *from the previous generation's result*. Each generation adds one bounce. This is the trick that made it possible; ordinary path tracing took 365 ms for a single noisy pass.
3. **Generations grow**: 1, 2, 3, 4, 6, 12 passes, each starting fresh from a better cache, then 12, 32, 64, 128 that add up. The early ones are never shown. When to begin depends on the rooms: look at a large white wall at five times contrast, and start one generation later if you see clouds.
4. **Aim at the light.** Half of the rays go to the windows, weighted correctly against the other half. Sun patches on the floor light the whole room, but random rays rarely find them, so follow the sun in through a window and connect that spot to the point. Pick one lamp per pass in proportion to what it could contribute.
5. **Even random numbers.** Every texel uses the same evenly spread sequence with its own offset. Much less noise than plain random numbers.
6. **A filter that knows the noise**: neighbours count only if they differ by no more than their noise explains, never across the edge of a surface. Before the first blur, limit single points that outshine all their neighbours, or each becomes a blotch.
7. **The direct sun is not in the maps.** A real-time shadow map draws it with crisp edges. So 40 to 60 texels per metre are enough.

Numbers for the original flat of about 50 m²: 768 to 1024 passes for shipped maps, 25 to 105 seconds each on a fast card, about 1 MB each. Rooms without windows need around 15 bounces: run the growing part twice. They also need a lamp that is on by day, because what comes through the door is not enough, and an exposure of their own.

## Fine points that cost days

- A ray that starts inside a solid must notice it (it sees back faces) and give no value. Books on shelves and vases on tables start inside something at their base.
- Glass and lampshades: remove them from what rays can hit. Sheer curtains and perforated metal: let a random share of rays through.
- **Clear the cache when the light changes completely.** Otherwise noon goes on bouncing around in the evening.
- Shadow rays need the distance to the target minus a small amount, and starting points 2 mm off the surface.
- Blurring lamp light removes the crisp scallops that spotlights draw on a wall. Keep lamp light in its own channel, with less filtering.
- A normal map does nothing under light that has no direction. Store the main direction of the light per point (three more numbers), and weaken or strengthen the light by the bumped normal.
- Furniture vertices need neighbours for the filter: join vertices across texture seams, not across hard edges.
- People and doors that move take their light from a coarse grid of points in the rooms (17 × 17 × 3 points with 6 directions). The same grid serves the exposure.

## Shipping light

- Light adds up. Ship daylight for each time of day **without** lamps, and one map with **only** the lamps. Three times of day with lamps on or off are then four files, and the switch is instant.
- Store brightness as a logarithm in 11 bits (steps of 1/64 stop) plus two colour shares, in a lossless picture. Eight bits show bands on white walls. Lossy compression shows blocks.
- Read the picture with `createImageBitmap`, `colorSpaceConversion: 'none'` and `premultiplyAlpha: 'none'`, or the browser changes the numbers.
- A map belongs to one exact arrangement: positions, number of vertices, order of the charts, doors. Check at least the size when loading and fall back to calculating. Anything that changes a shape makes all maps stale, so bake last.
- To make them: run the app in the real browser through `remote.mjs` and call `app.saveLight('/__save/day.png')`.

## When something is moved

The order that felt good: first new light in about one second, final after 15 to 20.

1. Keep the light of everything that did not move, at its new place in the texture.
2. Give new or moved pieces a first value from the coarse grid of the room. Neutral, smooth, and roughly right.
3. Trace. Compare the new result with the light **before the edit** and take a new value only where the difference is clearly larger than its own noise and the neighbours changed the same way. Otherwise the whole room shimmers because a vase moved.
4. Also accept changes that are brighter on one side and darker on the other, such as the strip under a closed door. A test for the average change misses exactly those.
5. An early quick look is only for large changes, such as a shadow that disappeared. Widen it by about 10 cm, or a halo of the old shadow stays.
6. Fade over a third of a second. If nothing visible changed, show nothing.

## Never

- Never show the noisy generations. Users see "glitter", and that impression stays.
- Never show an invented brightness for walls while waiting. A flash of wrong light is worse than an old picture.
- Never judge light in one time of day only. Evening, with lamps, is where faults show.
