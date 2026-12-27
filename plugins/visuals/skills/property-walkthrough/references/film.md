# Stills and film

## Stills

Views that sell: from the door across the longest diagonal, eye height 1.4 to 1.6 m, verticals upright, field of view 50 to 65°, window at the side and not in the middle. Evening with lamps gives the warmest picture. Let 48 or more frames add up.

## What the film should be

Ask first. What the owner of the original project wanted, after a first version that missed it:

- The **real app with its interface**, not a slide show of renders.
- The main design. At most one change of design, as a highlight.
- A quick walk inside, then from above and from different sides, then interactions: open a door, move a chair, change a fabric, evening light, sit down.
- Short. 60 to 90 seconds, something new every 4 to 8 seconds, no waiting, no menus that only open and close.

Write a list of scenes with seconds before filming, for example: title 3, entrance and living room 12, kitchen 6, bedroom 6, from above with a turn 10, following somebody 9, moving a piece 8, colours 8, evening 8, end 4.

## Filming

`film.mjs` stops the page's clock and moves it by 1/60 second per picture, so the film is smooth on any computer. `scenes.mjs` in the example shows two scenes.

- Look at a draft first: `EVERY=15` and a contact sheet. Correct paths and timing there, then film everything.
- Finish the light before the clock stops (`app.finish()`), and turn off automatic quality: slow filming looks to the app like a slow computer.
- 1536 × 864 at scale 1.25 gives 1920 × 1080 with an interface that is still readable in a small player.
- Camera paths: Catmull-Rom curves of type *centripetal*, one for the position and one for the point looked at, soft start and end. Walking at 1.0 to 1.4 m/s; turn no faster than 60° per second.
- Move the pointer in a slight ease, and aim at what is really there: project the 3D point of a chair to the screen and check with a ray that nothing is in front.
- After a change of mode call `skip(1)`, or the first frames show the old camera and exposure.
- Everything with its own clock must follow: `film.mjs` covers `performance.now`, `requestAnimationFrame`, `setTimeout` and CSS animations. If the app uses `Date.now` or `setInterval`, add them.

## Checking and joining

```bash
uv run frames.py flicker film/walk/*.jpg         # look at every frame it names, between its neighbours
node film.mjs join demo.mp4 film title walk above end
uv run frames.py sheet check.jpg film/*/f_000[0-9]0.jpg
```

- `join` converts colours the slow, exact way. The usual fast conversion made blues visibly darker.
- Watch the finished file once at full length, or at least one frame per second of it.
- Titles, music and motion graphics: use the `remotion-videos` skill on top of the recorded scenes.
