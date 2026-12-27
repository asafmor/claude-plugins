# Look and fix

The difference between a tech demo and a place someone recognises comes from this loop, not from the first build. In the project this skill comes from, more than half of the work was looking at pictures and fixing one thing at a time.

## Contents

- [The loop](#the-loop)
- [Taking pictures](#taking-pictures)
- [What to look for](#what-to-look-for)
- [What looks fake, and where to fix it](#what-looks-fake-and-where-to-fix-it)
- [A fresh pair of eyes](#a-fresh-pair-of-eyes)
- [Moving pictures](#moving-pictures)
- [When to stop](#when-to-stop)

## The loop

1. **Find real photos first.** Three to six per highlight: the famous view, a hut, the path underfoot, the forest. Write down what makes the place itself: colour of the rock, kind of trees, how far down the snow comes, colour of the lakes, roofs. This list is the yardstick. Without it you compare with your idea of "mountains".
2. Take pictures (below) and look at **all** of them, large enough to see faults.
3. Write the three worst faults. Judge as a person who has been there: what would they notice first?
4. Fix one. Take the same picture again. Compare before and after.
5. Repeat. Every third round, look at the whole set again, since a fix for one light or altitude often breaks another.

Numbers don't replace looking. A build that passes every check can show a hut under the ground.

## Taking pictures

```bash
npm run gallery -- map        # title, whole trek, every leg in Follow and Eyes, dawn, noon, dusk, night
npm run gallery -- places     # every place, near and far
npm run gallery -- film       # three moments of every film shot
```

Pictures land in `shots/`. Contact sheets save many looks:

```bash
uv run tools/sheet.py sheet.jpg 3 640 shots/leg-*.jpg
```

For working on one spot, keep a page open instead of starting a browser for every picture:

```bash
node tools/drive.mjs 1600 900 &       # listens on 127.0.0.1:7788
curl -s 127.0.0.1:7788 -d '{"goto":"http://localhost:4321/"}'
curl -s 127.0.0.1:7788 -d '{"js":"app.begin(false); app.seek(app.journey.legs[2].t0+90,\"follow\"); await app.settle()","shot":"a.jpg"}'
curl -s 127.0.0.1:7788 -d '{"js":"app.view(1200,80,-300, 900,20,-900, 45); await app.settle()","shot":"b.jpg"}'
curl -s 127.0.0.1:7788 -d '{"quit":true}'
```

`app.seek(minutes, "follow"|"eyes")` jumps in time, `app.view(x,y,z, tx,ty,tz, fov)` puts the camera anywhere (y above ground), `app.sunHour = 7` changes the light, `null` gives it back. After a jump wait for the camera to glide in (about two seconds). A picture taken too early shows the camera on its way, for example outside the bus.

With `npm run dev` a saved file in `src/` shows after a reload, without a new build.

## What to look for

| View | Check |
| --- | --- |
| Title | Is this the picture people know from the place? If not, set the first film shot by hand (`film.md`) |
| Whole trek | All legs drawn, right order of colours, no straight lines across valleys, lakes and glaciers in one colour without seams |
| Follow | The path lies on the ground, no floating or sunken hiker, trees not on the path, camera not inside a crown |
| Eyes | Eye height. On bus, train, boat and gondola the eyes sit in the vehicle, above its floor and behind its window |
| Huts | On the ground, door on the path side, size of the real building, material of the region |
| Water | Flat, no walls around the shore, mirrors the mountains behind it, colour like the photos (milky under glaciers) |
| Trees | Kind, height and upper limit right. None on rock, ice or buildings |
| Snow and ice | White but with shape, not a burnt-out patch. No grass on it |
| Night | Windows lit, stars, the sky not green or magenta |
| Labels | Names spelled as on site, none covering another, summits where they belong |
| Numbers | Distance, climb and times against the guidebook |

## What looks fake, and where to fix it

| Looks like | Reason | Fix |
| --- | --- | --- |
| Wrong forest | Default trees by latitude | `look.trees`, `look.treeline` |
| Alpine chalets in the Himalaya | Default hut | `look: {houses: stone}` for all houses, `model: lodge` and its own `look: {wall, roof}` for your places, `look.roofs`, `look.flat_roofs` |
| River gravel or sand white as snow | The satellite picture is overexposed there | Short-wave infrared tells them apart in `sentinel.py`; `.24` in `reflect()` is the limit. After changing it delete `data-raw/cache/season` and run `uv run tools/build.py photo overview tiles --redo` |
| The path dives into a gorge | Bridges are not modelled | Name it in the report |
| Famous building looks like any other | Only the footprint is known | Model it by hand from photos: `how-it-works.md`, "Your own model" |
| Everything too green, or dead brown | Picture from the wrong month | `season`, another photo source |
| Brown stripes and dark slopes that stay when the sun moves | Shadows in the photo | `tiles.colour` could not find its sun. The build prints `r` for each service; under .3 it gives up. Another year helps |
| Seams between services | One is far off in tone | Order in `sources.photo`, or drop one |
| Peaks too blunt | 30 m model | Add the summit's `ele` in OpenStreetMap, or a better height source |
| A needle on a round hill | Wrong `ele` in OpenStreetMap | `sources: {summits: false}` |
| Blurred ground in the middle distance | 10 m picture | Better photo (`data-sources.md`), lower and nearer camera |
| Path runs beside the real one | OpenStreetMap and photo don't agree | Compare at a bend. Over 10 m off everywhere: the added source has a datum fault |
| Glittering, crawling patterns when moving | Detail smaller than a pixel | Fade it with distance, as the shaders do with `far` and `near` |
| Haze like a wall, or none | Fixed clearness of the air | `uHaze` in `src/shared.js`. Compare the farthest ridge with a photo |

## A fresh pair of eyes

After your own rounds you no longer see the faults. Give the pictures to a subagent that knows nothing about the work:

> Here are N pictures of a 3D simulation of \<trek\>. Look up real photos of the same places first. You are a mountain guide who has walked it ten times and a film critic. Name the ten things that most give away that this is not real or not this place, worst first. For each: which picture, where in it, what it should look like, and how sure you are. No praise, no guesses about code.

Then check each point yourself before fixing: about one in four is a matter of taste or a fault of the small picture. Ask again after fixing with a new agent, not the same one.

## Moving pictures

Stills hide flicker, trees popping up, a jumping camera and labels that blink. Take two frames 1/30 s apart and compare, or record ten seconds:

```bash
node tools/film.mjs test.mp4 1280 30 3-4
ffmpeg -y -i test.mp4 -vf "select='not(mod(n,10))',scale=480:-1,tile=5x5" -frames:v 1 motion.jpg
```

## When to stop

When a fresh reviewer's top three are matters of taste, or limits of the data that no code can fix. Name those limits in the report. Don't hide them.
