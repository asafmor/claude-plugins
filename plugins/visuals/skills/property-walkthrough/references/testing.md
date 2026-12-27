# Testing and looking

## The loop

1. Change one thing.
2. `node browser.mjs URL out views.json`: the same 10 to 15 views each time: each room from the door and from the far corner, kitchen front, bathroom, first view, overview from all four sides, a mirror. Morning and evening.
3. `uv run frames.py sheet`, look, then open anything suspicious in full size and crop.
4. Compare with the reference pictures of the property, side by side.
5. Then the user's real browser, through `remote.mjs`.

In WSL, Chromium reaches the graphics card only as a visible window (`browser.mjs` places it off the screen). Chrome on Windows can be started from WSL headless with its own profile, and never touch the windows the user has open:

```bash
node remote.mjs 5400 http://127.0.0.1:5173 save       # keep it running in the background
"/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --user-data-dir='C:\Users\YOU\AppData\Local\Temp\walkthrough-test' \
  --no-first-run --disable-extensions --window-size=1600,900 http://localhost:5400/
echo 'return [app.ready, performance.now(), __slow]' | curl -s --data-binary @- 'http://127.0.0.1:5400/__run?t=60000'
```

## A second pair of eyes

You stop seeing faults in a scene you built. Twice in a project, give a fresh subagent only the pictures and this:

> You are a very picky expert reviewer: 20 years as an art director for architectural visualisation, and time as a lead on life-simulation games. You have never seen this project. Be blunt; do not praise out of politeness.
>
> WHAT IT IS: (one paragraph: who will use it and what the bar is.)
> MATERIAL: all pictures in (folder). (Reference pictures) show the real or intended look.
> HOW TO WORK: open every picture in full size. Crop and enlarge anything suspicious. Change nothing.
> LOOK FOR: light leaks, shadows that do not match, floating or intersecting objects, wrong scale, visible repetition, noise, burnt highlights, wrong reflections, fabric like plastic, weak plants, a fake view, stiff people, clumsy cutaways, unclear interface, poor furniture layout, inconsistent colour.
> REPORT: the 20 most damaging faults, worst first: file, pixel position, what is wrong, why a buyer would notice, a concrete fix. Then the three weakest pictures, and three things that are good enough to leave alone. Say when you are not sure.

Its best findings in the original project: washed-out light, flat curtains, a dining table too close to the worktop, badly framed overview, bedding like cardboard, shadows of pictures that no longer hung there, a blue sky at sunset, leaning verticals. Fix, then do a complete second round with a new agent. Do not argue with it; check each point in the picture.

## Tests that lied

Before you debug the app, check the test:

- The page was in another state than expected: loop stopped by a "manual" flag, a menu open, a design still loading.
- A code change was not loaded, or the test ran against an old build.
- Two tests shared one browser and moved the same camera.
- The camera stood inside a wall and gave black frames.
- An invisible title card swallowed all clicks.
- A comparison with a reference of 3,000 passes showed that a "stain" was correct bounced light and not noise. Make such a reference before you fight noise.
- Averages of 16 million pixels in 32-bit floats drift. Use 64 bit.
- A tool was right and the threshold wrong: open what it flags.

## Symptom, cause, cure

| You see | Usually | Do |
|---|---|---|
| glitter or crawling dots | six causes | table in `look.md` |
| stains on white walls | noise that was blurred, or a decorative texture | `frames.py contrast`; more passes, limit stray samples, plain paint |
| bright line at ceiling or corner | thin walls leak sun | solid blocker, `building.md` |
| glowing line where furniture meets a wall | vertices inside the hollow wall see the sky | `buried()` for furniture too, `building.md` |
| black backs or walls from above | that side never got light | a small least brightness in the cutaway |
| white slit between two rooms from above | texels inside a hollow wall see the sky | mark them empty, extend the wall behind |
| evening too bright after a bright morning | bounce cache not cleared | clear it when the light changes |
| shadow of an object that is gone | light accepted only half | widen the changed area, compare with the light before the edit |
| patch on the floor where a door was open | change is brighter and darker at once | test the absolute change, not the average |
| walls beige or pink | bounce from the wooden floor | take half the colour out of indirect light |
| everything pale | exposure fully corrected, sun too strong | power of 0.55 to 0.6, show two thirds of the sun |
| black furniture looks blue | the sky in reflections | tint with the light of the room |
| flat or missing parts of a model | faces turned inside out | `furniture.py check` |
| chair with its legs through the seat | back rotated the wrong way | `furniture.py check`, look at the sheet |
| object hangs over an edge or the sink | tested against an outline, not the real shape | rays down from the whole base |
| fine on Linux, freezes on Windows | shaders built on first use | `speed.md`, `?salt` |
| 3 frames per second on a fast card | another program fills its memory | `nvidia-smi`, tell the user |
| picture freezes while light is calculated | queue on the card | fences, smaller portions |
| first picture black or speckled | app shown before its light | `ready` only after the first clean light |
| table shows streaks of light | edges too long for light per vertex | even grid, 10 cm |
| arms stick out in an animation | different rest poses | copy world rotations, `moving.md` |
| all layouts score the same width | a wrong rectangle in the plan, or a route end next to a wall | `layout.md` |
| film darker than the app | fast colour conversion in ffmpeg | filter in `film.mjs join` |

## Before you say done

- [ ] every view looked at in full size, morning and evening
- [ ] the plan laid over the top view: every wall, door and window coincides
- [ ] layout check without errors, every seat reachable
- [ ] first visit measured in the user's browser, and the slowest frame after each action
- [ ] number of shader programs constant through all settings and designs
- [ ] final light made after the last change of shape, and loaded (not silently calculated again)
- [ ] the final file opened by double click, no errors in the console
- [ ] list of assumptions and untested things written down
