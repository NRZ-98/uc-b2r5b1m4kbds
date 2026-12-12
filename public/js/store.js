// App state: loads /api/state, keeps the last good copy on this phone, and works out
// each person's place, status and intervals.
import { settingsFor, PERSON_IDS, other } from '../config/people.js';
import { placeTimeline, placeAt } from '../lib/travel.js';
import { buildIntervals } from '../lib/status.js';
import { DAY } from '../lib/time.js';

export const CACHE_KEY = 'zolz.lastState';

/**
 * Load state. Returns { mode, state }:
 *   live      fresh from the server
 *   offline   the server could not be reached: last good data (or none)
 *   loggedout the login has expired: no data shown, saved copy deleted
 *   demo      fake data (explicit ?demo, or no API on this host)
 */
export async function loadState({ fetchImpl = fetch, storage = localStorage, demo = false, fake } = {}) {
  if (demo) return { mode: 'demo', state: fake() };
  let res;
  try {
    res = await fetchImpl('/api/state', { credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' }, cache: 'no-store' });
  } catch {
    return fromCache(storage);
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) {
    storage.removeItem(CACHE_KEY);
    return { mode: 'loggedout', state: null };
  }
  if (res.status === 404 && fake) return { mode: 'demo', state: fake() };
  if (!res.ok) return fromCache(storage);
  let state;
  try { state = await res.json(); } catch { return fromCache(storage); }
  try { storage.setItem(CACHE_KEY, JSON.stringify(state)); } catch { /* storage full: fine */ }
  return { mode: 'live', state };
}

function fromCache(storage) {
  try {
    const s = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
    return { mode: 'offline', state: s };
  } catch { return { mode: 'offline', state: null }; }
}

/** Everything the screens need about both people at `now`. */
export function buildModel(state, now = Date.now()) {
  const events = state.events || [];
  const people = {};
  for (const id of PERSON_IDS) {
    const saved = state.people?.[id]?.saved || {};
    const s = settingsFor(id, saved);
    const tl = placeTimeline(id, s.home, events, s.tzOverride ? { tz: s.tzOverride } : null);
    const awakeAt = state.people?.[id]?.awakeAt || null;
    people[id] = {
      id, name: s.name, settings: s, timeline: tl, awakeAt,
      place: placeAt(tl, now),
      intervals: buildIntervals(s, events, now - 2 * DAY, now + 5 * DAY, tl, awakeAt),
    };
  }
  const me = PERSON_IDS.includes(state.me) ? state.me : 'naim';
  return { now, events, people, me, them: other(me), trips: state.trips || [], sync: state.sync || {}, setup: state.setup || {} };
}
