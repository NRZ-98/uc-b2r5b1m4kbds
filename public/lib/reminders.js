// To-do and Reminders logic: groups, repeats, due alerts and the Apple Reminders bridge.
import { dayKey, parseDayKey, zonedToUtc, parts, MIN } from './time.js';

/** Overdue / Today / Scheduled / No date groups, like Apple Reminders. */
export function groupReminders(items, now, tz) {
  const today = dayKey(now, tz);
  const g = { overdue: [], today: [], scheduled: [], none: [], done: [] };
  for (const r of items) {
    if (r.done) { g.done.push(r); continue; }
    if (!r.due) { g.none.push(r); continue; }
    const due = new Date(r.due);
    const k = dayKey(due, tz);
    if (due < now && (k < today || r.hasTime !== false)) g.overdue.push(r);
    else if (k === today) g.today.push(r);
    else g.scheduled.push(r);
  }
  const byDue = (a, b) => Date.parse(a.due) - Date.parse(b.due);
  g.overdue.sort(byDue); g.today.sort(byDue); g.scheduled.sort(byDue);
  return g;
}

/** Next due date for a repeating reminder (same wall time in tz). */
export function nextDue(due, repeat, tz) {
  if (!due || !repeat || repeat === 'None') return null;
  const p = parts(new Date(due), tz);
  let { y, m, d } = p;
  if (repeat === 'Daily') d += 1;
  else if (repeat === 'Weekly') d += 7;
  else if (repeat === 'Monthly') {
    m += 1;
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d > dim) d = dim;
  } else return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return zonedToUtc(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), p.h, p.mi, tz).toISOString();
}

/** Completing a repeating reminder moves it on instead of closing it. */
export function complete(item, tz) {
  const nd = nextDue(item.due, item.repeat, tz);
  if (nd) return { ...item, due: nd, done: false, lastNudged: null };
  return { ...item, done: true };
}

/** Reminders whose due time has passed and that have not been nudged for this due time. */
export function dueAlerts(reminders, now) {
  return reminders
    .filter((r) => !r.done && r.due && Date.parse(r.due) <= now && r.lastNudged !== r.due)
    .flatMap((r) => (r.for === 'joint' ? ['naim', 'annaliese'] : [r.for]).map((person) => ({
      id: `rem:${r.id}:${r.due}:${person}`,
      person,
      kind: 'reminder',
      title: r.title,
      body: 'Reminder',
      reminderId: r.id,
      due: r.due,
      createdAt: now,
    })));
}

/**
 * Auto-assign: suggest whoever is free sooner (awake and not at work).
 * freeAt: { naim: ms, annaliese: ms }
 */
export function suggestAssignee(freeAt) {
  if (freeAt.naim == null) return 'annaliese';
  if (freeAt.annaliese == null) return 'naim';
  return freeAt.naim <= freeAt.annaliese ? 'naim' : 'annaliese';
}

/**
 * Apple Reminders bridge (plan section 4.2). The Shortcut posts the "Zolz" list:
 *   items: [{ id: url or '', title, due: ISO or '', done: bool }]
 * Zolz answers what the phone must do:
 *   creates: Zolz items the list does not have yet,
 *   adopt:   phone items that need their Zolz id put in the URL field,
 *   done:    Zolz items completed in the app that are still open on the phone.
 * Adding and completing are reliable; renames are best-effort (phone wins).
 *
 * zolz: [{ id, url, title, due, done, remindersId }]
 * Returns { creates, adopt, done, changes } where changes are updates to make in Zolz.
 */
export function reconcileBridge(phoneItems, zolz, makeUrl) {
  const byUrl = new Map(zolz.filter((z) => z.remindersId).map((z) => [z.remindersId, z]));
  const byId = new Map(zolz.map((z) => [z.id, z]));
  const creates = [], adopt = [], done = [], changes = [];
  const seen = new Set();
  for (const p of phoneItems || []) {
    const title = String(p.title || '').trim();
    if (!title) continue;
    const z = (p.id && (byUrl.get(p.id) || byId.get(idFromUrl(p.id)))) || null;
    if (!z) {
      // New on the phone: create it in Zolz, then the phone stamps the new id on it.
      changes.push({ type: 'create', title, due: p.due || null, done: !!p.done, phoneKey: p.key || title });
      continue;
    }
    seen.add(z.id);
    if (p.done && !z.done) changes.push({ type: 'complete', id: z.id });
    else if (!p.done && z.done) done.push({ id: z.remindersId || makeUrl(z.id) });
    if (title !== z.title) changes.push({ type: 'rename', id: z.id, title });
  }
  for (const z of zolz) {
    if (z.done) {
      // Completed in the app recently: tell the phone again (it only sends recent changes).
      if (z.remindersId && !seen.has(z.id) && z.recentlyDone) done.push({ id: z.remindersId });
      continue;
    }
    if (z.remindersId) continue;
    creates.push({ id: makeUrl(z.id), title: z.title, due: z.due || '' });
    changes.push({ type: 'stamp', id: z.id, remindersId: makeUrl(z.id) });
  }
  return { creates, adopt, done, changes };
}

export function idFromUrl(url) {
  const m = /\/i\/([A-Za-z0-9-]+)\/?$/.exec(String(url || ''));
  return m ? m[1] : null;
}

export { MIN, parseDayKey };
