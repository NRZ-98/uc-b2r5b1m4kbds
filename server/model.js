// Loads what both people's status depends on, and answers "is this person asleep now?".
import { getJSON, K } from './kv.js';
import { settingsFor, PERSON_IDS } from '../public/config/people.js';
import { buildIntervals, statusAt } from '../public/lib/status.js';
import { placeTimeline } from '../public/lib/travel.js';
import { DAY } from '../public/lib/time.js';

export async function loadEvents(kv) {
  const out = [];
  for (const c of ['naim', 'annaliese', 'joint']) {
    const cache = await getJSON(kv, K.cal(c), null);
    if (cache?.events) out.push(...cache.events);
  }
  return out;
}

export async function loadPeople(kv) {
  const people = {};
  for (const id of PERSON_IDS) {
    const saved = await getJSON(kv, K.settings(id), {});
    const awake = await kv.get(K.awake(id));
    people[id] = { settings: settingsFor(id, saved), awakeAt: awake ? Number(awake) : null };
  }
  return people;
}

export function intervalsFor(person, events, now) {
  const s = person.settings;
  const tl = placeTimeline(s.id, s.home, events, s.tzOverride ? { tz: s.tzOverride } : null);
  return buildIntervals(s, events, now - 2 * DAY, now + 3 * DAY, tl, person.awakeAt);
}

export function asleepChecker(people, events, now) {
  const cache = {};
  return (id, t = now) => {
    cache[id] ||= intervalsFor(people[id], events, now);
    return statusAt(cache[id], t).kind === 'sleep';
  };
}
