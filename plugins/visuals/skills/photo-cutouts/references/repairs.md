# Repairs

Order of attempts: another cut of the same photo (group or head), a point, a box or outline, another photo. Most jobs need the first two.

## Something is missing

```bash
uv run $S/look.py grid photo.jpg --crop .4,.3,.6,.5 --to grid.jpg        # zoom until the part fills the picture, then read the positions
uv run $S/repair.py cutouts/lake/anna.png --add-point .47,.38
```

The output says how much a point added, as a share of the cutout. A hand is 1 to 3%. If a point adds 40%, it took the sofa too: choose another spot, or draw an outline.

A point finds one *thing*, and on a person that can be just the skin. For a whole person give several points (face, hair, shirt), or an outline.

**An outline** goes round the missing part, overlapping a little into what is already there, so that no seam stays:

```bash
uv run $S/repair.py cutouts/lake/together.png --exact 1.5 --add .508,.340 .512,.334 .520,.335 .5245,.341 .515,.345
```

`--exact` is how many pixels wrong your outline may be. The edge model works inside that band and finds the true edge.

| Part | `--exact` |
| --- | --- |
| Fingertips and glasses arms in a small photo, thin chains | 1.5 to 3 |
| Hands, a paddle, a handle | 3 to 6 |
| Hat, bag, headphones drawn roughly | 10 or more |

Too large a value wipes out thin things. Too small a value keeps your drawing mistakes. Use `--add` several times for separate parts, such as four fingertips. `--holes` opens a gap inside, for example between a glasses arm and the head.

**Several repairs, or repairs that must survive a new cut:** write them in `cutouts/repairs.yaml` and run `repair.py cutouts/repairs.yaml`. After `cut.py --force`, run it again. The format is at the top of `repair.py`.

## A thing in front leaves a gap

A branch, a railing, a table edge. Cutting it away leaves a slot in the shirt. **Bring the thing back** instead of trying to fill the slot: a couple with the bouquet they carry is a better picture than a couple with holes. If it can't stay, use a head, or place something of the new scene over the gap.

## Something is there that shouldn't be

`--remove-point` for a separate thing (a stranger's hand, a chair leg), `--remove` with an outline when it merges with the subject. For something wrong in every cutout of a photo, put the outline in the index under `erase` and cut again.

`--remove-point` on something large can leave a thin rim. Then use an outline that goes round it with some room.

**When it crosses the subject** (a leash over a leg, a strap over a shirt), there is nothing behind it in the photo. Remove the part outside the body, following the body's edge. Leave the strip on the body, because cutting it out splits the leg in two. Tell the user, and say that covering the strip means making up what is under it. Copying nearby fur or cloth over it is made up too, so it is their decision.

## Sky between leaves, hair or spokes

Points and boxes keep the sky in small gaps. Bring in the whole plant with `--add-point`, then draw rough `--holes` over the sky areas with a large `--exact` (about 30), so that the edge model decides leaf by leaf:

```bash
uv run $S/repair.py cutouts/hike/together.png --add-point .8,.62 --holes .70,.40 .80,.38 .86,.52 .74,.55 --exact 30
```

Look closely afterwards: some background usually stays, and stems thinner than a few pixels can vanish, which leaves flowers floating. Then draw smaller holes that stay clear of the stems, or keep a little sky and use the cutout on a similar background.

## Rough or coloured edges

| Looks like | Do |
| --- | --- |
| Thin pale or green rim all round | `adjust.py --trim-edge 1`, at most 2. More eats hair |
| Rim only on a light new background | Often the photo's own backlight. Use it on a similar tone, or the paper version |
| Jagged edge | Look at the real size first. A viewer that enlarges makes everything jagged |
| Soft where it should be hard | Cut again with `--edge hard` |
| Loose specks | `--remove` round them. Specks right beside hair are hair |

## Clean up after yourself

Using the same `--new` name again replaces the earlier try. Remove the rest with `manage.py discard cutouts/lake/anna_try2.png`. Deleting the file by hand leaves a broken entry in `info.json`. The faulty original stays, and the catalogue marks it "repaired as ...".

## When to stop

Stop after two or three tries on one spot. Say what is wrong and what to use instead, and mark it in `decisions.yaml` (`status: fix`, with a note). Paper border, small size, placement at the frame's edge and scenery in front hide a lot.

**Be exact about what the photo holds.** Someone may ask for "both lenses of the glasses" when the second lens is behind another person's hair. Bring back what is there, and tell them the rest was never in the picture.
