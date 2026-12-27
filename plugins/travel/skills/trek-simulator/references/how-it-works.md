# How it works

For changing the app or the build. Not needed to run them.

## Contents

- [Files](#files)
- [The world](#the-world)
- [The build](#the-build)
- [Drawing](#drawing)
- [Your own model](#your-own-model)
- [Lessons that cost hours](#lessons-that-cost-hours)
- [Limits built in](#limits-built-in)

## Files

| Python, in `tools/` | |
| --- | --- |
| `build.py` | Runs the steps, remembers what each depended on (`data-raw/stamps.json`), writes `trek.json` |
| `world.py` | `trek.yaml`, map projection, ground height, water, invented roughness |
| `sources.py` | Photo and height services, own sources, tree height, land cover |
| `sentinel.py` | The satellite picture in season |
| `route.py` | Legs on OpenStreetMap or GPX, times, stops, lift pylons |
| `nature.py` | Lakes, trees, buildings, streams, names, places, summit heights |
| `tiles.py` | Overview, colour matching, map tiles |
| `osm.py`, `assets.py` | OpenStreetMap queries; textures and sky tables |
| `gallery.mjs`, `drive.mjs`, `sheet.py`, `film.mjs`, `check.mjs` | Pictures of everything, one open page to work on, contact sheets, the film, checks |

| JavaScript, in `src/` | |
| --- | --- |
| `main.js` | Starts everything, the frame loop, the `app` object |
| `journey.js` | Position, day and state for every minute. No drawing, also used by `check.mjs` |
| `terrain.js`, `tile.worker.js` | Tile tree: which to load, blend and draw |
| `ground.js` | How ground, rock, paths and water look |
| `sky.js`, `shadows.js`, `grade.js` | Sun, sky, clouds, haze; ridge and near shadows; exposure and colours |
| `flora.js`, `cover.js`, `streams.js` | Trees; grass, flowers, stones; running water |
| `built.js`, `models.js` | Building kit, towns, places; models by kind |
| `mover.js` | Hiker, bus, car, train, boat, gondola |
| `rig.js`, `direct.js`, `film.js` | Cameras; shot planner; film player |
| `labels.js`, `overlay.js`, `ui.js` | Names, route line, panels and timeline |

## The world

Metres around the middle of the trek, transverse Mercator: x east, **z south**, y up (altitude above sea level). GLSL and JavaScript use the same numbers. `root` (half size 16, 33 or 66 km) has shadows, reflections and lakes; `far` (four times that) is the horizon.

Time is minutes since midnight before the first leg, in the trek's time zone. Everything (sun, hiker, vehicles, lit windows) is a function of that one number. That makes the timeline scrubbable and the film repeatable.

## The build

`extent` picks size and services. `photo` makes the satellite picture. `route` finds the way and the clock. `water`, `overview` (one 4096 x 4096 picture of all: heights, sky view, colour), `buildings`, `trees`, `streams`, `names`, `places`. `tiles` cuts the map; finer levels exist only near the route: 0.5 m cells within 240 m, 1 m within 1.1 km, and so on (`REACH` in `tiles.py`). `assets` fetches textures once.

A tile holds a WebP colour picture, four stacked grey pictures (greenness, sky view, tree height, paths), heights as second differences, and the distance to the shore.

**The route is moved onto the ground.** Mapped paths and GPX tracks are a few metres off, which on a steep slope means metres up and down. Where lidar exists, `route.settle` shifts every point up to 8 m sideways to the bench the real path was cut into. Roads and rails get a level bed (`world.ground`).

**Colour matching** does most for the look. From the slopes it works out where the sun stood when a photo was taken, divides that light and its shadows out, and brings each service to the tone of the satellite picture, which is close to true reflectance. Small dark shadows of trees and gullies, which no slope explains, are filled with the colour of the sunny ground around them. The app then lights bare ground with its own sun, at any hour.

## Drawing

| Technique | Why |
| --- | --- |
| Tiles morph into their parents by distance | no popping, no cracks |
| Ground material from photo colour plus scanned textures near the camera, by greenness, slope and wetness | the photo knows where things are, the scans what they look like at arm's length |
| Rock faces take texture from the side and scale with distance | a photo from above is smeared on a cliff |
| Ridge shadows swept over the overview once per sun position; three shadow maps near the camera | long mountain shadows are far cheaper that way |
| Sky view share for each cell | valleys and gullies are darker in the shade |
| Physical sky and clouds from the takram libraries | the haze between ridges makes the distance believable |
| Trees: geometry near, eight-sided pictures far away, one height and position for every real tree | 300,000 to 2 million of them |
| Grass and stones placed on the graphics card around the camera | nothing to load |
| Lakes: the overview height map is ray-marched, so ridges mirror correctly | a plain environment map mirrors the wrong valley |
| Two roughnesses on water, one for the mirror, one for the sun's glint | one alone turns the lake into a white sheet |
| Exposure follows the share of shade in view | as eyes do |

## Your own model

A function in `src/models.js` under the **id of the place** (the name in lower case, other characters as `-`: "Refugio Grey" is `refugio-grey`) replaces the standard model there.

```js
'refugio-grey': (k, o) => {
  // o.l, o.w: length and width of the real footprint; x along the length, z towards the door, y up from the ground
  k.box(0, 0, 0, o.l, 3, o.w, '#7a4a2c', M.planks);
  k.box(0, 3, 0, o.l + 1, 0.2, o.w + 1.4, '#4d5a63', M.roof);
  k.chimney(o.l * 0.3, 0, 3, 4.6);
  return 3.2; // height of the ridge
},
```

`Kit` in `built.js` offers `box`, `poly`, `gable` roofs, windows (they light up at night), `deck`, `chimney` and materials `M`. Read the existing models first. Work from three photos: count floors and windows, take colours from the picture, get the roof shape right. Shape and colour of roof and shutters carry the recognition, not detail.

## Lessons that cost hours

- **A `//` comment in front of code on one line** swallows the code. Shader text keeps one statement per line.
- **The Direct3D compiler removes `isnan`.** Test the bits with `floatBitsToUint`.
- **Atmosphere tables turn magenta below the horizon.** After sunset the sky is painted.
- **A browser screenshot is scaled to CSS pixels** until `clip.scale` is set, so a "4K" film can be a blown-up 1080p. Zoom into the text to check.
- **Eyes of a passenger come from the seat of the vehicle**, not from the smoothed walking height, or they end up under the floor. The front seat is also metres ahead of the middle, so on a climb it has to rise with the road.
- **Fade values written each frame** by two parts of the code fight each other. One owner for each value.
- **GeoTIFFs opened before a process pool starts** are shared by the workers and read garbage. Each process opens its own.
- **`multiprocessing.Pool` waits forever** when the system kills a worker for its memory. `world.parallel` ends with a message.
- **Simplify a line before buffering it.** A 12 m strip around a route with a point every metre took 5 GB in each process.
- **Web servers answer 200 with a blank picture.** Check pixels, not status.
- **Frame times lie** when another program uses the graphics card. Measure twice.
- **Record the film from the built app.** The dev server reloads the page when a file changes, even in the middle of an hour-long recording.
- **Test with sharp photos and with satellite pictures.** Each hides the faults of the other: black tree shadows, pale gravel taken for snow, and paths beside their bench only show with aerial photos.
- **Season beats resolution.** A sharp photo of April snow is worse than a 10 m picture of July.

## Limits built in

- Tunnels are ignored: trains and buses drive over the hill.
- A change of the clock (summer time) during the trek is an hour off after it.
- One map holds about 120 km from end to end.
- The hiker walks alone. No other people, no animals, no weather that changes by itself.
- Crevasses, via ferrata ladders and bridges are not modelled.
