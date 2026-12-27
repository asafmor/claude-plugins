# Surfaces, reflections, exposure

## Exposure and white

- **Take exposure from the light data, not from the picture.** Average the logarithm of the light in the room and of what lies ahead of the camera. Measuring the rendered picture makes brightness pump while walking.
- Never correct fully. An evening room should be darker than a morning one: raise the average to a power of about 0.55 to 0.6.
- **White walls must look white.** Correct bounced light from a wooden floor makes them beige or pink. The eye adapts to that in a real room, a picture does not. Take about half of the colour out of the indirect light, and more in small coloured rooms such as bathrooms.
- Use a filmic curve (AgX). Direct sun on a pale rug should be bright and still show the weave. Show less direct sun than the light calculation uses, about two thirds.
- Plain paint must look plain. A subtle limewash texture was reported as a defect ("the wall looks as if it is coloured with texture"). Before adding texture to a wall, imagine a user who bought a white wall.
- Add a grain of ±1/2 step in 8 bit (`dithering: true` in three.js), or large walls show bands.

## Sky pictures

`assets.py find h rooftop` lists names, not looks: one with "rooftop" in its name was a car park and nearly black through the window. Open the thumbnail on the asset's page first, and look for a horizon that fits the height of the property. HDR skies come in any brightness. Take the average of the upper half, scale it to the sky value the light calculation uses, and check that the window is brighter than the wall next to it but not a white hole.

## Materials

- Floors decide the impression. Random plank offsets and tones per board, computed in the shader from the board's row, hide repetition. Use `textureGrad` with the undisturbed coordinates, or board edges get bright lines.
- Tiles: turn each at random, draw the joints as geometry in the shader, and lay them out as a tiler would, with full tiles at the visible side.
- Fabric needs a light rim (sheen or a simple fibre term) and a weave at true size, 1 to 3 mm. Without it upholstery looks like plastic.
- Black objects are never 0. Use 2 to 4 % reflectance, and a roughness of 0.35 to 0.5 for satin metal.
- Leaves: two-sided, lighter when lit from behind.

## Reflections

- One cube capture per room, blurred for each roughness, with **box projection** (correct the lookup by the room's walls). Without it, reflections on a table slide around.
- Scale the reflection by the light at the place that reflects divided by the average light of the room. Otherwise the dark corner under a table mirrors a bright window.
- Tint the reflections of rough, dark surfaces with the colour of the room's light. Black satin tables looked blue because of the sky in the capture.
- Capture again after an edit and fade; hide people while capturing.
- Mirrors: three.js `Reflector`. Hide the mirror's own frame while it renders, `clipBias: 0`, and give the first-person body its own layer so that people can see themselves in the mirror and not their own nose.

## Sparkle

Users call it glitter, flicker or "texture over the 3D models". Six different causes, each looks the same:

| Cause | Cure |
|---|---|
| unfinished, noisy light on screen | show light only after the filter has clean input (`light.md`) |
| on thin edges the pixel centre is outside the triangle, and light or shadow coordinates are extrapolated | `centroid varying` for light, light map and shadow coordinates. Not for normals: polished metal goes speckled |
| values far above white in a floating-point target with multisampling: such an edge cannot be smoothed | before writing, limit colour to about five times display white, keeping its hue. First limit to 6e4, to catch infinity |
| tiny curved shiny parts such as glass or handles | raise roughness by how fast the normal changes between pixels: `rough = sqrt(rough*rough + min(.18, dot(fwidth(n), fwidth(n))))` |
| sun that grazes folds of cloth, shadow map noise | fade the sun out for faces nearly parallel to it, use `normalBias` |
| surfaces in the same place | move one by 2 mm, or remove the hidden one |

Find it with `frames.py sparkle` on series of five pictures between which the camera moves by about one pixel. In the original project that count went from 1,225 flashing pixels to under 320 over 63 views, and what was left was real glints.

## Soft quality for free

- While nothing moves, add up frames with a sub-pixel shift each (24 to 96) and move the sun by a point on its disc. The picture turns from good to photo-like within a second. Reset on any change, also on textures that arrive late.
- Then stop drawing. A still picture does not need the graphics card.
- A small glow around windows and lamps, never more than you barely notice.
