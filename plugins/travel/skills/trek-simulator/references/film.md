# The film

`node tools/film.mjs film.mp4 3840 30` records the shot list from the running app, frame by frame, and never drops a frame. Without a `film:` list in `trek.yaml` the app plans one itself.

## Contents

- [Workflow](#workflow)
- [How the automatic plan chooses](#how-the-automatic-plan-chooses)
- [A shot](#a-shot)
- [What makes a good shot](#what-makes-a-good-shot)
- [Recording](#recording)

## Workflow

1. `npm run gallery -- film` saves three pictures of every shot to `shots/film-05a.jpg`, `b`, `c` (start, middle, end). Put them on one sheet and look.
2. `npm run shots` prints the plan as JSON, one shot per line. It is valid YAML. Paste it under `film:` in `trek.yaml`.
3. Change the weak ones, run `npm run data` (a second: it only rewrites `trek.json`), and look again.
4. Record a draft: `node tools/film.mjs draft.mp4 1280 30`. Watch it for jumps, not only stills.
5. Record the final one from the built app (`npm start`), not from the dev server.

`node tools/film.mjs part.mp4 1920 30 3-4` records only shots 3 and 4. `http://localhost:4321/?film` plays the film live.

## How the automatic plan chooses

Opening flight, last ride in, two shots for each day (one near, one wide; one each when there are more than seven days), one evening at a hut with lit windows, the first ride out, and a climb until the whole route is in the picture. For every candidate it adds up: relief on the skyline, tall mountains, water, light from the side, a free line of sight, few trees in front, named places. It cannot know what the trek is famous for. That is your part.

## A shot

```yaml
film:
  - {d: 6, leg: d3-1, s: [4200, 4500], orb: {az: [200, 230], el: [12, 15], r: [600, 520]}, fov: 45, labels: 5, cap: ["Day 3", "Over the pass"]}
  - {d: 8, leg: d1-1, s: [0, 0], hour: [7, 7.3], fly: [[-1200, 800, 60], [-900, 650, 40]], look: [[0, 0, "y2400"], [0, 0, "y2400"]], fov: 50, line: 0, title: 1}
```

| Key | Meaning |
| --- | --- |
| `d` | Seconds |
| `leg`, `s` | Leg id (`npm run check` lists them: `d3-1` is the first leg of day 3, `d0-1` the first transfer) and metres along it at start and end. The hiker walks 1.4 m/s; more looks like time-lapse, fine from far away |
| `orb` | Camera around the hiker. `az`: 0 south, 90 east, 180 north, 270 west. `el`: degrees above. `r`: metres |
| `fly`, `look` | Instead of `orb`: camera points and aim points `[x, z, height above ground]` or `"y2400"` for an altitude. Two points or more. x is east, **z is south**, in metres from the middle of the map |
| `hour` | Time of day instead of the trek's clock, for dawn and dusk |
| `fov` | 45 normal, 30 presses mountains together, 60 for narrow valleys |
| `up` | Aim this far above the ground |
| `line` | 0 hides the route |
| `labels` | How many names may show. 0 for close shots |
| `cap` | `[heading, text]`. The same caption on neighbouring shots stays on screen |
| `title`, `end` | 1: the big words of the first and last shot |

Positions of places: `public/data/places.json`. In the browser console `app.cam.position` tells where the free camera is, so fly to a good view by hand and copy the numbers.

## What makes a good shot

- **Side light or low sun.** With the sun behind the camera mountains go flat; into the sun they go grey.
- **Three depths**: something near, the hiker or the path, the skyline. The skyline belongs in the frame.
- **One slow movement.** 15 to 30 degrees of orbit in six seconds. Never two movements at once.
- **5 to 7 seconds**, longer for the first and last.
- **Change size and direction** from shot to shot, near and wide in turn.
- With satellite-only ground keep wide shots low (el under 15) and far, and near shots at 14 to 20 m. The middle distance looking down is where 10 m pictures look soft.
- Forest: from inside or from above the crowns. At crown height trees fill the picture.

## Recording

A 4K frame takes 0.3 to 1 second on a fast card, so 80 seconds of film take 15 to 40 minutes. Compute it from the first line the tool prints. `CRF=16` gives a larger, cleaner file.

Check the result: `ffprobe` for size and length, then pull five frames (`ffmpeg -ss 30 -i film.mp4 -frames:v 1 f.png`) and look at the smallest text. The tool reports how many frames waited too long for map tiles. That number should be 0.
