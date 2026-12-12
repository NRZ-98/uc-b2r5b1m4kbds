// A small iCalendar (RFC 5545) reader and writer for calendar events.
// Reads VEVENTs, time zones by TZID (IANA names, as iCloud uses), all-day events,
// RRULE (DAILY, WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY),
// EXDATE and RECURRENCE-ID overrides. Writes simple events for quick add.
import { zonedToUtc, isValidZone, parts, DAY, MIN } from './time.js';

function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return v.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}
export function escapeText(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;');
}

/** Split "NAME;P=1;Q="a;b":value" into { name, params, value }. */
function parseLine(line) {
  let i = 0, inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) break;
  }
  const head = line.slice(0, i), value = line.slice(i + 1);
  const segs = [];
  let cur = '';
  inQuote = false;
  for (const c of head) {
    if (c === '"') { inQuote = !inQuote; continue; }
    if (c === ';' && !inQuote) { segs.push(cur); cur = ''; } else cur += c;
  }
  segs.push(cur);
  const params = {};
  for (const s of segs.slice(1)) {
    const eq = s.indexOf('=');
    if (eq > 0) params[s.slice(0, eq).toUpperCase()] = s.slice(eq + 1);
  }
  return { name: segs[0].toUpperCase(), params, value };
}

/** Parse a DATE or DATE-TIME value. Returns { date: Date, allDay, tz, wall: {y,m,d,h,mi} } */
export function parseDateValue(value, params = {}, defaultTz = 'UTC') {
  const v = value.trim();
  const dm = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dm || params.VALUE === 'DATE') {
    const [y, m, d] = [+v.slice(0, 4), +v.slice(4, 6), +v.slice(6, 8)];
    return { date: new Date(Date.UTC(y, m - 1, d)), allDay: true, tz: null, wall: { y, m, d, h: 0, mi: 0 } };
  }
  const tm = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(v);
  if (!tm) return null;
  const [y, m, d, h, mi, s] = [+tm[1], +tm[2], +tm[3], +tm[4], +tm[5], +(tm[6] || 0)];
  if (tm[7] === 'Z') return { date: new Date(Date.UTC(y, m - 1, d, h, mi, s)), allDay: false, tz: 'UTC', wall: { y, m, d, h, mi } };
  let tz = params.TZID ? params.TZID.replace(/^\//, '') : defaultTz;
  if (!isValidZone(tz)) tz = defaultTz;
  return { date: zonedToUtc(y, m, d, h, mi, tz), allDay: false, tz, wall: { y, m, d, h, mi } };
}

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * ((+m[2] || 0) * 7 * DAY + (+m[3] || 0) * DAY + (+m[4] || 0) * 3_600_000 + (+m[5] || 0) * MIN + (+m[6] || 0) * 1000);
}

/** Raw VEVENT components from an iCalendar text. */
export function parseComponents(text) {
  const lines = unfold(text).split('\n');
  const events = [];
  let cur = null, depth = 0;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (/^BEGIN:VEVENT$/i.test(line)) { cur = { props: {} }; depth = 0; continue; }
    if (!cur) continue;
    if (/^BEGIN:/i.test(line)) { depth++; continue; }
    if (/^END:VEVENT$/i.test(line) && depth === 0) { events.push(cur); cur = null; continue; }
    if (/^END:/i.test(line)) { depth--; continue; }
    if (depth > 0) continue; // inside VALARM
    const p = parseLine(line);
    (cur.props[p.name] ||= []).push(p);
  }
  return events;
}

const one = (c, n) => (c.props[n] || [])[0];
const text = (c, n) => { const p = one(c, n); return p ? unescapeText(p.value) : ''; };

const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export function parseRRule(v) {
  const r = {};
  for (const part of v.split(';')) {
    const [k, val] = part.split('=');
    if (k && val !== undefined) r[k.toUpperCase()] = val;
  }
  return {
    freq: r.FREQ,
    interval: Math.max(1, +r.INTERVAL || 1),
    count: r.COUNT ? +r.COUNT : null,
    until: r.UNTIL ? parseDateValue(r.UNTIL, {}, 'UTC') : null,
    byday: r.BYDAY ? r.BYDAY.split(',').map((s) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s); return m ? { n: m[1] ? +m[1] : 0, wd: WD[m[2]] } : null; }).filter(Boolean) : null,
    bymonthday: r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null,
    bymonth: r.BYMONTH ? r.BYMONTH.split(',').map(Number) : null,
  };
}

const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const wdOf = (w) => new Date(Date.UTC(w.y, w.m - 1, w.d)).getUTCDay();
const cmpYmd = (a, b) => (a.y - b.y) || (a.m - b.m) || (a.d - b.d);

/** Candidate dates of a monthly BYDAY like 2MO or -1FR within month y-m. */
function monthlyByDay(y, m, byday) {
  const out = [];
  const n = dim(y, m);
  for (const b of byday) {
    const all = [];
    for (let d = 1; d <= n; d++) if (wdOf({ y, m, d }) === b.wd) all.push(d);
    if (b.n === 0) out.push(...all);
    else { const d = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (d) out.push(d); }
  }
  return out.sort((a, b) => a - b).map((d) => ({ y, m, d }));
}

/**
 * Occurrence start wall-dates of a rule, in order, starting at dtstart's wall date.
 * Stops past `limitWall` or after 2000 steps.
 */
function* ruleDates(rule, start, limitWall) {
  const s = { y: start.y, m: start.m, d: start.d };
  let steps = 0;
  if (rule.freq === 'DAILY') {
    for (let i = 0; steps++ < 5000; i += rule.interval) {
      const w = ymd(s.y, s.m, s.d + i);
      if (cmpYmd(w, limitWall) > 0) return;
      if (rule.bymonth && !rule.bymonth.includes(w.m)) continue;
      if (rule.byday && !rule.byday.some((b) => b.wd === wdOf(w))) continue;
      yield w;
    }
  } else if (rule.freq === 'WEEKLY') {
    const days = rule.byday ? rule.byday.map((b) => b.wd) : [wdOf(s)];
    const startWd = (wdOf(s) + 6) % 7; // Monday-based
    const weekStart = ymd(s.y, s.m, s.d - startWd);
    for (let wk = 0; steps++ < 2000; wk += rule.interval) {
      const ws = ymd(weekStart.y, weekStart.m, weekStart.d + wk * 7);
      if (cmpYmd(ws, limitWall) > 0) return;
      const list = days.map((wd) => ymd(ws.y, ws.m, ws.d + ((wd + 6) % 7))).sort(cmpYmd);
      for (const w of list) if (cmpYmd(w, s) >= 0) yield w;
    }
  } else if (rule.freq === 'MONTHLY') {
    for (let k = 0; steps++ < 1200; k += rule.interval) {
      const base = new Date(Date.UTC(s.y, s.m - 1 + k, 1));
      const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1;
      if (cmpYmd({ y, m, d: 1 }, limitWall) > 0) return;
      let list;
      if (rule.byday) list = monthlyByDay(y, m, rule.byday);
      else list = (rule.bymonthday || [s.d]).map((d) => (d < 0 ? dim(y, m) + d + 1 : d)).filter((d) => d >= 1 && d <= dim(y, m)).map((d) => ({ y, m, d }));
      for (const w of list) if (cmpYmd(w, s) >= 0) yield w;
    }
  } else if (rule.freq === 'YEARLY') {
    for (let k = 0; steps++ < 200; k += rule.interval) {
      const y = s.y + k;
      const months = rule.bymonth || [s.m];
      for (const m of months) {
        if (cmpYmd({ y, m, d: 1 }, limitWall) > 0) return;
        const list = rule.byday ? monthlyByDay(y, m, rule.byday) : [{ y, m, d: s.d }].filter((w) => w.d <= dim(y, m));
        for (const w of list) if (cmpYmd(w, s) >= 0) yield w;
      }
    }
  } else {
    yield s;
  }
}

/**
 * Turn iCalendar text into flat event occurrences within [from, to].
 * meta: { cal, href, etag, work, defaultTz }
 */
export function eventsFromICS(ics, from, to, meta = {}) {
  const defaultTz = meta.defaultTz || 'UTC';
  const comps = parseComponents(ics);
  const masters = comps.filter((c) => !one(c, 'RECURRENCE-ID'));
  const overrides = comps.filter((c) => one(c, 'RECURRENCE-ID'));
  const out = [];
  const fromMs = from.getTime(), toMs = to.getTime();

  const build = (c, startDate, endDate, allDay, tz, recurrenceKey) => {
    const cats = (c.props.CATEGORIES || []).flatMap((p) => p.value.split(',')).map((s) => unescapeText(s.trim()));
    const kindProp = text(c, 'X-ZOLZ-KIND');
    const uid = text(c, 'UID');
    const endTzP = one(c, 'X-ZOLZ-END-TZ') ? text(c, 'X-ZOLZ-END-TZ') : (one(c, 'DTEND') && one(c, 'DTEND').params.TZID) || null;
    return {
      id: recurrenceKey ? `${uid}#${recurrenceKey}` : uid,
      uid,
      cal: meta.cal,
      href: meta.href || null,
      etag: meta.etag || null,
      title: text(c, 'SUMMARY') || '(No title)',
      location: text(c, 'LOCATION') || '',
      notes: text(c, 'DESCRIPTION') || '',
      start: startDate.toISOString(),
      end: endDate.toISOString(),
      allDay,
      tz: text(c, 'X-ZOLZ-TZ') || tz || null,
      endTz: endTzP,
      kind: kindProp || (cats.some((x) => /^zolz-travel$/i.test(x)) ? 'travel' : null),
      ai: cats.some((x) => /^zolz-ai$/i.test(x)),
      work: !!meta.work,
      recurring: !!recurrenceKey,
      lastModified: one(c, 'LAST-MODIFIED') ? parseDateValue(one(c, 'LAST-MODIFIED').value, {}, 'UTC').date.toISOString() : null,
      status: text(c, 'STATUS') || null,
    };
  };

  for (const c of masters) {
    const ds = one(c, 'DTSTART');
    if (!ds) continue;
    const start = parseDateValue(ds.value, ds.params, defaultTz);
    if (!start) continue;
    if (/^CANCELLED$/i.test(text(c, 'STATUS'))) continue;
    let duration;
    const de = one(c, 'DTEND');
    const du = one(c, 'DURATION');
    if (de) { const e = parseDateValue(de.value, de.params, defaultTz); duration = e ? e.date - start.date : 0; }
    else if (du) duration = parseDuration(du.value) ?? 0;
    else duration = start.allDay ? DAY : 0;
    if (duration < 0) duration = 0;

    const rr = one(c, 'RRULE');
    if (!rr) {
      const e = new Date(start.date.getTime() + duration);
      if (e.getTime() >= fromMs && start.date.getTime() <= toMs) out.push(build(c, start.date, e, start.allDay, start.tz, null));
      continue;
    }
    const rule = parseRRule(rr.value);
    const exdates = new Set();
    for (const ex of c.props.EXDATE || []) {
      for (const v of ex.value.split(',')) { const d = parseDateValue(v, ex.params, start.tz || defaultTz); if (d) exdates.add(d.date.getTime()); }
    }
    const uid = text(c, 'UID');
    const myOverrides = new Map();
    for (const o of overrides) {
      if (text(o, 'UID') !== uid) continue;
      const rid = one(o, 'RECURRENCE-ID');
      const d = parseDateValue(rid.value, rid.params, start.tz || defaultTz);
      if (d) myOverrides.set(d.date.getTime(), o);
    }
    const tz = start.tz || defaultTz;
    const limitWall = (() => { const p = parts(to, start.allDay ? 'UTC' : tz); return { y: p.y, m: p.m, d: p.d }; })();
    let n = 0;
    for (const w of ruleDates(rule, start.wall, limitWall)) {
      const occ = start.allDay ? new Date(Date.UTC(w.y, w.m - 1, w.d)) : zonedToUtc(w.y, w.m, w.d, start.wall.h, start.wall.mi, tz);
      if (rule.until && occ > rule.until.date) break;
      n++;
      if (rule.count && n > rule.count) break;
      if (exdates.has(occ.getTime())) continue;
      const key = occ.toISOString();
      const ov = myOverrides.get(occ.getTime());
      if (ov) {
        if (/^CANCELLED$/i.test(text(ov, 'STATUS'))) continue;
        const os = parseDateValue(one(ov, 'DTSTART').value, one(ov, 'DTSTART').params, tz);
        const oe = one(ov, 'DTEND') ? parseDateValue(one(ov, 'DTEND').value, one(ov, 'DTEND').params, tz).date : new Date(os.date.getTime() + duration);
        if (oe.getTime() >= fromMs && os.date.getTime() <= toMs) out.push(build(ov, os.date, oe, os.allDay, os.tz, key));
        continue;
      }
      const e = new Date(occ.getTime() + duration);
      if (e.getTime() < fromMs) continue;
      if (occ.getTime() > toMs) break;
      out.push(build(c, occ, e, start.allDay, start.tz, key));
    }
  }
  return out;
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
export function icsUtc(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
function icsDate(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

/** Fold long lines at 74 octets-ish (characters is fine for our ASCII-heavy content). */
function fold(line) {
  const out = [];
  let s = line;
  while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
  out.push(s);
  return out.join('\r\n');
}

/**
 * One event as an iCalendar document, times in UTC (Apple shows them in the phone's zone).
 * ev: { uid, title, start, end, allDay, location, notes, tz, endTz, kind, ai }
 */
export function buildICS(ev, now = new Date()) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zolz Dash//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${ev.uid}`, `DTSTAMP:${icsUtc(now)}`, `LAST-MODIFIED:${icsUtc(now)}`];
  if (ev.allDay) {
    L.push(`DTSTART;VALUE=DATE:${icsDate(ev.start)}`, `DTEND;VALUE=DATE:${icsDate(ev.end)}`);
  } else {
    L.push(`DTSTART:${icsUtc(ev.start)}`, `DTEND:${icsUtc(ev.end)}`);
  }
  L.push(`SUMMARY:${escapeText(ev.title)}`);
  if (ev.location) L.push(`LOCATION:${escapeText(ev.location)}`);
  if (ev.notes) L.push(`DESCRIPTION:${escapeText(ev.notes)}`);
  const cats = [];
  if (ev.ai) cats.push('Zolz-AI');
  if (ev.kind === 'travel') cats.push('Zolz-Travel');
  if (cats.length) L.push(`CATEGORIES:${cats.join(',')}`);
  if (ev.kind) L.push(`X-ZOLZ-KIND:${escapeText(ev.kind)}`);
  if (ev.tz) L.push(`X-ZOLZ-TZ:${escapeText(ev.tz)}`);
  if (ev.endTz) L.push(`X-ZOLZ-END-TZ:${escapeText(ev.endTz)}`);
  L.push('END:VEVENT', 'END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
