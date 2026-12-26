---
name: photo-cutouts
description: "Turn photos into clean transparent PNG cutouts on this computer, from one picture to a library of hundreds: people, couples and groups, heads only, animals, products, vehicles, held objects, old scans. Also covers everything around the cutting: sorting and de-duplicating a pile of photos, naming who is who, asking a person questions and collecting approvals, bringing back lost hands, hair, glasses or hats, removing things, lighten, darken, contrast, colour, sharpen, scissor-cut paper borders, stickers, shadows, product shots on white, a searchable catalogue, and hand-off to a video, web, slide or print project. Use this whenever the user wants to cut out, isolate, extract or mask someone or something from a photo, remove or replace a background, make a transparent PNG, sticker, collage or paper-cut assets, prepare many photos as assets, or fix a bad cutout (halo, missing fingers, jagged hair), even if they never say 'cutout'. Not for generating new images from text, or for cutting moving video."
---

# photo-cutouts

Local models find the subject, cut it with hair-level edges and save a transparent PNG. The scripts do the pixels. Your part is what they can't do: understand what the cutouts are for, look at every result, repair what is wrong, and ask the person only what only they can know.

Two rules hold everywhere, because real people are in these photos:

- **Nothing is uploaded and nothing is invented.** Everything runs on this computer, and every visible pixel comes from the photo. No generative fill, no face restoration. If the camera didn't see a second hand, the cutout doesn't have one: say so. If the user asks for a generated part, that is a separate decision for them to make.
- **Photos are read-only.** Write to a separate folder. Never rename, move, edit or delete someone's originals without being asked.

## 1. Size the job

Ask what the cutouts are for if it isn't clear (video, web page, print, stickers, shop): it decides size, border and which cuts matter. Then pick the smallest workflow that fits.

| Job | Do |
| --- | --- |
| **Quick:** one or a few photos | Cut, look, repair, finish if needed, deliver. Steps 2 to 5 |
| **Batch:** a folder | The same, plus the overlay check and the catalogue. Steps 2 to 6 |
| **Library:** many photos, named people, other people or agents will use it | Start with `references/organising.md` and `references/working-with-people.md`, then all steps |

`S` is this skill's `scripts` folder. `uv` installs what each script needs, and the first run downloads about 3 GB of models. A graphics card with 11 GB or more uses the full models, a smaller one the lite models, and no card works too, at 20 to 90 seconds per photo. If something doesn't start, read `references/setup.md`.

## 2. Cut

```bash
uv run $S/cut.py photo.jpg                            # people if there are any, otherwise the main subject
uv run $S/cut.py photos/ --out cutouts                # a folder; photos already done are skipped
uv run $S/cut.py desk.jpg --what dog                  # every dog (80 everyday names: car, cup, bottle, chair...)
uv run $S/cut.py desk.jpg --box .33,.6,.7,.98 --name headphones     # exactly this thing; fractions of the photo
uv run $S/cut.py desk.jpg --point .62,.7 --name biscuit
```

Each photo gets a folder, `cutouts/<photo>/`:

| File | Is |
| --- | --- |
| `together.png` | People who touch, as one piece, with an animal they ride or hold |
| `p1.png`, `p2.png` or `anna.png` | One person. Numbers go from left to right; names come from `index.yaml` |
| `p1_head.png` | Head, hair and neck |
| `dog.png` (`dog1.png`, `dog2.png` when there are several), `subject.png`, `headphones.png` | An animal, the main subject, a thing you asked for |
| `<name>_paper.png` | The same with an uneven, cream, scissor-cut paper border, which also hides small edge flaws. For an even white sticker outline see step 5 |
| `info.json` | Sizes, position in the photo, body joints (pivots for animation) and warnings |

- **Run one cutting job at a time.** Two at once fight over graphics memory and both crawl.
- **Hugging people:** `together` is usually excellent and the solo cuts often have a hole where the other person was. Use the group, or a head.
- **`together` missing for people who belong together** (holding hands, one dress between them): `cut.py` prints a line about it. Set `touching` in `index.yaml` (`references/organising.md`) and cut again with `--force`.
- Products, glass, fur, vehicles, scans, logos: `references/subjects.md`.

## 3. Look at every result

This is the step that makes the difference. The scripts report success on cutouts with half a hand missing, and a white preview hides pale rims.

```bash
uv run $S/look.py sheet cutouts/beach/*.png --to sheet.jpg        # on strong pink; then read sheet.jpg
uv run $S/look.py overlay cutouts --to check/                     # each photo: kept in colour, dropped in blue
uv run $S/check.py cutouts                                        # broken files, changed pixels, straight cuts, loose specks
```

The **overlay** is the one to trust for what is missing: hands on a shoulder, hats, glasses, a held drink and shoes show up blue. Zoom in (`sheet --crop x0,y0,x1,y1`) on hair, fingers and any edge two people share. `references/checking.md` lists what to look for and what is normal.

## 4. Repair

```bash
uv run $S/look.py grid photo.jpg --crop .55,.3,1,1 --to grid.jpg                  # read positions off the picture
uv run $S/repair.py cutouts/hike/together.png --add-point .8,.62 --new together_flowers
uv run $S/repair.py cutouts/hike/p1.png --remove-point .9,.7
```

A repair is a new file at the same scale, and the old one stays. Try a point first, since it finds the whole thing at that spot. Use `--add` with an outline when the point takes too much, or for small things like fingertips and earring chains. `grid` also takes a cutout, and still prints positions in the photo. Throw failed tries away with `manage.py discard`, so that nobody uses them by mistake. Details, and when to stop trying: `references/repairs.md`.

## 5. Finish, only as far as the use needs

```bash
uv run $S/adjust.py cutouts/beach/anna.png --light 12 --key cutouts/beach/anna_head.png
uv run $S/adjust.py cutouts/rex/dog.png --outline '10,#ffffff' --square 512 --margin .03 --to sticker.webp      # a sticker
uv run $S/adjust.py mug.png --shadow ground --square 1600 --background '#ffffff' --to shop/mug.jpg
```

Also `--dark`, `--match`, `--contrast`, `--saturation`, `--warmth`, `--sharpen`, `--trim-edge`, `--outline`, `--paper`, `--size`. It always writes a new file. Read `references/finishing.md` before touching faces. In particular, a dark face is not a fault by itself: compare it with other photos of the same person, not with a number.

## 6. Catalogue, approval, hand-off

```bash
uv run $S/catalog.py cutouts --index photos/index.yaml     # review.html for people, catalog.json and sheets/ for programs and agents
uv run $S/ask.py --approve cutouts                         # the user keeps, sends back or drops each cutout; ends on Submit
```

Run `ask.py` in the background, give the user the address it prints, and read `cutouts/decisions.yaml` when it ends. Then run `catalog.py` again. For another project or agent, follow `references/handoff.md`.

## Working with the person

Full guidance is in `references/working-with-people.md`. The parts that matter most:

- **Never name a face yourself.** Not from resemblance, age or who usually stands next to whom. Number the people (`cut.py --who`) and ask.
- Give the **full path** of a photo you ask about, in the form their system opens (on WSL, `wslpath -w FILE` prints it).
- Ask what only they know, all in one go. Decide the rest yourself and say what you decided.
- When they say there are no more photos, that is final. Work with what is there and don't list gaps again.
- **Children:** without a shirt or in swimwear, make a head cutout only (`head_only` in the index).

## Report

Say what was made and where, what you looked at, and which cutouts have a flaw and what to use instead. Be plain about what the photo itself can't give. Mention readable brand names and strangers' faces if the result will be published.

## Reference files

| Read | When |
| --- | --- |
| `references/setup.md` | First run, slow or failing models, no graphics card, licences for commercial use |
| `references/choosing-photos.md` | Which photos will cut well, what to ask for, which cut to use |
| `references/organising.md` | A pile of photos: copies, dates, file names, `index.yaml`, who is who |
| `references/working-with-people.md` | Questions, approvals, corrections, privacy |
| `references/subjects.md` | Anything other than a plainly standing person |
| `references/repairs.md` | Something is missing, extra or rough |
| `references/finishing.md` | Light, colour, sharpness, borders, shadows, export sizes |
| `references/checking.md` | Before calling a batch done |
| `references/handoff.md` | Someone or something else will use the files |
