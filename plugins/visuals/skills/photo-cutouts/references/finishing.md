# Finishing

`adjust.py` writes `<name>_<word>.png` (choose the word with `--as`) and registers it in `info.json`. The original stays, always, because the next use may need it. Without a reason, leave a cutout alone.

Work in this order: light, contrast, colour, sharpness, edge, border, size. The script applies them in that order in one call, so combine options in one command. Repeated saving with sharpening at each step ruins skin.

## Light

```bash
uv run $S/adjust.py anna.png --light 12 --key anna_head.png      # 5 = hardly visible, 12 = clear, 25 = a lot
uv run $S/adjust.py anna.png --dark 10 --key anna_head.png       # for an evening scene
uv run $S/adjust.py a.png b.png --match ref_head.png             # the middle of a and b gets the lightness of ref
uv run $S/adjust.py cutouts --dark-faces                         # a list, changes nothing
```

- The strength follows the middle of the picture. For a whole person that is a shirt, so point `--key` at the head.
- It lifts the shade. Sunlit parts, whites and blacks hardly move, so it doesn't look washed out.
- **Skin tones differ. There is no correct lightness for a face.** Compare with the same person in better light. `--dark-faces` does that when three or more photos of a named person exist, and otherwise only says "look". Never brighten people towards one common value: it changes how they look. The same goes for `--match`, which is for one person in two photos, not for two people.
- A very dark face has no detail to lift. Past about 20 steps you mostly see noise: use it small, or choose another photo.
- For people who will stand together, bring the odd one halfway to the others. Exactly equal looks pasted.

## Contrast and colour

- `--contrast .2` for a flat, hazy photo, `-.2` for hard flash or midday sun. Beyond .4 skin turns to plastic.
- `--warmth 6` against blue shade, `-6` against yellow lamps. Judge it on whites and teeth.
- `--saturation -1` is black and white. It is also the quickest way to make photos from many cameras look like one set.
- In a set, bring the odd ones towards the majority, not all of them to a perfect value.

## Sharpness

`--sharpen light`, `medium`, `strong`, or `1.4:.5,3:.7` (radius in pixels : strength).

It makes existing edges crisper. It adds no detail, so a face stays exactly itself, which AI sharpeners and upscalers don't promise: they draw a similar person. Sharpen only soft pictures that are shown large. In a small or grainy cutout it mostly sharpens the grain, so compare before and after at the size it will be seen.

## Edges, borders, shadows

| Option | Use |
| --- | --- |
| `--trim-edge 1` | Takes off a leftover rim. Negative widens |
| `--soft-edge .7` | Settles a hard cut into a blurry scene |
| `<name>_paper.png` | Made automatically: scissor-cut cream border. `--paper '3,#ffd84d'` for another width (percent of the size) and colour |
| `--outline '10,#ffffff'` | Even sticker outline. The width is in pixels of the finished file, whatever the size |
| `--shadow` | Floats a little above a flat page |
| `--shadow ground` | Stands on a surface. Suits flat-bottomed things seen from the front. For a person in a scene, draw the shadow in the scene |

Give border, shadow and size in one command. If finished files are scaled afterwards, their borders differ in width.

**Messenger sticker:** 512 x 512 WebP with an even white outline of 8 to 10 pixels. WhatsApp also wants a still sticker to be under 100 KB: `adjust.py` prints the size, and `--quality 75` makes it smaller. If the photo's edge is out of focus, the outline looks foggy there; `--trim-edge 1` helps.

## Sizes and formats

- `--size 1200` sets the longest side, `--square 1600 --margin .06` centres on a square. Don't enlarge past the photo.
- PNG for editing and video, WebP for web pages (a third of the size), JPG only with `--background`.
- Print: pixels ÷ 300 × 2.54 = centimetres. A 1200 px cutout is 10 cm wide. Say so before someone orders a poster.
- Web: twice the displayed size. Shop pictures: usually square, white, 85% filled. Check the shop's own rules.
- `--flip` mirrors. Not with readable text, and be careful with people: a parting, a scar and a wedding ring change sides, and family members notice.
