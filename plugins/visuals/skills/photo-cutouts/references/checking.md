# Checking a batch

A script that ends without an error has not made good cutouts. In one library of 150 photos, the automatic checks were clean while looking at the photos side by side with the cutouts found about 35 real flaws, mostly hands, hats and held things.

## Order

1. `uv run $S/check.py cutouts` must say 0 broken. The "look" lines are hints: most holes are an arm on a hip.
2. `uv run $S/look.py overlay cutouts --to check/` and **read every page**. For each person count hands, look at the head from ear to ear, then at what they hold, sit on or wear. Blue inside the outline is a hole, blue just outside it is something lost.
3. `look.py sheet` on strong pink for edges. Zoom in on hair, fingers and shared edges. `--bg split` shows half on black, half on white, and one of them will show the rim.
4. Write each flaw in `cutouts/decisions.yaml` the moment you see it, with what to use instead. Then `catalog.py`.

```yaml
2019-08-24_lake-picnic:
  anna: {status: fix, note: left hand is missing. Use together}
  ben_head: {status: rejected, note: eyes closed}
  together: {status: checked}
```

| Status | Means | In the catalogue |
| --- | --- | --- |
| `approved` | The **user** said yes | approved |
| `checked` | You looked and found it good | checked |
| `fix` | Usable with care, see the note | flaw |
| `rejected` | Don't use | rejected |

Write the note on the cutout itself (`anna`), not on its adjusted version (`anna_light`): it covers both. `catalog.py` prints entries it doesn't recognise.

## Often wrong

| Look at | Typical fault |
| --- | --- |
| Far shoulder in a hug | The other person's fingers are missing, or float there in the solo cut |
| Sunglasses on the head, earrings, hat brims | Half gone |
| Glasses, cups, phones in a hand | Gone, leaving a claw |
| Between arm and body, in handles | Old background still there |
| Black clothes by a dark background | A bite out of the sleeve |
| Straight line where the photo doesn't end | The cut stopped too early: cut again, or `--add` |
| Two dark heads together | Hair given to the wrong person |

`info.json` says "part of the face is hidden or cut off" for a head whose mouth is covered or missing. Look at it: a head cut across the nose is useless, while a face turned down may be fine.

Normal, not a flaw: a soft edge where the photo is blurry, a straight line at the photo's edge, thin strands beside the head.

## Before saying it is done

- **Nothing else changed.** Before touching a finished library: `md5sum cutouts/*/*.png > before.md5`. After: `md5sum -c before.md5 --quiet`. Others may already be using those files.
- Photos unchanged: the same with the originals.
- Look at a few in the real place: the page, the slide, the video frame. Size and background decide which flaws matter.
- Say what you looked at. "Checked" means looked at, not that a script passed.
