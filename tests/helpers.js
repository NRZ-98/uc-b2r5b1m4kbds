// Fake data only. No real names of places people live beyond the two home cities, no real events.
import { zonedToUtc } from '../public/lib/time.js';
export const L = (y, m, d, h = 0, mi = 0) => zonedToUtc(y, m, d, h, mi, 'Europe/London');
export const B = (y, m, d, h = 0, mi = 0) => zonedToUtc(y, m, d, h, mi, 'Australia/Brisbane');
let n = 0;
export function ev(cal, title, start, end, extra = {}) {
  n++;
  return { id: `e${n}`, uid: `e${n}`, cal, title, start: start.toISOString(), end: end.toISOString(), allDay: false, location: '', ...extra };
}
export function memKV() {
  const m = new Map();
  let writes = 0;
  return {
    m,
    get writes() { return writes; },
    async get(k, type) { const v = m.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { writes++; m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
