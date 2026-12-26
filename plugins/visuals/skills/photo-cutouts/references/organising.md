# Organising a pile of photos

Contents: first look, copies, dates, names, who is who, `index.yaml`, categories.

## First look

```bash
uv run $S/inventory.py ~/photos --to work/       # reads only
```

Read `work/pages/*.jpg` (numbered thumbnails of everything) before asking the user anything. `inventory.json` has size, date, sharpness and copies; `index-draft.yaml` is a start for the index.

Work on a **copy** of the photos if files need new names or folders, and keep a list of old path to new path. Check with sha256 that every file arrived unchanged. The user's own folder stays as it is.

## Copies

`inventory.py` marks exact copies and the same picture at another size or quality, and keeps the biggest. Look at each pair before dropping one: a crop, or the same second with open eyes, is a different photo. "Similar" photos are often a burst, where the best one is worth cutting.

## Dates

In order of trust: the camera's own date, a date in the file name, what the user remembers, what the picture shows. A file's modified date is worthless after copying. A scanner's date is the day of the scan.

- **Neighbours help.** Cameras number their files. `DSC_0412` lies between `DSC_0390` (2 May) and `DSC_0431` (19 May), so it was taken in between, with no other evidence. Same camera only.
- A phone date can be wrong by a time zone, and an old camera by years. If one album disagrees with itself, the clock was wrong.
- Write down where a date came from (`camera`, `file name`, `user, roughly`), so that nobody later treats a guess as fact.

## File names

`2019-08-24_anna-ben_lake-picnic.jpg`: date, who, what. Use `undated_` where nothing is known, lower case, no spaces. Every name must be unique, since each photo's cutouts go into a folder of that name.

Keep the renamed photos and `index.yaml` beside the output (`project/photos`, `project/cutouts`). If both move together, the scripts still find the photos.

## Who is who

1. `uv run $S/cut.py photos/ --who` draws a number on every person and writes `cutouts/who/index-draft.yaml` with their head positions.
2. Ask the user to name the numbers (`ask.py`, see `working-with-people.md`). Notes and file names from the user count as answers too.
3. Copy the names into `index.yaml`. Leave `name` empty for strangers and guests.

**Don't identify people from their faces**, and don't carry a name from one photo to another because two faces look alike. Relatives look alike, children change within a year, and a wrong name ends up on a gift or in print. If a label contradicts the picture, ask.

For families, a small `family-tree.yaml` (partner, children, parents, and pronouns if the user gave them) saves many questions later. Don't guess gender from a name.

## index.yaml

Lives beside the photos. Only `file` is required; add what you know.

```yaml
- file: 2019-08-24_anna-ben_lake-picnic.jpg
  date: 2019-08-24
  date_from: camera
  event: summer holiday
  place: lake house
  tags: [outdoors, laughing]
  rotate: 90                      # degrees clockwise, for a scan that lies on its side. All positions below are for the upright photo
  people:                         # from left to right; head = middle of the face, as fractions of the photo
  - {name: Anna, head: [0.31, 0.28], touching: [2]}       # keep with person 2 even if there is a gap between them
  - {name: Ben, head: [0.52, 0.25]}
  - {name: Mia, head: [0.70, 0.55], head_only: true}      # only a head cutout, for example a child in swimwear
  - {name: null, head: [0.93, 0.31]}                      # a stranger: gets no cutout
  groups: [[Anna, Ben]]           # also cut these two without the others
  erase: [[[0.0, 0.8], [0.1, 0.8], [0.1, 1.0], [0.0, 1.0]]]   # outlines removed from every cutout
  skip: true                      # don't cut this photo at all
```

`touching` may stand on either of the two people. As soon as anybody in a photo's entry has a name, the unnamed ones get no cutout of their own. If nobody has a name yet, everyone is cut as `p1`, `p2`. They stay in `together`, and `together_anna-ben` is the version without them. `cut.py` reports a named person it could not find: the head position is off, or the person is too small (`--min-height`).

## Categories

Agree on them with the user, and keep them few: who, event, period, alone or group or head, mood, direction of gaze. Put them in `tags`; the catalogue searches them. A tag that applies to everything helps nobody. For products: article number, colour, view.

Write remarks about possible uses as **hints**, never as decisions. Whoever builds the video or page should be free to use any cutout anywhere.
