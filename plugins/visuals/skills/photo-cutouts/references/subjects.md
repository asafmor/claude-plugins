# Subjects

| Subject | How | Watch for |
| --- | --- | --- |
| Person, couple, group | Default | Hands on the far shoulder, held things, hats |
| Person with a horse, dog on the lap | Default: the animal joins whoever it touches | Reins, leash, saddle: `repair.py --add-point` |
| Animal alone | Default, or `--what dog` | Whiskers, grass in front of paws. Grass belongs there; removing it leaves notches |
| Product, mug, shoe | `--what subject`, or `--box` | Handles must be open. Edges are hard, so add `--edge hard` if they look soft |
| One thing among many | `--box` around it, or `--point` on it | A point on a plain surface takes the whole table: move it, or use a box |
| Thing someone wears or holds | `--box .33,.6,.7,.98 --name headphones` | Fingers in front stay as gaps |
| Several of a kind | `--what bottle` gives `bottle1`, `bottle2`... | Ones that hide each other |
| Vehicle | `--what car` | Windows show the old background; aerials get lost; the shadow is left out |
| Plant, bouquet, tree | `--point` with `--edge soft` | Sky between the leaves. See `repairs.md` |
| Furniture, bicycle | `--what chair`, `--what bicycle` | Gaps between slats and spokes |
| Building, statue | `--box` | Sky colour on the edge: `adjust.py --trim-edge 1` |
| Drawing, logo, signature on paper | Not this skill's models | See below |

`--what` knows the 80 COCO names. For anything else use `--box` or `--point`. Several points help with a many-coloured thing (`--point a --point b`), and `--not-point` excludes a part.

Asking for a thing adds it to the photo's folder. It doesn't replace the people, and it survives a later `--force`.

## Glass, water, smoke, veils

A clear glass shows the old background *through* it, and no cutout can take that away. Options, best first: photograph it on plain white or grey; use it on a background of similar tone; keep the drink inside opaque and accept the rim. Splash and foam work if they are cut with a natural outline of their own, as part of the subject.

## Old photos and scans

- Paper prints curl and reflect. A flat scan beats a phone picture of a print.
- Turn sideways scans with `rotate` in the index. The models find far fewer people in a picture lying on its side.
- Keep the sepia. Next to colour photos, `--saturation -1` on both, or warming the colour ones a little, joins them better than colouring the old one.
- Film grain is not a flaw. Don't sharpen it.
- A white print border or a date stamp: `erase`, or crop a copy first.

## Hair

Curls, flyaways and grey hair on a light background work. The trouble spots are hair against hair (two heads together) and dark hair on a dark background. Use the group there, and don't force a split.

## Heads

A head needs a visible face. From behind there is none. Hats, glasses, earrings and headbands stay. Headphones round the neck and collars go. If a hand rests on the chin or neck, it may come along: remove it with `repair.py --remove`, or use the whole person.

## Logos and line art

For flat graphics on one plain colour, a colour key gives a perfect edge and these models don't. Trace it to SVG, or key it out (the `codex-image-gen` skill's `process.py --key auto` does that). Best of all, ask for the original vector file.
