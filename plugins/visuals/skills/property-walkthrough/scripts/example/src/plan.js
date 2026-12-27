// The property as data. Everything else (geometry, light, collisions, cutaway, camera, film) reads this file, so a corrected measurement is one edit.
// This flat and its documents are invented. Metres: x right on the plan, z down on the plan, y up, origin in the inner corner top left.
// Behind each number stands where it comes from: P = printed in the documents, M = measured on the plan, A = assumed. The A's go into the report to the client.
export const H = 2.65; // P. The bathroom has 2.40 P: ROOMS.h

/** solid walls [x0, x1, z0, z1, outward normal]. All M: outer 0.25, inner 0.10. They touch and never overlap */
export const WALLS = {
  north: [-0.25, 6.45, -0.25, 0, [0, -1]],
  west: [-0.25, 0, 0, 7.5, [-1, 0]],
  east: [6.2, 6.45, 0, 3.8, [1, 0]],
  corner: [5.75, 6.45, 3.8, 4.05, [0, 1]],
  mid: [0, 3.4, 3.8, 3.9, null],
  midBath: [3.4, 5.75, 3.8, 4.05, null],
  bathWest: [3.4, 3.5, 4.05, 5.7, null],
  bathEast: [5.5, 5.75, 4.05, 5.95, [1, 0]],
  bathSouth: [3.65, 5.5, 5.7, 5.95, [0, 1]],
  bedEast: [3.4, 3.65, 5.7, 7.5, [1, 0]],
  bedSouth: [-0.25, 3.65, 7.5, 7.75, [0, 1]],
};
export const WALL_ID = Object.keys(WALLS); // the index is what shaders see. WALL_ID.length: never cut. WALL_ID.length + 1: ceilings
export const NEVER = WALL_ID.length,
  CEILING = NEVER + 1;
/** outer walls that go down only to hip height, like inner ones: a short end of an inner wall that sticks out */
export const HIP = ['corner'];

/** holes in walls. a..b along the wall in world coordinates (x or z, whichever way the wall runs). Widths M */
export const OPENINGS = [
  { wall: 'north', a: 1.4, b: 3.8, y0: 0, y1: 2.4, glass: true }, // height P. A: that THIS one is the terrace door (it is the wider one)
  { wall: 'east', a: 1.0, b: 3.2, y0: 0.85, y1: 2.4, glass: true }, // not in the specification at all. A: sill and head like the other windows
  { wall: 'bedSouth', a: 0.9, b: 2.5, y0: 0.85, y1: 2.4, glass: true }, // sill P, head A
  { wall: 'mid', a: 0.35, b: 1.2, y0: 0, y1: 2.05, glass: false }, // height P
  { wall: 'bathWest', a: 4.05, b: 4.8, y0: 0, y1: 2.05, glass: false }, // M
];

/** rooms, and the wall or walls behind each side. n: z = z0, s: z = z1, w: x = x0, e: x = x1. h: a lower ceiling. feature: another paint on one side */
export const ROOMS = [
  { id: 'living', x: [0, 6.2], z: [0, 3.8], sides: { n: 'north', s: ['mid', 'midBath', 'corner'], w: 'west', e: 'east' }, paint: '#f4f3f0' },
  {
    id: 'bedroom',
    x: [0, 3.4],
    z: [3.9, 7.5],
    sides: { n: 'mid', s: 'bedSouth', w: 'west', e: ['midBath', 'bathWest', 'bedEast'] },
    paint: '#f4f3f0',
    feature: { w: '#96a591' },
  }, // P: one sage wall. A: which one
  {
    id: 'bath',
    x: [3.5, 5.5],
    z: [4.05, 5.7],
    h: 2.4,
    sides: { n: 'midBath', s: ['bedEast', 'bathSouth'], w: 'bathWest', e: 'bathEast' },
    paint: '#f4f3f0',
    floor: 'tile',
  },
];

/** furniture and fittings: k names a model in pieces.js, x z the centre of its footprint, r the turn around y. At r = 0 the front faces +z, so it faces (sin r, cos r). wall: cut away together with this wall */
const { PI } = Math;
export const LAYOUT = [
  { k: 'sofa', x: 4.85, z: 3.34, r: PI }, // P 2.00 x 0.90. Drawn across the terrace door, so moved. That goes into the report too
  { k: 'table', x: 2.95, z: 1.85 }, // P round 0.90
  { k: 'chair', x: 2.33, z: 1.85, r: PI / 2 },
  { k: 'chair', x: 3.57, z: 1.85, r: -PI / 2 },
  { k: 'kitchen', x: 0.3, z: 1.2, r: PI / 2 }, // P 2.40 run on the short wall by the entrance. The drawing says otherwise: ask
  { k: 'bed', x: 1.095, z: 6.0, r: PI / 2 }, // P 1.60 x 2.00
  { k: 'entrance', x: 0.02, z: 3.05, r: PI / 2, wall: 'west' }, // A: no entrance is drawn. The only short wall that is free
  { k: 'leafBed', x: 0.33, z: 4.33, r: PI / 2, wall: 'mid' }, // A: all swings
  { k: 'leafBath', x: 3.885, z: 4.09, r: 0, wall: 'midBath' },
  { k: 'basin', x: 3.8, z: 5.49, r: PI }, // A: all bathroom fittings
  { k: 'wc', x: 4.33, z: 5.43, r: PI },
  { k: 'flush', x: 4.33, z: 5.696, r: PI, wall: 'bathSouth' },
  { k: 'shower', x: 5.05, z: 4.875, wall: 'bathEast' },
  { k: 'bathlamp', x: 4.3, z: 4.85, wall: 'ceiling' },
];
/** footprints for the layout check (../../layout.mjs): width x and depth z at r = 0, or a radius. seat: someone sits there; pull: a chair that must slide back; under: a table that such chairs slide under; flat: walk over it; lid: a hollow piece this high, closed at the cut in the cutaway */
export const SIZE = {
  sofa: { w: 2.0, d: 0.9, seat: true },
  table: { r: 0.45, under: true },
  chair: { w: 0.44, d: 0.48, seat: true, pull: true },
  kitchen: { w: 2.4, d: 0.6 },
  bed: { w: 1.78, d: 2.17 },
  entrance: { w: 0.98, d: 0.04 },
  leafBed: { w: 0.84, d: 0.04, lid: 2.03 },
  leafBath: { w: 0.74, d: 0.04, lid: 2.03 },
  basin: { w: 0.5, d: 0.42 },
  wc: { w: 0.36, d: 0.56 },
  flush: { w: 0.24, d: 0.01, flat: true },
  shower: { w: 0.9, d: 1.65, flat: true },
  bathlamp: { r: 0.15, flat: true },
};
/** ways that must stay open, with the least width in metres. Keep both ends at least half that width away from walls and furniture */
export const ROUTES = [
  { name: 'entrance to bedroom', from: [0.7, 3.1], to: [0.78, 4.6], min: 0.75 },
  { name: 'entrance to terrace door', from: [0.7, 3.1], to: [1.9, 0.5], min: 0.75 },
  { name: 'entrance to sofa', from: [0.7, 3.1], to: [4.85, 2.35], min: 0.75 },
  { name: 'kitchen to table', from: [1.15, 1.2], to: [2.95, 2.8], min: 0.75 },
  { name: 'bedroom door to bath', from: [0.78, 4.6], to: [4.05, 4.75], min: 0.65 },
  { name: 'around the bed to the window', from: [0.78, 4.6], to: [2.75, 7.1], min: 0.55 },
];
// Up on the plan is east, so right is south and down is west.
// A: afternoon, sun in the south-west, bearing 235, 35 degrees high. It enters the right-hand living room window and the bedroom.
export const SUN = { dir: [0.47, 0.574, 0.671], light: [58, 52, 44] };
export const START = { x: 0.75, z: 3.15, yaw: 1.95 }; // just inside the assumed entrance

/** things that belong to the openings: window frames and door linings */
export const FITTINGS = OPENINGS.map((o) => {
  const [x0, x1, z0, z1] = WALLS[o.wall],
    alongX = x1 - x0 > z1 - z0,
    m = (o.a + o.b) / 2;
  return {
    k: o.glass ? 'window' : 'lining',
    x: alongX ? m : (x0 + x1) / 2,
    z: alongX ? (z0 + z1) / 2 : m,
    r: alongX ? 0 : PI / 2,
    wall: o.wall,
    w: o.b - o.a,
    y0: o.y0,
    y1: o.y1,
    t: alongX ? z1 - z0 : x1 - x0,
  };
});

/** solid stretches of a wall next to its openings: [[from, to], ...]. atFloor: the wall under a window counts as solid, for skirting */
export function stretches(id, atFloor) {
  const [x0, x1, z0, z1] = WALLS[id],
    alongX = x1 - x0 > z1 - z0;
  let at = alongX ? x0 : z0;
  const end = alongX ? x1 : z1,
    out = [];
  for (const o of OPENINGS.filter((q) => q.wall === id && !(atFloor && q.y0)).sort((p, q) => p.a - q.a)) {
    out.push([at, o.a]);
    at = o.b;
  }
  return { alongX, list: [...out, [at, end]].filter(([a, b]) => b > a) };
}
