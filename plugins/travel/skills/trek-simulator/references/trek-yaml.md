# trek.yaml

One file describes the trek. Everything else is looked up. `npm run data` reads it and runs only the steps that a change touches.

YAML traps: put quotes around text that contains `: ` or `#`. Times such as `8:30` are understood, with or without quotes.

## Contents

- [The trek](#the-trek)
- [places](#places)
- [legs](#legs)
- [look](#look)
- [sources](#sources)
- [film](#film)
- [Recipes](#recipes)

## The trek

| Key | Meaning | Default |
| --- | --- | --- |
| `title` | Name on the title page and in the film | |
| `subtitle` | Region or one short line. Days, distance and climb are added by the app | |
| `intro` | Replaces the whole paragraph under the title | subtitle plus the numbers |
| `note` | One line in the credits panel, for example what is approximate | |
| `timezone` | IANA name such as `Asia/Kathmandu`. Sun, clock and dates depend on it | `UTC` |
| `units` | `metric` or `imperial` (feet and miles in the app; this file stays metric) | `metric` |
| `language` | Two letters. Which name OpenStreetMap labels use when there are several | `en` |
| `season` | A date. Satellite pictures are taken from the weeks around it | first `start` |
| `pace` | 1 is the signpost time (4 km/h, 300 m/h up, 500 m/h down). 1.2 is faster, .8 slower | 1 |
| `gpx` | A GPX file or a list, relative to the project folder | |

## places

Every point a leg uses, and every point worth a label.

```yaml
places:
  - {name: Dingboche, at: [27.89222, 86.83100], kind: stay, sub: Two nights, text: "Rest day to get used to the height.", alt: 4410, model: lodge}
```

| Key | Meaning |
| --- | --- |
| `name` | Used by the legs and shown on the label. Must be unique |
| `at` | `[latitude, longitude]` with five decimals. Look it up (`uv run tools/build.py find "name" lat lon km`), never guess: a summit cross 60 m off floats in the air |
| `kind` | `stay` (you sleep here), `camp`, `hut` (pass by), `pass`, `spot` (viewpoint, summit), `stop` (bus, station, pier), `escape` (a way out) |
| `sub`, `text` | Second line and description in the card |
| `tel` | Phone number in the card, for huts and emergency contacts |
| `alt` | Altitude to show, when the signpost and the height model disagree |
| `model` | `hut` `stone` `lodge` `cabin` `shelter` `camp` `cairn` `cross` `chorten` or `none`. Without it `stay` and `hut` get `hut`, `camp` gets `camp`, and others get nothing |
| `look` | `{wall: "#8a3b2a", roof: "#5d6a78"}` for the building |

A `stay`, `hut` or `camp` takes its size and direction from the building in OpenStreetMap within 25 m. Without one it stands beside the path.

## legs

In order. Walking legs with `day` are the trek. Everything else is a transfer.

| Key | Meaning |
| --- | --- |
| `mode` | `walk` (default), `bus`, `car`, `train`, `boat`, `gondola` |
| `day` | 1, 2, 3 ... on walking legs. Two legs may share a day. A rest day has no leg: leave its number out (1, 2, 4), and it still counts as a day |
| `from`, `to`, `via` | Names from `places`, or `[lat, lon]` |
| `track` | Name of a GPX track. The leg follows it and is cut at `from` and `to` when the track is longer. Without it the route is searched on OpenStreetMap |
| `relation` | Number of an OpenStreetMap route relation, when it should stay on exactly that line |
| `start` | `2027-01-11 08:00`, or only `13:15` for later the same day. Without it the leg starts five minutes after the one before |
| `minutes` | The whole leg including stops. Without it: signpost time and `pace`, or a usual speed. Signpost times are too fast in thin air: above about 3,500 m set the guidebook's time here |
| `stops` | `[{at: Mirador, label: Lunch, minutes: 45}]`. `at` is a place or `[lat, lon]` |
| `title` | Name of the leg, shown while it is walked. Default `Day 3`, shown as "Day 3 to" and the goal |
| `km`, `up`, `down` | Official numbers to show instead of the measured ones |

The build prints one line for each leg. Compare distance and climb with a guidebook: more than 10 % off usually means the route took another path. Add a `via` point there or use a track.

## look

| Key | Meaning | Default |
| --- | --- | --- |
| `treeline` | Metres. Meadows get rough and stony around it | by latitude |
| `trees` | `[[up to this altitude, {kind: share}], ...]` with `spruce fir larch pine leaf shrub dwarf` | by latitude |
| `urban` | Below this altitude bare flat ground is drawn as tarmac and yards, not gravel | off |
| `max_trees` | Trees in the whole map | 2400000 |
| `roofs` | List of roof colours, used where the photo is too coarse to show them | browns and greys |
| `houses` | `stone`: rubble or whitewashed walls, painted window frames and metal roofs, without shutters and balconies | Alpine houses |
| `flat_roofs` | `true` where houses have flat roofs (Morocco, Ladakh, Peru) | `false` |
| `clouds` | Altitude of the cloud base in metres. Lower it if the peaks should touch the clouds | just over the highest point |
| `cloudiness` | 0 to 100 | 30 |

## sources

Usually absent: the build tries every built-in service at the trek and takes the best.

| Key | Meaning |
| --- | --- |
| `height`, `photo` | A list of names in the order to use them, if the automatic choice is wrong |
| `add` | Your own maps, see below |
| `summits` | `false` switches off lifting summits to their mapped height where only the 30 m height model exists |

### Better maps than the built-in ones

Anything the person may legally use can be added: a tile service, a WMS, or GeoTIFF files. Added sources go first, and the worldwide ones fill the gaps around them.

```yaml
sources:
  add:
    my-photo:   {kind: photo, url: "https://maps.example.org/ortho/{z}/{x}/{y}.jpg?key=$MAPS_KEY", zmax: 20, credit: "© Example"}
    my-wms:     {kind: photo, url: "https://wms.example.org/?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=ortho&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=512&HEIGHT=512&BBOX={bbox}", size: 512, zmax: 18}
    my-terrain: {kind: height, url: "https://dem.example.org/{z}/{x}/{y}.png", encoding: mapbox, size: 512, zmax: 14}
    lidar:      {kind: height, files: "data-raw/own/*.tif", credit: "© Example"}
    drone:      {kind: photo, files: ["data-raw/own/ridge.tif", "https://example.org/cog/valley.tif"]}
```

| Key | Meaning |
| --- | --- |
| `kind` | `height` or `photo` |
| `url` | Web-mercator tiles with `{z} {x} {y}`, or a WMS with `{bbox}` in EPSG:3857. A key stays outside the file: write `$NAME` and set the variable for the one command, `MAPS_KEY=... npm run data` |
| `files` | Path, pattern or web address of GeoTIFFs in any coordinate system. The zoom is read from the pixel size |
| `zmax` | Deepest zoom with real detail, not the deepest that answers. Default 18 |
| `size` | Pixels per tile side. Default 256 |
| `encoding` | Heights in pictures: `terrarium` (default) or `mapbox` |
| `bbox` | `[west, south, east, north]`, saves useless requests |
| `credit` | Shown in the app and needed by almost every licence |

`uv run tools/build.py sources` tells in seconds whether an added source answers along the trek.

- Height files must be bare ground heights above sea level. Surface models with trees make a bumpy forest floor.
- National height files are often in a local coordinate system. That is fine, as long as the file says which one.
- Check the licence before you use a service offline: `data-sources.md` lists what is allowed and what isn't.

## film

Absent: the app plans the shots itself. To direct it, print the plan with `npm run shots`, change it and paste it here. Format and advice: `film.md`.

## Recipes

**Out and back**: same `from` and `to`, the turning point in `via`, with the way back listed too: `via: [Lake, Summit, Lake]`.

**Loop on an unmarked path**: OpenStreetMap takes the shortest way, so give two or three `via` points or a track.

**Rest day**: leave the day number out of the legs. The clock runs through, and the next leg carries the next number.

**Long transfer** (a five-hour bus ride, a flight): leave it out, or start it at the last village. One map holds about 120 km.

**Trek longer than 120 km**: split it into sections, one project each.

**Two people's worth of plans**: escape routes and other huts as places with `kind: escape` or `hut`. They get a label and don't need a leg.
