import { describe, it, expect } from 'vitest';
import { buildIntervals, statusAt } from '../public/lib/status.js';
import { placeTimeline, placeAt, destinationOf, nextTogether } from '../public/lib/travel.js';
import { findCallSlots } from '../public/lib/callslots.js';
import { settingsFor } from '../public/config/people.js';
import { DAY, fmtTime } from '../public/lib/time.js';
import { L, B, ev } from './helpers.js';

const naim = settingsFor('naim');
const ann = settingsFor('annaliese');
const home = (p) => placeTimeline(p.id, p.home, [], null);
const range = (t) => [t.getTime() - 2 * DAY, t.getTime() + 3 * DAY];

describe('status: Naim (weekday hours)', () => {
  const tl = home(naim);
  const at = (t, events = [], awake = null) => statusAt(buildIntervals(naim, events, ...range(t), tl, awake), t).kind;
  it('asleep from 01:00 until 08:00 by default', () => {
    expect(at(L(2026, 12, 15, 0, 30))).toBe('awake');
    expect(at(L(2026, 12, 15, 2))).toBe('sleep');
    expect(at(L(2026, 12, 15, 7, 59))).toBe('sleep');
    expect(at(L(2026, 12, 15, 8, 1))).toBe('awake');
  });
  it('at work Mon to Fri 09:00 to 18:00 London time', () => {
    expect(at(L(2026, 12, 15, 10))).toBe('work'); // Tuesday
    expect(at(L(2026, 12, 15, 18, 30))).toBe('awake');
    expect(at(L(2026, 12, 19, 10))).toBe('awake'); // Saturday
  });
  it('extra hours from events with Work or Extra in the title', () => {
    const extra = ev('naim', 'Extra hours', L(2026, 12, 19, 10), L(2026, 12, 19, 13));
    expect(at(L(2026, 12, 19, 11), [extra])).toBe('work');
    const dinner = ev('naim', 'Dinner with friends', L(2026, 12, 19, 19), L(2026, 12, 19, 21));
    expect(at(L(2026, 12, 19, 20), [dinner])).toBe('awake');
  });
  it('the Alarm stopped Shortcut marks him awake early', () => {
    expect(at(L(2026, 12, 15, 7, 0), [], L(2026, 12, 15, 6, 45).getTime())).toBe('awake');
  });
  it('wake time is editable', () => {
    const early = { ...naim, wake: '06:30' };
    const s = statusAt(buildIntervals(early, [], ...range(L(2026, 12, 15, 7)), tl), L(2026, 12, 15, 7)).kind;
    expect(s).toBe('awake');
  });
});

describe('status: Annaliese (shifts)', () => {
  const tl = home(ann);
  const at = (t, events) => statusAt(buildIntervals(ann, events, ...range(t), tl), t).kind;
  it('wakes 1 hour before a day shift', () => {
    const day = ev('annaliese', 'ICU day shift', B(2026, 12, 16, 7), B(2026, 12, 16, 19, 30));
    expect(at(B(2026, 12, 16, 5, 30), [day])).toBe('sleep');
    expect(at(B(2026, 12, 16, 6, 15), [day])).toBe('awake');
    expect(at(B(2026, 12, 16, 12), [day])).toBe('work');
  });
  it('a night shift crossing midnight counts as work, then asleep 6 hours after it ends', () => {
    const night = ev('annaliese', 'ICU night shift', B(2026, 12, 16, 19), B(2026, 12, 17, 7, 30));
    expect(at(B(2026, 12, 16, 23, 30), [night])).toBe('work');
    expect(at(B(2026, 12, 17, 2), [night])).toBe('work');
    expect(at(B(2026, 12, 17, 9), [night])).toBe('sleep');
    expect(at(B(2026, 12, 17, 13), [night])).toBe('sleep');
    expect(at(B(2026, 12, 17, 14), [night])).toBe('awake');
  });
  it('uses her weekend wake time on days off', () => {
    expect(at(B(2026, 12, 18, 7, 30), [])).toBe('sleep');
    expect(at(B(2026, 12, 18, 8, 30), [])).toBe('awake');
  });
});

describe('travel time zones', () => {
  // A sample multi-stop trip in the 20 to 30 Jan style (fake).
  const trip = [
    ev('naim', 'Flight to Singapore', L(2027, 1, 19, 21), new Date('2027-01-20T15:00:00Z')),
    ev('naim', 'Flight SIN → BNE', new Date('2027-01-21T14:00:00Z'), new Date('2027-01-21T21:30:00Z')),
    ev('naim', 'Flight to London', new Date('2027-01-30T01:00:00Z'), new Date('2027-01-30T20:00:00Z'), { endTz: 'Europe/London', tz: 'Australia/Brisbane' }),
  ];
  const tl = placeTimeline('naim', naim.home, trip, null);
  it('switches zone at each arrival', () => {
    expect(placeAt(tl, new Date('2027-01-19T12:00:00Z')).tz).toBe('Europe/London');
    expect(placeAt(tl, new Date('2027-01-20T10:00:00Z')).tz).toBe('Europe/London'); // still in the air
    expect(placeAt(tl, new Date('2027-01-20T16:00:00Z')).city).toBe('Singapore');
    expect(placeAt(tl, new Date('2027-01-22T00:00:00Z')).city).toBe('Brisbane');
    expect(placeAt(tl, new Date('2027-01-31T00:00:00Z')).city).toBe('London');
  });
  it('uses the end time zone when it is set', () => {
    expect(destinationOf({ title: 'Flight home', endTz: 'Australia/Brisbane', tz: 'Europe/London' }).tz).toBe('Australia/Brisbane');
  });
  it('reads the destination from the location when the title has none', () => {
    expect(destinationOf({ title: 'Flight', location: 'Brisbane Airport' }).city).toBe('Brisbane');
  });
  it('a manual override always wins', () => {
    const o = placeTimeline('naim', naim.home, trip, { tz: 'Asia/Tokyo' });
    expect(placeAt(o, new Date('2027-01-25T00:00:00Z')).tz).toBe('Asia/Tokyo');
  });
  it('Next time together counts days from travel events', () => {
    const tlA = placeTimeline('annaliese', ann.home, [], null);
    const r = nextTogether(tl, tlA, new Date('2027-01-10T12:00:00Z'), 'Europe/London');
    expect(r.together).toBe(false);
    expect(r.city).toBe('Brisbane');
    expect(r.days).toBe(11);
    const during = nextTogether(tl, tlA, new Date('2027-01-25T00:00:00Z'), 'Europe/London');
    expect(during.together).toBe(true);
    expect(during.until.toISOString()).toBe('2027-01-30T20:00:00.000Z');
  });
  it('status follows the new zone while on the trip (no London work hours)', () => {
    const t = new Date('2027-01-25T01:00:00Z'); // Monday 11:00 in Brisbane, 01:00 in London
    expect(statusAt(buildIntervals(naim, trip, ...range(t), tl), t).kind).toBe('awake');
  });
});

describe('best time to call', () => {
  it('finds the next 3 slots when both are awake and not at work', () => {
    const now = L(2026, 12, 15, 6); // Tue 06:00 London = 16:00 Brisbane
    const [from, to] = range(now);
    const a = buildIntervals(naim, [], from, to, home(naim));
    const b = buildIntervals(ann, [], from, to, home(ann));
    const slots = findCallSlots(a, b, now, { count: 3 });
    expect(slots.length).toBe(3);
    // First slot: Naim wakes at 08:00 London (18:00 Brisbane), free until work at 09:00.
    expect(fmtTime(new Date(slots[0].start), 'Europe/London')).toBe('08:00');
    expect(fmtTime(new Date(slots[0].end), 'Europe/London')).toBe('09:00');
    for (const s of slots) {
      expect(statusAt(a, s.start + 60_000).kind).toBe('awake');
      expect(statusAt(b, s.start + 60_000).kind).toBe('awake');
    }
  });
});
