# Data sources

What the build downloads, what each region really gets, and what you may add. Links and limits were checked in December 2026 by fetching at least one tile over a mountain and looking at it. Services change: `uv run tools/build.py sources` shows what answers today.

## Contents

- [What every trek on Earth gets](#what-every-trek-on-earth-gets)
- [Built-in photo services](#built-in-photo-services)
- [Ready to paste: more regions](#ready-to-paste-more-regions)
- [No open aerial photo](#no-open-aerial-photo)
- [Not allowed](#not-allowed)
- [Finding a better source](#finding-a-better-source)
- [OpenStreetMap servers](#openstreetmap-servers)
- [Known faults of the data, and what the build does](#known-faults-of-the-data-and-what-the-build-does)

## What every trek on Earth gets

| Data | Source | Detail | Licence and credit |
| --- | --- | --- | --- |
| Heights | [Mapterhorn](https://mapterhorn.com/faq/): Copernicus GLO-30 worldwide, national lidar where it is open | 30 m, or 0.5 to 2 m in the Alps, much of Europe, the USA, Japan, New Zealand | per source, offline use allowed. "Elevation: Mapterhorn" |
| Satellite picture in the season of the trek | Sentinel-2 scenes from [Earth Search on AWS](https://earth-search.aws.element84.com/v1), stacked by `sentinel.py` | 10 m | "Contains modified Copernicus Sentinel data" |
| Satellite picture, far background | Mapterhorn Imagery | 10 m | "© Mapterhorn", Copernicus |
| Tree heights | Meta and WRI canopy height v2 | 1 m | AWS lists it as CC BY 4.0, the paper names another licence: say so if the result is published |
| Land cover | ESA WorldCover 2021 | 10 m | CC BY 4.0 |
| Paths, roads, lakes, streams, buildings, names, lifts | OpenStreetMap | | ODbL, "© OpenStreetMap contributors" |
| Ground textures, and the plants in `flora.webp` | [Poly Haven](https://polyhaven.com) scans | 1 to 3 m wide | CC0 |
| Sky, clouds, stars | tables of the [takram three-geospatial](https://github.com/takram-design-engineering/three-geospatial) libraries | | MIT |

So the look has two levels. **With lidar and aerial photos** single boulders are real. **With 30 m heights and 10 m pictures** mountains, forests, glaciers and lakes are right, but the ground near the camera is invented detail in the right colour. Tell the person which one they get before they wait for the build.

## Built-in photo services

Tried automatically when the trek lies inside. Order: added sources, then the finest, then satellite.

| Name | Where | Detail | Licence |
| --- | --- | --- | --- |
| `swissimage` | Switzerland | 10 to 25 cm | swisstopo open data |
| `ign-france` | France, Corsica | 20 cm | Licence Ouverte 2.0 |
| `basemap-at` | Austria | 15 to 30 cm | CC BY 4.0 |
| `italy-2024`, `-2023`, `-2022` | Italy. Each flight year covers only some regions: 2022 Liguria, Toscana, Marche, Abruzzo, Puglia, Sicilia, Sardegna; 2023 Trentino, South Tyrol, Friuli, Emilia-Romagna, Umbria, Lazio, Campania, Basilicata; 2024 Aosta, Piemonte, Lombardia, Veneto, Molise, Calabria | 20 to 50 cm | CC BY 4.0 |
| `bavaria`, `baden-wuerttemberg`, `lower-saxony` | Germany, three states | 20 cm | CC BY 4.0, dl-de/by-2-0 |
| `slovenia`, `slovakia`, `czechia` | | 20 to 25 cm | CC BY 4.0, ČÚZK open data |
| `pnoa-spain` | Spain with the Canary Islands | 25 cm | CC BY 4.0 |
| `naip`, `usgs` | USA without Alaska and Hawaii; Alaska only through `usgs` | 0.3 to 1 m, `usgs` about 2 m | public domain |
| `gsi-japan` | Japan | 20 to 60 cm | PDL 1.0 |
| `season`, `mosaic` | everywhere | 10 m | see above |
| `eox-2016` | everywhere, only on request | 10 m, white gaps on ice | CC BY 4.0. Later years are non-commercial |

## Ready to paste: more regions

These answered with sharp pictures but stay out of the automatic list, because a licence is non-commercial, unclear, or the server is run by volunteers. For a private map they are usually fine. Read the terms, and tell the person.

```yaml
sources:
  add:
    south-tyrol: {kind: photo, url: "https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=Aerial-2023-RGB&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}", zmax: 19, credit: "© Autonome Provinz Bozen, CC BY 4.0"}
    croatia:     {kind: photo, url: "https://geoportal.dgu.hr/services/inspire/orthophoto_2023_2024/ows?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=OI.OrthoimageCoverage&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}", zmax: 18, credit: "DGU, Otvorena dozvola"}     # prints a watermark on tiles
    portugal:    {kind: photo, url: "https://cartografia.dgterritorio.gov.pt/wms/ortos2018?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=Ortos2018-RGB&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}", zmax: 19, credit: "Direção-Geral do Território, CC BY 4.0"}     # slow or unreachable from some networks
    saxony:      {kind: photo, url: "https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=sn_dop_020&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}", zmax: 19, credit: "GeoSN"}
    bulgaria:    {kind: photo, url: "https://bg-imagery.openstreetmap.org/layer/maf-orthophoto-latest/{z}/{x}/{y}.png", zmax: 19, credit: "Ministry of Agriculture and Food"}     # volunteers' server, licence unclear
    georgia:     {kind: photo, url: "https://nt0.napr.gov.ge/NGCache?x={x}&y={y}&z={z}&l=ORTHO_GEORGIA_4", zmax: 17, credit: "NAPR"}     # non-commercial, watermark
    south-africa: {kind: photo, url: "https://aerial.openstreetmap.org.za/ngi-aerial/{z}/{x}/{y}.jpg", zmax: 18, credit: "Chief Directorate: National Geo-spatial Information"}
    new-south-wales: {kind: photo, url: "https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer/tile/{z}/{y}/{x}", zmax: 17, credit: "© State of New South Wales"}
    queensland:  {kind: photo, url: "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}", zmax: 19, credit: "© State of Queensland, CC BY-NC 4.0"}     # non-commercial
    tasmania:    {kind: photo, url: "https://services.thelist.tas.gov.au/arcgis/rest/services/Basemaps/Orthophoto/MapServer/tile/{z}/{y}/{x}", zmax: 19, credit: "© State of Tasmania, CC BY-NC-ND 3.0"}     # non-commercial, do not publish the result
```

**New Zealand**: `https://nz-imagery.s3.ap-southeast-2.amazonaws.com/` holds open aerial photos (CC BY 4.0) as GeoTIFFs of 0.6 to 3.6 GB. List the region, take the sheets along the track, and give their addresses to `files:`. Only the needed parts are read.

**Finland, New Zealand (tiles), South Korea** and others have good services behind a free key. The person signs up, and the key goes into an environment variable (`trek-yaml.md`).

## No open aerial photo

Found none, so these run on satellite pictures: Norway, Sweden, Iceland, the United Kingdom, Ireland, Romania, Greece, Turkey, Alaska above 2 m, Canada (partly), Chile, Argentina outside a few towns, Peru, Nepal, Pakistan, Kyrgyzstan, Morocco. Poland has an open service that could not be reached from the test network.

## Not allowed

- **Esri World Imagery, Google, Bing, Mapbox satellite, Apple**: their terms forbid storing tiles for offline use, and this app works by storing them. A key does not change that. Say no and offer what is open.
- **Taiwan NLSC, GRAFCAN (Canary Islands), Québec's continuous imagery**: open to look at, mass download forbidden.
- **Keys found in other people's projects** (OpenStreetMap editors, web pages): issued to them, not to you.

## Finding a better source

1. The [editor layer index](https://osmlab.github.io/editor-layer-index/) lists orthophotos by country. A permission there often covers tracing for OpenStreetMap only, so read the owner's terms too.
2. Search "\<region\> orthophoto WMTS open data" and "\<region\> DTM GeoTIFF open data". National park and mapping agencies often have files even when they have no tile service.
3. Fetch one tile at a known summit and **look at it**. Servers answer HTTP 200 with a white, black or transparent picture where they have nothing, and some print a watermark.
4. Note the year and month. Snow, dead grass and long shadows matter more than resolution (below).

## OpenStreetMap servers

A build asks about 15 questions. Two servers that welcome any project are built in and used in turn. Both are sometimes overloaded (504). Everything already answered is kept, so running the same command later continues.

`OVERPASS_URL` picks another server:

- Switzerland: `https://overpass.osm.ch/api/interpreter`, fast.
- `https://overpass-api.de/api/interpreter` is the main one. Its rules reserve it for the OpenStreetMap community and small use, so it is not built in. One private build is about 15 requests: your call, and not for anything automated.

## Known faults of the data, and what the build does

| Fault | What happens |
| --- | --- |
| The 30 m model cuts sharp summits, granite towers by hundreds of metres | `nature.summits` lifts them to their mapped height when the gap is 12 to 750 m. A wrong `ele` in OpenStreetMap makes a wrong tower: fix it there, or set `sources: {summits: false}` |
| Around 50 degrees (Patagonia, Altai) the 30 m model repeats a column every few pixels: vertical stripes on all slopes | `sources.unstripe` finds the rhythm and moves the columns back |
| A mapped lake and a coarse height model disagree: a cliff around the shore | the shore is sloped down to the water over 30 m |
| Aerial photos carry the shadows of their own morning | `tiles.colour` finds the sun of the photo from the slopes and takes it out |
| Flight strips and neighbouring services differ in tone | the broad colour comes from the satellite, the detail from the photo |
| A national photo grid is 80 to 100 m off when a program assumes the wrong datum | everything here is requested in EPSG:3857 or read with the CRS in the file. Check a hut roof against the path after adding a source |
| Tree model shows trees on boulder fields and glaciers | land cover classes rock, ice and water remove them |
| Snow in a summer photo, or a green photo for a winter trek | no fix in code: choose another year or another source, or use `photo: [season, mosaic]` |
| Satellite pictures drop out on ice, because snow blinds the sensor | such holes become white |
| Pale gravel, sand and glacier rubble are overexposed and look like snow | `sentinel.py` checks short-wave infrared, in which only snow is dark |
