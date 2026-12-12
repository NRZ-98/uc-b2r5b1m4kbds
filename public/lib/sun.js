// Sunrise and sunset worked out on the phone (the standard sunrise equation).
// No third-party script and no network call. Accurate to a minute or two.
import { dayKey, parseDayKey, parts, hhmm } from './time.js';
import { cityForZone } from './cities.js';

const RAD = Math.PI / 180;
const J1970 = 2440587.5;
const J2000 = 2451545;
const toJulian = (ms) => ms / 86_400_000 + J1970;
const fromJulian = (j) => new Date((j - J1970) * 86_400_000);

/**
 * Sunrise and sunset for the local calendar day `key` at lat/lon.
 * Returns { rise, set } as Dates, or { polar: 'day' | 'night' }.
 */
export function sunTimes(key, lat, lon) {
  const { y, m, d } = parseDayKey(key);
  // Local solar noon is near 12:00 - lon/15 hours UTC.
  const noonUtc = Date.UTC(y, m - 1, d, 12) - (lon / 15) * 3_600_000;
  const n = Math.round(toJulian(noonUtc) - J2000 - 0.0009 + lon / 360);
  const jStar = n + 0.0009 - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const Mr = M * RAD;
  const C = 1.9148 * Math.sin(Mr) + 0.02 * Math.sin(2 * Mr) + 0.0003 * Math.sin(3 * Mr);
  const lambda = ((M + C + 180 + 102.9372) % 360) * RAD;
  const jTransit = J2000 + jStar + 0.0053 * Math.sin(Mr) - 0.0069 * Math.sin(2 * lambda);
  const sinDec = Math.sin(lambda) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
  if (cosW > 1) return { polar: 'night' };
  if (cosW < -1) return { polar: 'day' };
  const w = Math.acos(cosW) / RAD;
  return { rise: fromJulian(jTransit - w / 360), set: fromJulian(jTransit + w / 360) };
}

/** Coordinates to use for daylight: the phone's location, else the zone's city, else null. */
export function placeFor(tz, coords) {
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) return { lat: coords.lat, lon: coords.lon };
  const c = cityForZone(tz);
  return c ? { lat: c.lat, lon: c.lon } : null;
}

/** True when it is daylight at `date` for a phone in `tz` (optionally at coords). */
export function isDaylight(date, tz, coords) {
  const place = placeFor(tz, coords);
  if (!place) {
    const p = parts(date, tz);
    const mins = p.h * 60 + p.mi;
    return mins >= hhmm('06:00') && mins < hhmm('18:00');
  }
  const t = sunTimes(dayKey(date, tz), place.lat, place.lon);
  if (t.polar) return t.polar === 'day';
  return date >= t.rise && date < t.set;
}

/** Next sunrise or sunset after `date`, so the page can switch exactly then. */
export function nextSunChange(date, tz, coords) {
  const place = placeFor(tz, coords);
  if (!place) return null;
  const key = dayKey(date, tz);
  for (const k of [key, nextKey(key)]) {
    const t = sunTimes(k, place.lat, place.lon);
    if (t.polar) continue;
    if (t.rise > date) return t.rise;
    if (t.set > date) return t.set;
  }
  return null;
}
function nextKey(key) {
  const { y, m, d } = parseDayKey(key);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return t.toISOString().slice(0, 10);
}

/** 'light' or 'dark' for a choice of 'auto' | 'light' | 'dark'. */
export function resolveAppearance(choice, date, tz, coords) {
  if (choice === 'light' || choice === 'dark') return choice;
  return isDaylight(date, tz, coords) ? 'light' : 'dark';
}
