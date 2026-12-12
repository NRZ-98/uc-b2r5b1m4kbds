// Demo mode: FAKE data only, used for local testing and screenshots. No real plans or people's details.
import { zonedToUtc, dayKey, addDaysKey, parseDayKey } from '../lib/time.js';

const L = 'Europe/London', B = 'Australia/Brisbane';
function at(key, h, mi, tz) { const { y, m, d } = parseDayKey(key); return zonedToUtc(y, m, d, h, mi, tz).toISOString(); }

export function fakeState(now = new Date(), me = 'naim') {
  const tL = dayKey(now, L), tB = dayKey(now, B);
  const k = (base, n) => addDaysKey(base, n);
  let n = 0;
  const ev = (cal, title, start, end, extra = {}) => ({ id: `demo${++n}`, uid: `demo${n}`, cal, title, start, end, allDay: false, location: '', ...extra });
  const events = [
    ev('annaliese', 'ICU day shift', at(tB, 7, 0, B), at(tB, 19, 30, B), { location: 'Hospital' }),
    ev('annaliese', 'ICU night shift', at(k(tB, 2), 19, 0, B), at(k(tB, 3), 7, 30, B)),
    ev('annaliese', 'ICU night shift', at(k(tB, 3), 19, 0, B), at(k(tB, 4), 7, 30, B)),
    ev('annaliese', 'Gym', at(k(tB, 1), 16, 0, B), at(k(tB, 1), 17, 0, B), { location: 'Gym' }),
    ev('naim', 'Extra hours', at(k(tL, 5), 10, 0, L), at(k(tL, 5), 13, 0, L)),
    ev('naim', 'Dentist', at(k(tL, 1), 18, 45, L), at(k(tL, 1), 19, 30, L), { location: 'High Street' }),
    ev('joint', 'Video call: plan the trip', at(k(tL, 1), 8, 15, L), at(k(tL, 1), 8, 55, L), { ai: true }),
    ev('joint', 'Watch a film together', at(k(tL, 3), 20, 0, L), at(k(tL, 3), 22, 0, L)),
    ev('joint', 'Book flights', at(tL, 0, 0, L), at(k(tL, 1), 0, 0, L), { allDay: true }),
    // A multi-stop trip, 20 to 30 Jan style, placed 38 days ahead (fake).
    ev('naim', 'Flight to Singapore', at(k(tL, 38), 21, 0, L), at(k(tL, 39), 17, 0, 'Asia/Singapore'), { kind: 'travel' }),
    ev('naim', 'Flight SIN → BNE', at(k(tL, 40), 22, 0, 'Asia/Singapore'), at(k(tL, 41), 7, 30, B), { kind: 'travel' }),
    ev('joint', 'Weekend away', at(k(tL, 45), 9, 0, B), at(k(tL, 46), 17, 0, B), { location: 'Gold Coast' }),
    ev('naim', 'Flight to London', at(k(tL, 49), 11, 0, B), at(k(tL, 49), 21, 0, L), { kind: 'travel', endTz: L, tz: B }),
  ];
  return {
    me,
    now: now.getTime(),
    demo: true,
    events,
    people: { naim: { saved: {}, awakeAt: null }, annaliese: { saved: {}, awakeAt: null } },
    trips: [
      { id: 'trip1', name: 'Brisbane visit', where: 'Brisbane', start: k(tL, 38), end: k(tL, 49), who: 'Naim', confirmed: false },
      { id: 'trip2', name: 'Weekend away', where: 'Gold Coast', start: k(tL, 45), end: k(tL, 46), who: 'Both', confirmed: true },
    ],
    sync: { lastGood: now.getTime() - 4 * 60_000, lastRun: now.getTime() - 60_000, authFailed: false, errors: [], approved: true, review: null },
    setup: { apple: { naim: false, annaliese: false }, notion: false, push: false },
  };
}

export function fakeLists(now = new Date()) {
  const t = (h) => new Date(now.getTime() + h * 3_600_000).toISOString();
  return {
    tasks: [
      { id: 't1', title: 'Pack chargers', for: 'naim', done: false },
      { id: 't2', title: 'Send rota photo', for: 'annaliese', done: false },
      { id: 't3', title: 'Choose a restaurant', for: 'joint', done: false, assignedBy: 'Auto' },
      { id: 't4', title: 'Renew travel insurance', for: 'joint', done: true },
    ],
    reminders: [
      { id: 'r1', title: 'Check in for flight', for: 'naim', due: t(-3), hasTime: true, repeat: 'None', done: false },
      { id: 'r2', title: 'Water the plants', for: 'joint', due: t(5), hasTime: true, repeat: 'Weekly', done: false },
      { id: 'r3', title: 'Call home', for: 'annaliese', due: t(50), hasTime: true, repeat: 'None', done: false },
    ],
    notes: [
      { id: 'n1', title: 'Packing list', body: 'Passport, adaptor, chargers, gifts', pinned: true, type: 'Note', updated: t(-30) },
      { id: 'n2', title: 'Running late, 10 min', body: '', pinned: false, type: 'Short note', expires: t(6), updated: t(-1) },
      { id: 'n3', title: 'Film ideas', body: 'Something light for Saturday', pinned: false, type: 'Note', updated: t(-80) },
    ],
  };
}
