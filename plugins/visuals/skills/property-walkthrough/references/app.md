# Interface, editor, handing over

## Interface

Build only what was asked. What visitors used most: modes, designs, time of day, lamps, then moving furniture.

- One slim bar, big targets, words next to icons. An icon must show the thing: a paintbrush for "change the furniture" confused people, a sofa did not.
- Name designs neutrally. Contract words ("as contracted") are ugly on a screen that buyers see.
- Short hints at the first use of a mode, gone after the first action.
- Everything on a phone too: the panel at the bottom, one hand.
- Colour, text and button contrast stay readable over a bright and over a dark room.
- After every action refresh what depends on it. Undo buttons that stay grey after a drag, and labels that stay when their object is gone, were the most common small faults.

## Editor

- Select by ray, outline the piece, show its name and size. Drag on the floor with a snap to walls (2 cm gap) and to 15° steps; free with a key held.
- Red outline when it overlaps, but let people do it. Say what is wrong instead of refusing.
- Swap by category, recolour per slot, add, delete, turn, pictures on walls with the user's own images, paint per wall, finishes per room.
- New pieces go to the nearest free place that is in view, never into the middle of a table.
- Undo and redo for everything, as a list of small states (plain JSON of the design).
- Named versions in `localStorage`, with a question before deleting, and export and import as a file, because `localStorage` of a local HTML file is easily lost.
- A design is data: list of pieces with name, position, rotation, slots, plus wall colours and finishes. The designs that come with the app use the same format.

## Quality settings

People who play games know them; the others need "Auto". Low, Medium, High, Ultra, then single options: resolution, smooth edges, sun shadows, mirrors, texture sharpness, light after a change, sharpening while still, glow, frame limit, show frame rate, invert dragging. All without rebuilding shaders (`speed.md`).

## Photos and tour

- A photo button that draws at 3840 pixels wide with 48 or more added frames, metered for the current view, saved as JPEG.
- A tour of 30 to 60 seconds along a smooth path. Keep it in the widest free lane, look ahead, slow down at views. Any key ends it.

## One file

`single.mjs` turns the build into one HTML file. It needs all assets requested through one function (`at()` in the example), because a page opened from disk cannot fetch its neighbours. The original was 105 MB: 63 MB of app, models, textures and panoramas, the rest finished light. It opens in 2 to 4 seconds from disk. For the web, serve the normal build instead and let it load in parts.

Open the final file in the user's browser by double click, not from your server. Test it with the network off.

## What to hand over

- The app, the stills, the film, and a README for a person who does not know 3D: how to open it, controls, what is assumed, what is known to be weak, credits for all assets.
- In the message to the user: what changed, what was tested and where, what was not tested, what you would do next. No jargon; explain waiting times in everyday words, for example "the computer follows millions of light rays through the flat, so that the light is real, and does that once for each design and time of day".
- Keep the tools until the user is really done. After a clean-up on request, the next round of changes needed the furniture scripts again, and they had to be rebuilt from the log. If asked to delete working files, say which ones the next change would need.
- Never put private documents, names or the address into the app, the file names or a public repository, unless the user wants that.
