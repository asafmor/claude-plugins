// npm run check: the data build hangs together: clock, distances, timeline, places, tiles
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Journey } from '../src/journey.js';
const D = new URL('../public/data/', import.meta.url),
  read = f => JSON.parse(fs.readFileSync(new URL(f, D))),
  J = new Journey(read('journey.json')),
  T = read('trek.json'),
  hm = c =>
    J.date(c).toLocaleString('en-GB', {
      timeZone: T.timezone ?? 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
J.legs.forEach((l, i) => {
  let s = 0;
  for (let k = 1; k < l.n; k++) {
    assert.ok(l.t[k] >= l.t[k - 1], l.id + ': time runs backwards');
    s += Math.hypot(l.x[k] - l.x[k - 1], l.z[k] - l.z[k - 1]);
  }
  assert.ok(Math.abs(s / l.len - 1) < 0.02, `${l.id}: drawn length ${s.toFixed(0)} m, but ${l.len.toFixed(0)} m by steps`);
  assert.ok(Math.max(...l.x.map(Math.abs), ...l.z.map(Math.abs)) < T.world.root, l.id + ' leaves the detailed map');
  const p = J.legs[i - 1],
    gap = p && Math.hypot(l.x[0] - p.x[p.n - 1], l.z[0] - p.z[p.n - 1]);
  if (p) {
    assert.ok(l.t0 >= p.t1 - 1e-6, `${l.id} starts before ${p.id} ends`);
    if (gap > 150) console.warn(`  ${l.id} (${l.frm}) starts ${gap.toFixed(0)} m from where ${p.id} (${p.to}) ended`);
  }
  const steep = l.kind === 'walk' ? Math.max(...l.y.slice(15).map((y, k) => Math.abs(y - l.y[k]) / (15 * l.step))) : 0;
  console.log(
    `${l.id.padEnd(6)} ${l.kind.padEnd(8)} ${hm(l.t0)}  ${String(l.km).padStart(5)} km  +${l.up} -${l.down} m  ${l.frm} > ${l.to}${steep > 1.2 ? '   steepest 30 m: ' + ((Math.atan(steep) * 180) / Math.PI).toFixed(0) + ' degrees' : ''}`,
  );
});
for (let c = J.start; c < J.end; c += 7.3) {
  const s = J.at(c);
  if (s.rest) continue;
  const w = J.toW(c),
    b = J.at(J.fromW(w));
  assert.ok(b.p.distanceTo(s.p) < 80, `timeline round trip at ${hm(c)}: ${b.p.distanceTo(s.p).toFixed(0)} m`);
  assert.ok(w >= 0 && w <= J.W);
}
const tiles = read('tiles.json');
let missing = 0,
  n = 0;
for (const L in tiles) for (const t of tiles[L]) (n++, fs.existsSync(new URL(`tiles/${L}/${t}.bin`, D)) || missing++);
assert.equal(missing, 0, missing + ' map tiles are missing: run the tiles step again');
for (const f of [
  'overview.bin',
  'overview.webp',
  'trees.bin',
  'buildings.bin',
  'streams.bin',
  'lakes.json',
  'pois.json',
  'places.json',
  'detail.bin',
  'flora.webp',
  'sky/stbn.bin',
  'sky/stars.bin',
])
  assert.ok(fs.existsSync(new URL(f, D)), f + ' is missing');
for (const s of T.film ?? [])
  assert.ok(
    J.legs.some(l => l.id === s.leg),
    `film shot on leg "${s.leg}": there are ${J.legs.map(l => l.id)}`,
  );
console.log(`ok: ${J.days.length} days, ${read('places.json').length} places, ${n} fine map tiles`);
