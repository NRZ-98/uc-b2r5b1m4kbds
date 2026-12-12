// Where each person is: home zone and city, changed by travel events.
// Rule (plan section 7.11): use the travel event's end time zone if set; otherwise take the
// destination city from the title or location and look up its zone. The new zone applies
// from arrival (the event's end) until the next travel event. A manual override always wins.
import { citiesInText, cityForZone } from './cities.js';
import { hasKeyword } from './match.js';
import { isValidZone, dayKey, daysBetweenKeys } from './time.js';
import { TRAVEL_KEYWORDS } from '../config/people.js';

export function isTravel(ev, keywords = TRAVEL_KEYWORDS) {
  return ev.kind === 'travel' || hasKeyword(ev.title, keywords);
}

/** Which people an event belongs to. */
export function ownersOf(ev) {
  return ev.cal === 'joint' ? ['naim', 'annaliese'] : [ev.cal];
}

/** Destination { tz, city } of a travel event, or null if it cannot be told. */
export function destinationOf(ev) {
  const text = `${ev.title || ''}`;
  const arrow = /(?:\bto\b|→|->|–>|=>)\s*/i;
  const pickCity = (s) => {
    if (!s) return null;
    const m = arrow.exec(s);
    if (m) {
      const after = citiesInText(s.slice(m.index + m[0].length));
      if (after.length) return after[0].city;
    }
    const all = citiesInText(s);
    return all.length ? all[all.length - 1].city : null;
  };
  const fromTitle = pickCity(text) || pickCity(ev.location);
  if (ev.endTz && isValidZone(ev.endTz) && ev.endTz !== ev.tz) {
    const city = fromTitle && fromTitle.tz === ev.endTz ? fromTitle : cityForZone(ev.endTz);
    return { tz: ev.endTz, city: city ? city.name : ev.endTz };
  }
  if (fromTitle) return { tz: fromTitle.tz, city: fromTitle.name };
  if (ev.endTz && isValidZone(ev.endTz)) {
    const c = cityForZone(ev.endTz);
    return { tz: ev.endTz, city: c ? c.name : ev.endTz };
  }
  return null;
}

/**
 * The places a person is at over time: [{ from: ms, tz, city }], sorted, starting at home.
 * `override` ({ tz, city? }) wins everywhere.
 */
export function placeTimeline(personId, home, events, override) {
  if (override && override.tz && isValidZone(override.tz)) {
    const c = override.city || (cityForZone(override.tz) || {}).name || override.tz;
    return [{ from: -Infinity, tz: override.tz, city: c, override: true }];
  }
  const legs = events
    .filter((e) => ownersOf(e).includes(personId) && isTravel(e))
    .map((e) => ({ e, dest: destinationOf(e) }))
    .filter((x) => x.dest)
    .sort((a, b) => Date.parse(a.e.end) - Date.parse(b.e.end));
  const out = [{ from: -Infinity, tz: home.tz, city: home.city }];
  for (const { e, dest } of legs) out.push({ from: Date.parse(e.end), tz: dest.tz, city: dest.city, via: e.id });
  return out;
}

export function placeAt(timeline, t) {
  const ms = typeof t === 'number' ? t : t.getTime();
  let cur = timeline[0];
  for (const seg of timeline) if (seg.from <= ms) cur = seg; else break;
  return cur;
}

export const tzAt = (timeline, t) => placeAt(timeline, t).tz;

/**
 * Next time together: the first moment from `now` when both are in the same city.
 * Returns { together: true, since, until } if together now, else { at, days } or null.
 * `days` counts calendar days in viewerTz.
 */
export function nextTogether(tlA, tlB, now, viewerTz) {
  const nowMs = now.getTime();
  const points = [nowMs, ...tlA.map((s) => s.from), ...tlB.map((s) => s.from)]
    .filter((t) => Number.isFinite(t) && t >= nowMs)
    .sort((a, b) => a - b);
  const same = (t) => placeAt(tlA, t).city === placeAt(tlB, t).city;
  if (same(nowMs)) {
    const until = points.find((t) => t > nowMs && !same(t));
    return { together: true, city: placeAt(tlA, nowMs).city, until: until ? new Date(until) : null };
  }
  const at = points.find((t) => same(t));
  if (at === undefined) return null;
  return {
    together: false,
    at: new Date(at),
    city: placeAt(tlA, at).city,
    days: daysBetweenKeys(dayKey(now, viewerTz), dayKey(new Date(at), viewerTz)),
  };
}
