// Awake / Asleep / At work for each person, as time intervals.
// Rules from the plan (section 7.3):
//  - Awake when the Alarm stopped Shortcut fires; otherwise at the set wake time.
//  - Naim: default wake 08:00, bedtime 01:00; at work Mon-Fri 09:00-18:00 London time,
//    plus any event with "Work" or "Extra" in the title or in his Work calendar.
//  - Annaliese: wake 1 hour before a shift starts; after a night shift, asleep until 6 hours
//    after it ends; on days off her weekend wake time. Shifts come from keywords.
//  - Work beats asleep, asleep beats awake.
import { DAY, HOUR, dayKey, addDaysKey, weekdayOfKey, hhmm, atMinutes } from './time.js';
import { hasKeyword } from './match.js';
import { ownersOf } from './travel.js';
import { placeAt } from './travel.js';

export function isWorkEvent(ev, person) {
  if (ev.allDay) return false;
  if (!ownersOf(ev).includes(person.id) || ev.cal === 'joint') return false;
  if (ev.work) return true; // came from a Work or Shifts calendar
  const words = [...(person.workKeywords || []), ...(person.mode === 'shifts' ? person.shiftKeywords || [] : [])];
  return hasKeyword(ev.title, words);
}

function workIntervals(person, events, from, to, timeline) {
  const out = [];
  for (const ev of events) {
    if (!isWorkEvent(ev, person)) continue;
    const s = Date.parse(ev.start), e = Date.parse(ev.end);
    if (e > from && s < to) out.push({ start: s, end: e, kind: 'work', label: ev.title });
  }
  const wh = person.workHours;
  if (wh) {
    const startM = hhmm(wh.start), endM = hhmm(wh.end);
    let key = dayKey(new Date(from - DAY), wh.tz);
    const last = dayKey(new Date(to + DAY), wh.tz);
    while (key <= last) {
      if (wh.days.includes(weekdayOfKey(key))) {
        const s = atMinutes(key, startM, wh.tz).getTime();
        const e = atMinutes(key, endM, wh.tz).getTime();
        // Only while the person is actually in that time zone (not on a trip).
        if (e > from && s < to && placeAt(timeline, s).tz === wh.tz) out.push({ start: s, end: e, kind: 'work', label: 'Work' });
      }
      key = addDaysKey(key, 1);
    }
  }
  return out;
}

function sleepIntervals(person, events, from, to, timeline, awakeAt, shifts) {
  const out = [];
  const bed = hhmm(person.bedtime) ?? hhmm('23:00');
  const seen = new Set();
  for (let t = from - 2 * DAY; t < to + 2 * DAY; t += 12 * HOUR) {
    const tz = placeAt(timeline, t).tz;
    const key = dayKey(new Date(t), tz);
    if (seen.has(key)) continue;
    seen.add(key);
    // Night before `key`: bedtime before noon means after midnight (on `key`).
    const bedAt = bed < 12 * 60 ? atMinutes(key, bed, tz) : atMinutes(addDaysKey(key, -1), bed, tz);
    let wakeAt;
    if (person.mode === 'shifts') {
      const dayStart = atMinutes(key, 0, tz).getTime();
      const noon = atMinutes(key, 12 * 60, tz).getTime();
      const dayEnd = atMinutes(addDaysKey(key, 1), 0, tz).getTime();
      const todays = shifts.filter((s) => s.start >= dayStart && s.start < dayEnd);
      const morning = todays.filter((s) => s.start < noon).sort((a, b) => a.start - b.start)[0];
      const base = todays.length ? hhmm(person.wake) : hhmm(person.weekendWake);
      wakeAt = atMinutes(key, base ?? 480, tz);
      if (morning && morning.start - HOUR < wakeAt.getTime()) wakeAt = new Date(morning.start - HOUR);
    } else {
      const wd = weekdayOfKey(key);
      const weekend = wd === 0 || wd === 6;
      wakeAt = atMinutes(key, hhmm(weekend ? person.weekendWake : person.wake) ?? 480, tz);
    }
    if (bedAt < wakeAt) out.push({ start: bedAt.getTime(), end: wakeAt.getTime(), kind: 'sleep', label: 'Asleep' });
  }
  if (person.mode === 'shifts') {
    for (const s of shifts) {
      const tz = placeAt(timeline, s.end).tz;
      // A night shift is one that crosses midnight where she is.
      if (dayKey(new Date(s.start), tz) !== dayKey(new Date(s.end - 1), tz)) {
        out.push({ start: s.end, end: s.end + 6 * HOUR, kind: 'sleep', label: 'Asleep after night shift' });
      }
    }
  }
  // The alarm Shortcut ends the sleep it falls in.
  if (awakeAt) {
    for (const iv of out) if (awakeAt >= iv.start && awakeAt < iv.end) iv.end = awakeAt;
  }
  return out.filter((iv) => iv.end > iv.start && iv.end > from && iv.start < to);
}

/**
 * All sleep and work intervals for a person between from and to (ms).
 * awakeAt: ms when the Alarm stopped Shortcut last fired, or null.
 */
export function buildIntervals(person, events, from, to, timeline, awakeAt = null) {
  const work = workIntervals(person, events, from, to, timeline);
  const shifts = person.mode === 'shifts' ? work.filter((w) => w.label !== 'Work') : [];
  const sleep = sleepIntervals(person, events, from, to, timeline, awakeAt, shifts);
  return [...work, ...sleep].sort((a, b) => a.start - b.start);
}

/** Status at t: { kind: 'work' | 'sleep' | 'awake', until } */
export function statusAt(intervals, t) {
  const ms = typeof t === 'number' ? t : t.getTime();
  const hit = (kind) => intervals.filter((iv) => iv.kind === kind && iv.start <= ms && ms < iv.end);
  const work = hit('work');
  if (work.length) return { kind: 'work', until: Math.max(...work.map((w) => w.end)), label: work[0].label };
  const sleep = hit('sleep');
  if (sleep.length) return { kind: 'sleep', until: Math.max(...sleep.map((w) => w.end)), label: 'Asleep' };
  const next = intervals.filter((iv) => iv.start > ms).sort((a, b) => a.start - b.start)[0];
  return { kind: 'awake', until: next ? next.start : null, label: 'Awake' };
}

export const isAsleep = (intervals, t) => statusAt(intervals, t).kind === 'sleep';

export const STATUS_TEXT = { awake: 'Awake', sleep: 'Asleep', work: 'At work' };
