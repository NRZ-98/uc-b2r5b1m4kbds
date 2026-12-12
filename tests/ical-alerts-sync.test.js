import { describe, it, expect } from 'vitest';
import { eventsFromICS, buildICS } from '../public/lib/ical.js';
import { leaveAlertsDue, enqueue, releaseAlerts } from '../public/lib/alerts.js';
import { lastUpdatedLabel, syncBroken } from '../public/lib/freshness.js';
import { planSync, describeOps, planHash, MAX_DELETES } from '../worker/src/plansync.js';
import { groupReminders, complete, reconcileBridge, dueAlerts } from '../public/lib/reminders.js';
import { visibleNotes } from '../public/lib/notes.js';
import { tripCountdowns } from '../public/lib/trips.js';
import { MIN } from '../public/lib/time.js';
import { L } from './helpers.js';

const wrap = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`;
const from = new Date('2026-12-01T00:00:00Z'), to = new Date('2027-04-30T00:00:00Z');

describe('reading calendars', () => {
  it('weekly recurring event keeps its wall time across the UK clock change', () => {
    const ics = wrap(['BEGIN:VEVENT', 'UID:r1', 'DTSTART;TZID=Europe/London:20270301T190000', 'DTEND;TZID=Europe/London:20270301T200000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=6', 'SUMMARY:Gym', 'END:VEVENT'].join('\r\n'));
    const evs = eventsFromICS(ics, from, to, { cal: 'naim' });
    expect(evs.length).toBe(6);
    expect(evs[0].start).toBe('2027-03-01T19:00:00.000Z');
    expect(evs[4].start).toBe('2027-03-29T18:00:00.000Z'); // 19:00 BST
    expect(new Set(evs.map((e) => e.id)).size).toBe(6);
  });
  it('handles EXDATE and a moved occurrence', () => {
    const ics = wrap(['BEGIN:VEVENT', 'UID:r2', 'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z', 'RRULE:FREQ=DAILY;COUNT=4',
      'EXDATE:20270105T090000Z', 'SUMMARY:Stand-up', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:r2', 'RECURRENCE-ID:20270106T090000Z', 'DTSTART:20270106T120000Z', 'DTEND:20270106T130000Z', 'SUMMARY:Stand-up (moved)', 'END:VEVENT'].join('\r\n'));
    const evs = eventsFromICS(ics, from, to, { cal: 'naim' });
    expect(evs.map((e) => e.start.slice(0, 16))).toEqual(['2027-01-04T09:00', '2027-01-06T12:00', '2027-01-07T09:00']);
    expect(evs[1].title).toBe('Stand-up (moved)');
  });
  it('monthly by weekday and all-day events', () => {
    const ics = wrap(['BEGIN:VEVENT', 'UID:r3', 'DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270109', 'RRULE:FREQ=MONTHLY;BYDAY=2FR;COUNT=3', 'SUMMARY:Bins', 'END:VEVENT'].join('\r\n'));
    const evs = eventsFromICS(ics, from, to, { cal: 'joint' });
    expect(evs.map((e) => e.start.slice(0, 10))).toEqual(['2027-01-08', '2027-02-12', '2027-03-12']);
    expect(evs[0].allDay).toBe(true);
  });
  it('round-trips quick add events and marks AI plans and travel', () => {
    const ics = buildICS({ uid: 'q1', title: 'Dinner, both', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z', location: 'Somewhere; nice', ai: true, kind: 'travel', endTz: 'Australia/Brisbane' });
    const [e] = eventsFromICS(ics, from, to, { cal: 'joint' });
    expect(e.title).toBe('Dinner, both');
    expect(e.location).toBe('Somewhere; nice');
    expect(e.ai).toBe(true);
    expect(e.kind).toBe('travel');
    expect(e.endTz).toBe('Australia/Brisbane');
  });
});

describe('alerts are quiet', () => {
  const events = [{ id: 'x', cal: 'naim', title: 'Dentist', location: 'High St', start: L(2026, 12, 15, 10).toISOString(), end: L(2026, 12, 15, 11).toISOString() }];
  it('leave alert 15 minutes before an event with a location', () => {
    const due = leaveAlertsDue(events, L(2026, 12, 15, 9, 40).getTime(), L(2026, 12, 15, 9, 45).getTime());
    expect(due.length).toBe(1);
    expect(due[0].person).toBe('naim');
    expect(leaveAlertsDue(events, L(2026, 12, 15, 9, 30).getTime(), L(2026, 12, 15, 9, 35).getTime()).length).toBe(0);
  });
  it('held while asleep and delivered on waking', () => {
    const alert = { id: 'sync-broken:1', person: 'naim', kind: 'sync', title: 'Sync broken' };
    let { queue } = enqueue([], [alert]);
    let asleep = true;
    let r = releaseAlerts(queue, () => asleep, Date.now());
    expect(r.send.length).toBe(0);
    expect(r.hold.length).toBe(1);
    asleep = false;
    r = releaseAlerts(r.hold, () => asleep, Date.now());
    expect(r.send.map((a) => a.id)).toEqual(['sync-broken:1']);
    expect(enqueue([], [alert], ['sync-broken:1']).added).toBe(0); // never sent twice
  });
});

describe('last updated and sync broken', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  it('labels', () => {
    expect(lastUpdatedLabel(now - 20_000, now)).toBe('Updated just now');
    expect(lastUpdatedLabel(now - 7 * MIN, now)).toBe('Updated 7 min ago');
    expect(lastUpdatedLabel(now - 3 * 3_600_000, now)).toBe('Updated 3 h ago');
    expect(lastUpdatedLabel(null, now)).toBe('Not synced yet');
  });
  it('broken after 30 minutes or a rejected password', () => {
    expect(syncBroken({ lastGood: now - 10 * MIN }, now)).toBe(null);
    expect(syncBroken({ lastGood: now - 31 * MIN }, now).reason).toBe('stale');
    expect(syncBroken({ lastGood: now, authFailed: true }, now).reason).toBe('auth');
  });
});

describe('plan sync (dry run, clashes, deletions)', () => {
  const plan = (id, extra = {}) => ({ pageId: id, title: `Plan ${id}`, for: 'joint', start: '2027-01-22T08:00:00Z', end: '2027-01-22T09:00:00Z', lastEdited: '2026-12-10T10:00:00Z', ...extra });
  const opts = { fetchedCals: new Set(['joint', 'naim', 'annaliese']), windowStart: Date.parse('2026-11-01T00:00:00Z') };
  const synced = (p, etag = 'e1') => ({ uid: `u-${p.pageId}`, href: `/h/${p.pageId}.ics`, cal: 'joint', etag, notionEdited: p.lastEdited, hash: planHash(p) });
  const appleOf = (p, etag = 'e1', extra = {}) => [`u-${p.pageId}`, { uid: `u-${p.pageId}`, etag, title: p.title, start: p.start, end: p.end, lastModified: '2026-12-10T10:00:00Z', ...extra }];

  it('new plans are created; the dry run describes them', () => {
    const r = planSync([plan('a')], new Map(), {}, opts);
    expect(r.ops.map((o) => o.op)).toEqual(['createApple']);
    expect(describeOps(r.ops)[0].action).toBe('Create in Apple');
  });
  it('nothing to do when neither side changed', () => {
    const p = plan('a');
    expect(planSync([p], new Map([appleOf(p)]), { a: synced(p) }, opts).ops).toEqual([]);
  });
  it('edit in Notion only goes to Apple; edit in Apple only goes to Notion', () => {
    const p = plan('a');
    const edited = { ...p, title: 'New title', lastEdited: '2026-12-11T10:00:00Z' };
    expect(planSync([edited], new Map([appleOf(p)]), { a: synced(p) }, opts).ops[0].op).toBe('updateApple');
    const r = planSync([p], new Map([appleOf(p, 'e2', { title: 'Changed in Apple' })]), { a: synced(p) }, opts);
    expect(r.ops[0].op).toBe('updateNotion');
  });
  it('clash: newer edit wins, near-ties go to Apple', () => {
    const p = plan('a');
    const n = { ...p, title: 'Notion edit', lastEdited: '2026-12-11T10:00:00Z' };
    const appleNewer = new Map([appleOf(p, 'e2', { title: 'Apple edit', lastModified: '2026-12-11T11:00:00Z' })]);
    expect(planSync([n], appleNewer, { a: synced(p) }, opts).ops[0].op).toBe('updateNotion');
    const appleOlder = new Map([appleOf(p, 'e2', { title: 'Apple edit', lastModified: '2026-12-11T09:00:00Z' })]);
    expect(planSync([n], appleOlder, { a: synced(p) }, opts).ops[0].op).toBe('updateApple');
    const tie = new Map([appleOf(p, 'e2', { title: 'Apple edit', lastModified: '2026-12-11T10:00:30Z' })]);
    expect(planSync([n], tie, { a: synced(p) }, opts).ops[0].op).toBe('updateNotion');
  });
  it('deleted in Apple: removed from Notion unless edited there afterwards', () => {
    const p = plan('a');
    expect(planSync([p], new Map(), { a: synced(p) }, opts).ops[0].op).toBe('archiveNotion');
    const edited = { ...p, title: 'Edited later', lastEdited: '2026-12-12T10:00:00Z' };
    expect(planSync([edited], new Map(), { a: synced(p) }, opts).ops[0].op).toBe('createApple');
  });
  it('deleted in Notion: removed from Apple unless edited there afterwards', () => {
    const p = plan('a');
    expect(planSync([], new Map([appleOf(p)]), { a: synced(p) }, opts).ops[0].op).toBe('deleteApple');
    expect(planSync([], new Map([appleOf(p, 'e9')]), { a: synced(p) }, opts).ops[0].op).toBe('forget');
  });
  it('never mass-deletes', () => {
    const ps = Array.from({ length: MAX_DELETES + 1 }, (_, i) => plan(`p${i}`));
    const ledger = Object.fromEntries(ps.map((p) => [p.pageId, synced(p)]));
    const r = planSync(ps, new Map(), ledger, opts);
    expect(r.deletes).toBe(MAX_DELETES + 1);
    expect(r.blocked).toBe(true);
  });
  it('does nothing for a calendar that could not be read', () => {
    const p = plan('a');
    const r = planSync([p], new Map(), { a: synced(p) }, { ...opts, fetchedCals: new Set() });
    expect(r.ops).toEqual([]);
  });
});

describe('step B logic', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  it('groups reminders into Overdue, Today and Scheduled', () => {
    const g = groupReminders([
      { id: 1, title: 'a', due: '2026-12-14T09:00:00Z' },
      { id: 2, title: 'b', due: '2026-12-15T18:00:00Z' },
      { id: 3, title: 'c', due: '2026-12-20T09:00:00Z' },
      { id: 4, title: 'd' },
      { id: 5, title: 'e', done: true },
    ], now, 'Europe/London');
    expect([g.overdue, g.today, g.scheduled, g.none, g.done].map((x) => x.map((r) => r.id))).toEqual([[1], [2], [3], [4], [5]]);
  });
  it('completing a repeating reminder moves it on', () => {
    const r = complete({ id: 1, due: '2026-12-15T09:00:00Z', repeat: 'Weekly' }, 'Europe/London');
    expect(r.done).toBe(false);
    expect(r.due).toBe('2026-12-22T09:00:00.000Z');
    expect(complete({ id: 2, due: '2026-12-15T09:00:00Z', repeat: 'None' }, 'Europe/London').done).toBe(true);
  });
  it('reminder alerts fire once per due time', () => {
    const items = [{ id: 'r', for: 'joint', title: 'Call bank', due: '2026-12-15T11:00:00Z' }];
    expect(dueAlerts(items, now.getTime()).length).toBe(2);
    expect(dueAlerts([{ ...items[0], lastNudged: items[0].due }], now.getTime()).length).toBe(0);
  });
  it('Reminders bridge: adds, completes and stamps ids', () => {
    const url = (id) => `https://zolz.example/i/${id}`;
    const zolz = [
      { id: 'z1', title: 'Milk', remindersId: url('z1'), done: false },
      { id: 'z2', title: 'New from app', remindersId: null, done: false },
      { id: 'z3', title: 'Done in app', remindersId: url('z3'), done: true },
    ];
    const phone = [
      { id: url('z1'), title: 'Milk', done: true },
      { id: '', title: 'Added on phone', done: false },
      { id: url('z3'), title: 'Done in app', done: false },
    ];
    const r = reconcileBridge(phone, zolz, url);
    expect(r.creates.map((c) => c.title)).toEqual(['New from app']);
    expect(r.done.map((d) => d.id)).toEqual([url('z3')]);
    expect(r.changes.map((c) => c.type).sort()).toEqual(['complete', 'create', 'stamp']);
  });
  it('short notes disappear on their own; pinned first', () => {
    const notes = visibleNotes([
      { id: 1, title: 'old short', expires: '2026-12-15T11:00:00Z' },
      { id: 2, title: 'plain', updated: '2026-12-15T10:00:00Z' },
      { id: 3, title: 'pinned', pinned: true, updated: '2026-12-01T10:00:00Z' },
    ], now.getTime());
    expect(notes.map((n) => n.id)).toEqual([3, 2]);
  });
  it('a trip countdown starts only when Confirmed is on', () => {
    const trips = [
      { id: 't1', name: 'Trip', start: '2027-01-20', end: '2027-01-30', confirmed: false },
      { id: 't2', name: 'Other', start: '2027-02-10', end: '2027-02-12', confirmed: true },
    ];
    const c = tripCountdowns(trips, now, 'Europe/London');
    expect(c.map((t) => t.id)).toEqual(['t2']);
    expect(c[0].days).toBe(57);
  });
});
