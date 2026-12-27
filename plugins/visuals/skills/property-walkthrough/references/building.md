# Walls, openings, cutaway, view outside

Worked example: `scripts/example/src/plan.js` (data) and `shell.js` (geometry and light map).

## Shell

- **Build faces, not boxes.** Each room has its own inner faces, with its own paint. Outer faces are separate. A wall then has two colours without tricks, and each flat face gets its own patch in the light map.
- **Leave out what nobody can see**: the back of cabinets, the underside of a base unit. Each face costs light map space and tracing time.
- **One side of a room can have several walls behind it**: a thin inner one, then a thick one. Any L-shaped flat has this. Give each its own piece of face, because each has its own height in the cutaway. (`sides: { s: ['mid', 'midBath'] }` in the example.) The two pieces are separate patches in the light map, so on a plain wall a very faint line can stay where they meet. The example has it.
- Rooms differ in ceiling height, floor and paint, sometimes on one wall only. Put that into the room's data from the start.
- Room outlines that are not rectangles: use overlapping rectangles with holes, or several rectangles that share an edge without a wall. Faces with holes are cut into a grid along the hole edges; no triangulation library is needed.
- Details that make a room believable, in order of effect: window frames with depth, door linings with architraves, skirting, a recess at the kitchen plinth, handles and switches at the right heights, 3 mm gaps between cabinet fronts, small roundings on every edge.
- Give every face its wall number as a vertex attribute. The cutaway needs it.

## Light must not leak

- A wall made of single faces is hollow and open at the top. Texels that lie inside another wall see the sky through it and turn white, and the filter then spreads that. Mark points inside walls as "no light here" and let the filter fill them (`buried()` in the example). The same goes for **furniture vertices** that touch or enter a wall: without it a worktop gets a glowing white line along its back and window frames get white smears.
- The sun's shadow map needs a **solid blocker**: invisible boxes for all walls, slab and roof that only cast shadows. One roof per room; the box around an L-shaped flat would shade its own windows. With thin faces, slivers of sun appear along ceilings and corners.
- Keep the blocker casting when walls are cut away from above, or the sun floods rooms that are dark in reality. `colorWrite: false, depthWrite: false` keeps it invisible while it still casts.
- Extend fixtures a little into the wall or floor they touch. A 2 mm gap shows as a bright line.

## Cutaway from above

What works and feels like The Sims:

- One height per wall in a uniform array; the fragment shader discards everything above it. No geometry changes, so it can be animated.
- Ceilings vanish. Outer walls that stand between camera and room go down to about 0.1 m. Inner walls go to about 1 m: below handles and switches, so nothing is cut through the middle.
- Draw a flat lid on each cut wall in one calm grey, also above and below windows and on open door leaves, which are hollow too. Close the free ends of outer walls. Turn the view all the way round once: these faults show from one side only.
- Backs of furniture and strips of wall that stood against a wall got no light and look black when that wall goes down. Give everything a small least brightness while the cutaway is on.
- Paint the outside of walls in a plain neutral tone. Otherwise you look into hollow walls and at a sunlit facade that outshines the rooms.
- Whatever hangs on a wall goes with it: pictures, mirrors, cabinets, curtains, TV. Assign each to its wall, and ceiling lamps to the ceiling (`wall:` in the example's layout).
- When following a person, lower every wall between camera and person as well. Test with a sweep of many positions, directions and heights that a line from camera to chest and face is never blocked; `references/moving.md` has the numbers.
- Where an inner wall meets an outer one, continue the outer wall's inner face behind it, or a bright slit appears when the inner wall goes down.

## Doors and windows

- A door that opens changes the light. Decide its normal position before the final light, and store that position with the light. If the user closes a door, the floor strip under the open leaf is wrong: brighter on one side, darker on the other. Recalculate there (`references/light.md`).
- Small moving parts such as a toilet lid or a drawer: take their light once in a half open position, let light pass through them, and never recalculate.
- Sliding doors: check the walking route through the part that really opens.
- Window glass: no colour, a faint reflection, and left out of the light calculation, or windows cost half the light. Curtains need depth. A flat plane with a texture is the first thing critics see: model folds, 8 to 12 cm deep.
- Sheer curtains: draw their depth first, then their colour, or overlapping folds blend in random order and flicker. Give them a dithered shadow so that some sun passes.

## View outside

Best first: photos taken by the owner from the real window, then a CC0 panorama that fits the place, then a modelled neighbourhood.

- If you model it: simple blocks at true distances and heights, streets, trees, a few cars, haze that grows with distance, rendered in Blender Cycles to an equirectangular panorama from the height of the flat, one per time of day. It is seen through glass and slightly overexposed, so simple is enough, but height and horizon must be right.
- 8192 × 4096 for desktops, half of that for phones. Keep one on the graphics card, not three (each takes about 180 MB with mipmaps).
- Use a small HDR version (256 × 128) of the same picture as the sky for the light calculation. Then the light in the room matches the view, for example orange in the evening.
- From above, hide the panorama and show a plain studio backdrop.
