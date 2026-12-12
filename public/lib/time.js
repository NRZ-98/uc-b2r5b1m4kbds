// Time-zone helpers built only on Intl. No libraries, no network.
// Shared by the browser, the Pages Functions and the cron Worker.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

const fmtCache = new Map();
function partsFormatter(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try { partsFormatter(tz); return true; } catch { return false; }
}

/** Wall-clock parts of an instant in a zone. wd: 0 = Sunday. */
export function parts(date, tz) {
  const o = {};
  for (const p of partsFormatter(tz).formatToParts(date)) o[p.type] = p.value;
  const y = +o.year, m = +o.month, d = +o.day;
  return { y, m, d, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Minutes the zone is ahead of UTC at that instant. */
export function offsetMinutes(date, tz) {
  const t = Math.floor(date.getTime() / 1000) * 1000;
  const p = parts(new Date(t), tz);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - t) / MIN);
}

/** The instant when the wall clock in tz shows y-m-d h:mi. Handles DST gaps and overlaps. */
export function zonedToUtc(y, m, d, h = 0, mi = 0, tz = 'UTC') {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off1 = offsetMinutes(new Date(guess), tz);
  let t = guess - off1 * MIN;
  const off2 = offsetMinutes(new Date(t), tz);
  if (off2 !== off1) t = guess - off2 * MIN;
  return new Date(t);
}

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' for the local day of an instant. */
export function dayKey(date, tz) {
  const p = parts(date, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** Add n days to a day key, calendar-wise. */
export function addDaysKey(key, n) {
  const { y, m, d } = parseDayKey(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function weekdayOfKey(key) {
  const { y, m, d } = parseDayKey(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Whole calendar days from key a to key b. */
export function daysBetweenKeys(a, b) {
  const A = parseDayKey(a), B = parseDayKey(b);
  return Math.round((Date.UTC(B.y, B.m - 1, B.d) - Date.UTC(A.y, A.m - 1, A.d)) / DAY);
}

/** Start of the local day of key in tz. */
export function startOfDayKey(key, tz) {
  const { y, m, d } = parseDayKey(key);
  return zonedToUtc(y, m, d, 0, 0, tz);
}

/** 'HH:MM' -> minutes after midnight. */
export function hhmm(str) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** Instant at minutes-after-midnight on day key in tz. */
export function atMinutes(key, minutes, tz) {
  const { y, m, d } = parseDayKey(key);
  const extraDays = Math.floor(minutes / 1440);
  const rest = minutes - extraDays * 1440;
  const k = extraDays ? addDaysKey(key, extraDays) : key;
  const p = parseDayKey(k);
  return zonedToUtc(p.y, p.m, p.d, Math.floor(rest / 60), rest % 60, tz);
}

export function fmtTime(date, tz) {
  const p = parts(date, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDay(date, tz) {
  const p = parts(date, tz);
  return `${WD[p.wd]} ${p.d} ${MON[p.m - 1]}`;
}
export function fmtDayKey(key) {
  const { y, m, d } = parseDayKey(key);
  return `${WD[weekdayOfKey(key)]} ${d} ${MON[m - 1]}`;
}
export const MONTHS = MON;
export const WEEKDAYS = WD;

/** "1h 20m", "45m", "3d". */
export function fmtDuration(ms) {
  const mins = Math.max(0, Math.round(ms / MIN));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h < 48) return m ? `${h}h ${m}m` : `${h}h`;
  return `${Math.round(h / 24)}d`;
}

/** Signed hours between two zones at an instant, e.g. +10 or -11. */
export function zoneGapHours(date, fromTz, toTz) {
  return (offsetMinutes(date, toTz) - offsetMinutes(date, fromTz)) / 60;
}
