# Working with the person

Cutting is quick. Most of the elapsed time goes into questions, waiting and corrections, so this is where a job goes well or badly.

## What to ask, and what not to

Ask what is only in their head: who someone is, which year, what the pictures are for, who must not appear, whether a flaw matters.

Decide yourself, and say so in a line: file names, folder layout, which copy to keep, border width, which repairs to try. If they gave a general permission ("you may brighten where it helps"), use it and don't ask again each time.

Collect questions and ask them in one round. Look at the photos first, since half the questions answer themselves.

## How to ask about photos

- **Show the photo, mark the person, and give the full path** in the form their system opens. "The second one in the family folder" can't be answered. On WSL, `wslpath -w FILE` prints the path Windows opens.
- Show the whole photo with the person marked, not just the enlarged face. People recognise by clothes, company and place.
- One question per screen, with big buttons, "Don't know" always offered, and room for a remark.
- **Don't hint.** No preselected answer and no "I think it's Ben". People agree with suggestions.
- Accept vague answers ("around 1990") and store them as vague.

`ask.py` does this. Write `questions.json`:

```json
[{"id": "lake-3", "title": "Who is number 3?", "text": "Behind the table, red shirt.",
  "images": ["cutouts/who/2019-08-24_lake.jpg"], "options": ["Ben", "Noam", "Nobody we need"], "other": true}]
```

Run it in the background (it ends on Submit), and give the user the address. Answers are saved one by one, so they can stop and continue later. It is reachable only from the same computer; for someone elsewhere, ask in the chat instead. For three questions or fewer, just ask in the chat.

## Approvals

- **Before a big batch, show five finished cutouts** of different kinds. Border, sharpness and "heads or whole people" are much cheaper to change now.
- `ask.py --approve cutouts` shows each cutout on a strong background with Keep, Needs fixing and Drop. It skips cutouts that already have the user's verdict; your own `checked` doesn't count as one. After cutting one again, delete its entry in `decisions.yaml` so that it is asked again. Send only the ones you have looked at and find good enough: approval is for taste, and finding a missing hand is your job.
- For a library, don't make the user judge 600 files. Let them approve a style and the doubtful ones, and mark the rest yourself in `decisions.yaml`.
- "Needs fixing" comes with a comment. Repair, show it next to the old version (`look.py sheet old.png new.png`), and ask about that one only.

## Corrections

- A correction from the user beats every other source. Fix the index, then everything that came from it: file names, folders, cutouts, catalogue, notes.
- If one name was wrong, check the others that rest on the same evidence.
- If two of their answers contradict each other, show both and ask. Don't pick one silently.
- If you change your mind about something you told them, say so plainly.

## When they can't answer now

Don't stop, and don't guess. Leave the people out of `index.yaml` (or give them only `head` and `touching`), so that they are cut as `p1`, `p2`. Do everything else, and hand over the numbered pictures from `cutouts/who/` with one precise question. When the names arrive:

```bash
uv run $S/manage.py name cutouts 2019-08-24_lake p1=Anna p2=Ben      # also updates decisions.yaml and repairs.yaml
```

Add the names to `index.yaml` too, run `catalog.py`, and tell whoever already uses `p1.png` about the new names.

## When they say "that's all"

Then it is. Don't list missing photos again, don't ask for a better version, and change the plan to fit what exists.

## Privacy

- These are often private family photos. Don't send photos, names or faces to web services, other models or image search. Don't open private album links found in notes, and don't copy them elsewhere.
- Say it before anything leaves the machine, and let them decide.
- Before publishing: strangers' faces, name tags, house numbers, number plates, school logos, brand names. Camera files carry a location. The cutouts these scripts write don't.
- Heads only for children in swimwear or without a shirt, unless a parent decides otherwise for a clear reason.
- **Don't change what a person looks like.** Light, colour and sharpness are fine. Slimming, smoothing skin, opening closed eyes or swapping a face are not finishing.
