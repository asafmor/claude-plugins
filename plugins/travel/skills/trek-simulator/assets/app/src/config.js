/** What the data build says about this trek (public/data/trek.json). */
export const TREK = await (await fetch('data/trek.json')).json();
export const WORLD = TREK.world; // lat, lon: centre; root, far: half sizes in metres; lmax: finest tile level; lo, st: height packing; top: highest point
const look = TREK.look ?? {};
/** where trees stop, in metres: meadows get rougher and stonier around and above it */
export const TREELINE = look.treeline ?? 1900;
/** below this altitude bare flat ground is drawn as tarmac and yards, above it as gravel */
export const URBAN = look.urban ?? -1e4;
/** a number as a GLSL float */
export const f = n => (Number.isInteger(n) ? n + '.' : String(n));

const feet = TREK.units === 'imperial';
export const num = n => Math.round(n).toLocaleString('en-US');
export const alt = (m, unit = true) => num(feet ? m * 3.28084 : m) + (unit ? (feet ? '\u00a0ft' : '\u00a0m') : '');
export const dist = km => (feet ? km * 0.621371 : km).toFixed(1) + (feet ? '\u00a0mi' : '\u00a0km');
const tz = TREK.timezone ?? 'UTC';
export const hm = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
export const dm = d => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz });
/** text from trek.yaml goes into the page as text, never as markup */
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
