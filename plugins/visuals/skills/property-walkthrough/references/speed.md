# Speed

Measure in the browser the user has. On Windows that means Direct3D 11 through ANGLE, and there the costs are in other places than on Linux or a Mac.

## Shaders: the hidden cost

Building a shader for the first time took 1 to 8 seconds each on Direct3D 11, even with a very fast card. After that the browser remembers it, so *you* never see it again and every new visitor does.

- **Few programs.** Finishes differ by uniforms only. Instead of `#define HAS_MAP`, bind a 1 × 1 white texture and a mix factor. The original app ended at 35 programs, and picking a new fabric or quality level builds none.
- **Never change the number of lights that count.** three.js puts it into every shader. Set `intensity = 0` instead of `visible = false`.
- **Settings must not rebuild.** Quality levels change sizes and uniforms. Check: `renderer.info.programs.length` stays the same through all settings and designs.
- Build everything at the start, together: `renderer.compileAsync(scene, camera)`. Include materials that appear later (plants, glass, sheers) on a hidden dummy mesh, and full-screen passes on a quad *with the same attributes* as the real one, or they are built twice.
- three.js caches programs by material parameters plus `onBeforeCompile.toString()`. Two materials that share the function but patch different text need their own `customProgramCacheKey` or `defines`, or one gets the other's shader.
- Large loops over lamps and dynamic indexing are slow to build in Direct3D. Fixed small limits help.

Measure a first visit: open the app through `remote.mjs` with `?salt`. It changes every shader a little so that no cache knows it. Then read `__slow`. For the example with its Blender furniture: about 2.5 seconds to the first picture normally, 6.4 seconds on a first visit, and 3.8 seconds on a first visit when the light is shipped as a file.

## Work on the graphics card in small portions

- One long draw blocks everything, including other windows. Split light calculation into strips and adapt their size so that each takes 15 to 20 ms.
- Send the next portion only when a fence (`gl.fenceSync`, `clientWaitSync` with 0) says the last one is finished. Without that a queue builds up and the picture freezes for seconds.
- Read results back asynchronously (`readRenderTargetPixelsAsync`). A normal `readPixels` waits for everything in the queue. In tests that wait is useful: a 1-pixel read forces the work to finish.
- A loop of heavy draws that never yields can make the driver reset. Handle `webglcontextlost` with a message and a reload button.

## Loading

- Decode pictures off the main thread: `ImageBitmapLoader` or `createImageBitmap`, and close the bitmap after upload.
- Load what the first view needs, show it, then fetch the rest in the background, the other times of day first.
- Do not start until the first picture is good. A progress bar that moves is fine; two seconds of wrong light are not.

## Switching designs and times of day

- Keep recent results on the graphics card: about 36 MB for the light of one design in the original. Keep 8, 4 or 2, depending on the quality level.
- Preload the light of the other times of day right after a design is shown.
- During the switch hold a copy of the current picture on top, do the work behind it, then dissolve. A click during a switch must not be lost: the last one wins.

Reached that way: a design in 0.2 to 0.9 s (before: 9 to 13), time of day 0.2 to 0.4 s (before: 1.2 to 3.3), lamps in under 0.05 s.

## Frame rate

- Draw only when something changed.
- Levels Low to Ultra plus single options, saved. "Auto" starts at High and steps down when frames take over 30 ms for 1.5 seconds: resolution first, then shadows and edges. Try one step up again later, with growing pauses. If fewer pixels change nothing, the screen itself runs at 30 Hz: give the sharpness back.
- Costs in order, usually: pixels × multisampling, planar mirrors in view (they draw the scene again), an 8192 shadow map that is redrawn for a moving person, reflections.
- A shadow map redraws only when the sun or something solid moved: `shadowMap.autoUpdate = false`.

## Do not fool yourself

- **Another program can fill the graphics memory.** Ultra ran at 3 frames per second, and at 144 after a local AI model on the same card was closed. Look at `nvidia-smi` before believing any number, and do not close the user's programs yourself.
- The first frames after a switch are where stutter lives. An average hides them. Record every frame time for three seconds after each action and look at the longest.
- A headless browser may use a software renderer. Print the name of the graphics card with every measurement; `browser.mjs` does.
- Developer servers with hot reload restart the page in the middle of a test. Set `hmr: false`.
