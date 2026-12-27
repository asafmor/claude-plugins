// A film of the example:  node ../film.mjs http://127.0.0.1:5173 /tmp/film scenes.mjs
export const scenes = {
  walk: async (f) => {
    await f.js(() => {
      app.mode = 'walk';
      Object.assign(app.me, { x: 0.8, z: 3.1, yaw: 1.95, pitch: -0.08 });
    });
    await f.skip(1);
    f.say('Afternoon sun in the living room');
    await f.run(3, (t) => f.js((e) => Object.assign(app.me, { x: 0.8 + 1.6 * e, z: 3.1 - 0.05 * e, yaw: 1.95 - 0.3 * e }), t * t * (3 - 2 * t)));
  },
  above: async (f) => {
    await f.p.keyboard.press('Digit2');
    await f.skip(1);
    f.say('Drag to turn');
    await f.to(760, 430);
    await f.drag(980, 400, 1.6);
    await f.run(0.6);
  },
};
