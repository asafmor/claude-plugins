---
name: trek-simulator
description: "Build a realistic 3D simulator and player of a real trek, hike or trail anywhere in the world: a desktop web app with the true terrain, aerial or satellite imagery, forests, lakes, huts, sun and shadows, in which a hiker (and the buses, trains, boats and cable cars around the trek) moves along the actual route by the clock, with a timeline, an elevation profile, follow and first-person views, plus a rendered 4K flythrough film. Works from a trek name, an itinerary, a README or GPX files, with free data and no keys, or with the person's own map tiles and height files. Use this whenever the user wants to see, preview, simulate, fly over, relive or walk through a route in 3D, make a trail flythrough or trek video from real terrain, turn a GPX track into a 3D map or animation, or asks what a trek will look like, even if they never say 'simulator'. Not for researching or planning a route (use trail-researcher), 2D maps, turn-by-turn navigation, or invented game worlds."
---

# trek-simulator

One file, `trek.yaml`, describes the trek. A build fetches heights, pictures, trees, buildings and paths for exactly that place, and an app plays the days on it. The code is finished and tested on treks in the Alps, Patagonia and the Himalaya. Your part is what it can't do: get the route and the facts right, look at the result with the eyes of someone who has been there, fix what looks wrong, and say honestly what stays weak.

Three rules hold everywhere:

- **Facts are looked up, never invented.** Coordinates, altitudes, times, names and phone numbers come from the user's files, OpenStreetMap or the operator's page. A pretty picture of the wrong valley is worth nothing, and people plan with this.
- **Looking is the work.** A build without errors can show a hut in a lake. Every round ends with pictures you have looked at.
- **Private stays private.** Booking numbers, names, e-mails and other people's phone numbers stay out of `trek.yaml` and the film. Ask before publishing anything: an itinerary tells when a home is empty.

## 1. Understand the trek

Read what the user has (README, itinerary, GPX, bookings). Then settle the points below. Take them from the files or look them up, and ask only what nobody but the user can know, in one message:

- **Days**: start and end of each day, side trips, rest days, transfers to show
- **Dates**: season decides snow, colours, sun and picture. No dates yet: take the middle of the season and say so
- **What for**: planning, showing friends, a film. What must be in it?
- **Better maps**: do they have, or know of, aerial photos or height files for the area? (own sources, step 3)

No itinerary, only a name? Use the usual stages from a guidebook or the park's page. The `trail-researcher` skill does that in depth.

Collect three to six **real photos** for each highlight now, to look at, not to copy. Note rock colour, kinds of trees, snow, lake colour, roofs. They are the yardstick for step 5.

## 2. Set up

```bash
S=<folder of this SKILL.md>/scripts
python3 $S/new.py ~/treks/my-trek && cd ~/treks/my-trek && npm install
```

Pick a normal disk folder outside the skill: a trek takes 3 to 6 GB while building. Needed: `uv`, Node 20 or newer, Chrome or Edge, a graphics card; `ffmpeg` for the film. On WSL, or when something doesn't start: `references/setup.md`.

## 3. Write trek.yaml

The new folder has an example to replace. All keys: `references/trek-yaml.md`.

```bash
uv run tools/build.py find "Refugio Chileno" -50.95 -72.90 20     # position, altitude and kind of things with this name within 20 km
uv run tools/build.py sources                                      # which photo and height services this trek gets, and how much of it has detailed heights
```

- **Look up every coordinate** with `find` or take it from the GPX. From memory they are off by hundreds of metres.
- **Own GPX track** beats the route search: `gpx:` at the top and `track:` in the leg.
- **Transfers belong in it** when they are part of the experience: the boat across the lake, the last bus, the cable car.
- **Set `look`** for the region: treeline, kinds of trees, roofs, `houses: stone` outside the Alps. Set `model` for places that aren't alpine huts.
- **`sources` decides the look.** With aerial photos and lidar the ground is real down to boulders. With satellite and 30 m heights the mountains are right and the ground nearby is invented detail. Tell the user which one they get *now*, before the long build. If it is the second, look for something better: `references/data-sources.md` lists what exists by region, what is forbidden, and how to add the user's own tiles, WMS or GeoTIFF files.

## 4. Build and check

```bash
npm run data        # 20 to 60 minutes the first time, depending on size and network. Run it again after any stop: it continues
npm run check       # clock, distances, places and map files fit together
npm start           # http://localhost:4321
```

Read the lines of the `route` step and compare every leg with the guidebook: distance, climb, highest point, time. More than 10 % off means another path was taken. Add `via` points. Look at every warning.

After a change in `trek.yaml` run `npm run data` again: only the affected steps run, and text changes take a second.

## 5. Look, fix, look again

This step makes the difference, and takes the most time. Read `references/look-and-fix.md` before the first round.

```bash
npm run gallery -- map places film     # with the app running: pictures of everything into shots/
```

1. Look at **every** picture next to the real photos. Not a sample: the hut in the lake is in the one you skipped.
2. Write down the three worst faults, fix, take the same picture again, compare.
3. Work in this order: wrong (route, place, altitude, building), then unlike the place (trees, colours, season, models), then unlike a photo (light, texture).
4. After two or three rounds give the pictures to a **fresh subagent** as a critic; the prompt is in the reference. Check its points and do another full round.

What usually deserves hand work in a new region: one or two **famous buildings** (`src/models.js`), the **treeline and tree kinds**, the **title picture**, and the **film**. For changes in the code read `references/how-it-works.md` first; its list of lessons saves hours.

## 6. The film

```bash
npm run gallery -- film                       # three moments of every planned shot
node tools/film.mjs draft.mp4 1280 30         # watch for jumps
node tools/film.mjs film.mp4 3840 30          # the final one, from npm start, not from the dev server
```

The app plans shots by itself. It doesn't know what the trek is famous for, so replace the opening and the weakest shots. Shot format and advice: `references/film.md`.

## 7. Hand over

Check the final state once more: `npm run check`, a restart of `npm start`, and the last gallery. Then tell the user, in this order:

1. How to start it, where the film is, and the keys (`?` in the app shows them).
2. What the build is based on: photo and height source with their detail, season of the pictures, route source.
3. **What is still weak or invented**: ground detail from satellite pictures, standard hut models, missing bridges, estimated times, places you could not confirm.
4. Licences, if they want to publish: the credits panel must stay, and `references/data-sources.md` names sources with stricter terms.

Don't claim it was checked if you have not looked.

## Reference files

| File | When |
| --- | --- |
| `references/trek-yaml.md` | Writing `trek.yaml`: every key, own map sources, recipes |
| `references/data-sources.md` | What a region gets, better sources, licences, faults in the data |
| `references/look-and-fix.md` | Before step 5: taking pictures, what to look for, what causes what, critic prompt |
| `references/film.md` | Shot list, what makes a good shot, recording |
| `references/how-it-works.md` | Before changing code or adding a model |
| `references/setup.md` | Requirements, WSL, environment variables, error messages |
