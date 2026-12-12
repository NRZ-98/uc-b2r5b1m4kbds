// iCloud CalDAV, private: each person's Apple ID with an app-specific password named "Zolz",
// stored only as Cloudflare secrets (ICLOUD_ID_*, ICLOUD_APP_PASSWORD_*). Never logged.
// Reading uses tsdav (discovery follows iCloud's per-account server redirect).
// Writing one event is a single PUT or DELETE, so the Pages Functions stay light.
import { createAccount, fetchCalendars, fetchCalendarObjects } from 'tsdav';

export const ICLOUD = 'https://caldav.icloud.com';

export class AuthError extends Error {
  constructor(person) { super(`Apple rejected the password for ${person}`); this.person = person; this.auth = true; }
}

export function credentials(env, person) {
  const P = person.toUpperCase();
  const username = env[`ICLOUD_ID_${P}`], password = env[`ICLOUD_APP_PASSWORD_${P}`];
  return username && password ? { username, password } : null;
}

export function basicAuth({ username, password }) {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return { authorization: `Basic ${btoa(s)}` };
}

/** A fetch that throws AuthError on 401/403, so a wrong password is never mistaken for "no events". */
export function guardedFetch(person, baseFetch = fetch) {
  return async (input, init) => {
    const res = await baseFetch(input, init);
    if (res.status === 401 || res.status === 403) throw new AuthError(person);
    return res;
  };
}

/** Discover the account's principal and calendar home (follows the per-account redirect). */
export async function discover(env, person, baseFetch = fetch) {
  const creds = credentials(env, person);
  if (!creds) return null;
  const f = guardedFetch(person, baseFetch);
  const account = await createAccount({
    account: { serverUrl: ICLOUD, accountType: 'caldav', credentials: creds },
    headers: basicAuth(creds),
    fetch: f,
  });
  if (!account.homeUrl) throw new Error(`No calendar home found for ${person}`);
  return { serverUrl: account.serverUrl, rootUrl: account.rootUrl, principalUrl: account.principalUrl, homeUrl: account.homeUrl };
}

/** Calendars (VEVENT only) with their ctag, from a discovered account. */
export async function listCalendars(env, person, account, baseFetch = fetch) {
  const creds = credentials(env, person);
  const cals = await fetchCalendars({
    account: { ...account, accountType: 'caldav', credentials: creds },
    headers: basicAuth(creds),
    fetch: guardedFetch(person, baseFetch),
  });
  return cals
    .filter((c) => !c.components || c.components.includes('VEVENT'))
    .map((c) => ({ url: c.url, displayName: typeof c.displayName === 'string' ? c.displayName : '', ctag: c.ctag || c.syncToken || null }));
}

/** Raw objects of a calendar in a time window: [{ url, etag, data }] */
export async function fetchObjects(env, person, calendar, start, end, baseFetch = fetch) {
  const creds = credentials(env, person);
  return fetchCalendarObjects({
    calendar: { url: calendar.url, components: ['VEVENT'] },
    timeRange: { start: start.toISOString(), end: end.toISOString() },
    headers: basicAuth(creds),
    fetch: guardedFetch(person, baseFetch),
  });
}

/** PUT one event into a calendar. With etag: update only if unchanged. Without: create only if new. */
export async function putEvent(env, person, calendarUrl, uid, ics, etag = null, baseFetch = fetch) {
  const url = new URL(`${encodeURIComponent(uid)}.ics`, calendarUrl.endsWith('/') ? calendarUrl : `${calendarUrl}/`).toString();
  return putEventAt(env, person, url, ics, etag, baseFetch);
}

/** PUT one event at an exact address. */
export async function putEventAt(env, person, url, ics, etag = null, baseFetch = fetch) {
  const creds = credentials(env, person);
  if (!creds) throw new Error(`No Apple password stored for ${person}`);
  const res = await guardedFetch(person, baseFetch)(url, {
    method: 'PUT',
    headers: { ...basicAuth(creds), 'content-type': 'text/calendar; charset=utf-8', ...(etag ? { 'if-match': etag } : { 'if-none-match': '*' }) },
    body: ics,
  });
  if (!res.ok) throw new Error(`Apple Calendar refused the change (${res.status})`);
  return { href: url, etag: res.headers.get('etag') };
}

export async function deleteEvent(env, person, href, etag = null, baseFetch = fetch) {
  const creds = credentials(env, person);
  const res = await guardedFetch(person, baseFetch)(href, { method: 'DELETE', headers: { ...basicAuth(creds), ...(etag ? { 'if-match': etag } : {}) } });
  if (!res.ok && res.status !== 404) throw new Error(`Apple Calendar refused the delete (${res.status})`);
}

/**
 * Which calendars are Naim's, Annaliese's and Joint, by display name, from the CALENDAR_MAP
 * secret, e.g. {"naim":{"calendars":["Home"],"work":["Work"]},"annaliese":{"calendars":["Home"],"work":["Shifts"]},"joint":"Joint"}
 * The Joint calendar is reached through Naim's account. Without the secret: every calendar in each
 * account is that person's, and the one called "Joint" is joint.
 */
export function calendarMap(env) {
  let m = {};
  try { m = env.CALENDAR_MAP ? JSON.parse(env.CALENDAR_MAP) : {}; } catch { m = {}; }
  return {
    naim: { calendars: m.naim?.calendars || null, work: m.naim?.work || [] },
    annaliese: { calendars: m.annaliese?.calendars || null, work: m.annaliese?.work || [] },
    joint: m.joint || 'Joint',
  };
}

/** Pick the calendars to read: [{ key: 'naim'|'annaliese'|'joint', person (account), url, displayName, ctag, work }] */
export function selectCalendars(map, listed) {
  const out = [];
  const lc = (s) => String(s || '').trim().toLowerCase();
  for (const person of ['naim', 'annaliese']) {
    for (const c of listed[person] || []) {
      const name = lc(c.displayName);
      if (name === lc(map.joint)) {
        if (person === 'naim') out.push({ key: 'joint', person, ...c, work: false });
        continue; // the shared Joint calendar also shows in Annaliese's account: read it once
      }
      const mine = map[person];
      const isWork = mine.work.some((w) => lc(w) === name);
      const listedAsMine = !mine.calendars || mine.calendars.some((w) => lc(w) === name);
      if (isWork || listedAsMine) out.push({ key: person, person, ...c, work: isWork });
    }
  }
  return out;
}

/** The calendar new events go into for each choice (first listed calendar of that person). */
export function writeTarget(map, accounts, choice) {
  const person = choice === 'annaliese' ? 'annaliese' : 'naim';
  const cals = (accounts?.[person]?.calendars || []);
  const lc = (s) => String(s || '').trim().toLowerCase();
  if (choice === 'joint') return { person: 'naim', cal: cals.find((c) => lc(c.displayName) === lc(map.joint)) };
  const preferred = map[person].calendars ? map[person].calendars[0] : null;
  const pick = cals.find((c) => preferred && lc(c.displayName) === lc(preferred))
    || cals.find((c) => lc(c.displayName) !== lc(map.joint) && !map[person].work.some((w) => lc(w) === lc(c.displayName)));
  return { person, cal: pick };
}
