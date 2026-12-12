// Zolz Dash cron Worker. Runs every 5 minutes (free plan):
//  1. reads Apple Calendar over private CalDAV (only calendars whose ctag changed),
//  2. syncs the Notion Plans database with Apple Calendar (dry run first, never mass-deletes),
//  3. step B: reminder alerts, expiring short notes, trips cache,
//  4. queues "leave now", reminder and "sync broken" alerts, holding them while the person sleeps,
//  5. records sync status for the "Last updated" label and the red banner.
// It has no public address: fetch() answers 404.
import { getJSON, putIfChanged, putJSON, K } from '../../server/kv.js';
import { credentials, discover, listCalendars, fetchObjects, calendarMap, selectCalendars, writeTarget, putEvent, putEventAt, deleteEvent } from '../../server/caldav.js';
import { notion, dbIds, queryAll, fromPlan, planProps, fromReminder, fromNote, fromTrip, rt } from '../../server/notion.js';
import { pushTo } from '../../server/push.js';
import { loadEvents, loadPeople, asleepChecker } from '../../server/model.js';
import { eventsFromICS, buildICS } from '../../public/lib/ical.js';
import { leaveAlertsDue, enqueue, releaseAlerts } from '../../public/lib/alerts.js';
import { syncBroken } from '../../public/lib/freshness.js';
import { dueAlerts } from '../../public/lib/reminders.js';
import { planSync, describeOps, planHash } from './plansync.js';
import { PEOPLE } from '../../public/config/people.js';
import { DAY, MIN, dayKey } from '../../public/lib/time.js';

export const WINDOW_BACK = 35 * DAY;
export const WINDOW_AHEAD = 400 * DAY;

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(run(env, Date.now()));
  },
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};

const accountFor = (calKey) => (calKey === 'annaliese' ? 'annaliese' : 'naim');

/** Step 1: Apple Calendar into KV. */
export async function syncCalendars(env, now, f = fetch) {
  const kv = env.ZOLZ_KV;
  const map = calendarMap(env);
  const accounts = await getJSON(kv, K.accounts, {});
  const listed = {};
  const errors = [];
  let authFailed = false;
  let anyAccount = false;
  for (const person of ['naim', 'annaliese']) {
    if (!credentials(env, person)) continue;
    anyAccount = true;
    try {
      let acc = accounts[person];
      if (!acc?.homeUrl || now - (acc.discoveredAt || 0) > 7 * DAY) {
        acc = { ...(await discover(env, person, f)), discoveredAt: now };
      }
      let cals;
      try { cals = await listCalendars(env, person, acc, f); } catch (e) {
        if (e.auth) throw e;
        acc = { ...(await discover(env, person, f)), discoveredAt: now }; // server moved: discover again
        cals = await listCalendars(env, person, acc, f);
      }
      listed[person] = cals;
      accounts[person] = { ...acc, calendars: cals.map((c) => ({ url: c.url, displayName: c.displayName })) };
    } catch (e) {
      if (e.auth) authFailed = true;
      errors.push(`${person}: ${e.auth ? 'password rejected' : e.message}`);
    }
  }
  await putIfChanged(kv, K.accounts, accounts);

  const selected = selectCalendars(map, listed);
  const fetched = new Set();
  const start = new Date(now - WINDOW_BACK), end = new Date(now + WINDOW_AHEAD);
  const today = dayKey(new Date(now), 'UTC');
  for (const key of ['naim', 'annaliese', 'joint']) {
    const cals = selected.filter((c) => c.key === key);
    if (!cals.length) continue;
    const cache = await getJSON(kv, K.cal(key), null);
    const ctags = cals.map((c) => `${c.url}|${c.ctag}`).sort().join(',');
    if (cache && cache.ctags === ctags && cache.day === today) { fetched.add(key); continue; }
    try {
      const events = [], objects = {};
      for (const c of cals) {
        const objs = await fetchObjects(env, c.person, c, start, end, f);
        for (const o of objs) {
          if (!o.data) continue;
          const evs = eventsFromICS(o.data, start, end, { cal: key, href: o.url, etag: o.etag, work: c.work, defaultTz: PEOPLE[accountFor(key)].home.tz });
          events.push(...evs);
          const master = evs.find((e) => !e.recurring) || evs[0];
          if (master) objects[master.uid] = { uid: master.uid, href: o.url, etag: o.etag, cal: key, title: master.title, start: master.start, end: master.end, location: master.location, lastModified: master.lastModified };
        }
      }
      events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      await putIfChanged(kv, K.cal(key), { events, objects, ctags, day: today, names: cals.map((c) => c.displayName) });
      fetched.add(key);
    } catch (e) {
      if (e.auth) authFailed = true;
      errors.push(`${key}: ${e.auth ? 'password rejected' : e.message}`);
    }
  }
  return { fetched, errors, authFailed, ok: anyAccount && errors.length === 0, listedNames: Object.fromEntries(Object.entries(listed).map(([p, c]) => [p, c.map((x) => x.displayName)])) };
}

/** Step 2: Notion Plans <-> Apple Calendar. Dry run until Naim approves; stops on mass deletes. */
export async function syncPlans(env, now, fetchedCals, f = fetch, listedNames = {}) {
  const kv = env.ZOLZ_KV;
  const client = notion(env);
  const ids = dbIds(env);
  if (!client || !ids.plans) return { skipped: 'Notion not set up' };
  const pages = await queryAll(client, ids.plans);
  const plans = pages.filter((p) => !p.in_trash && !p.archived).map(fromPlan).filter((p) => p.title && p.start && p.end);
  const apple = new Map();
  for (const key of fetchedCals) {
    const cache = await getJSON(kv, K.cal(key), null);
    for (const o of Object.values(cache?.objects || {})) apple.set(o.uid, o);
  }
  const ledger = await getJSON(kv, K.ledger, {});
  const { ops, deletes, blocked } = planSync(plans, apple, ledger, { fetchedCals, windowStart: now - 30 * DAY });
  const preview = describeOps(ops);
  const approved = (await kv.get(K.approved)) === '1';
  const allowDeletes = blocked && (await kv.get(K.allowDeletes)) === '1';
  if (allowDeletes) await kv.delete(K.allowDeletes);
  if (!approved || (blocked && !allowDeletes)) {
    await putIfChanged(kv, K.review, { firstRun: !approved, blocked, deletes, ops: preview, calendars: listedNames });
    return { dryRun: true, ops: preview.length, blocked };
  }
  if (await kv.get(K.review)) await kv.delete(K.review);
  const map = calendarMap(env);
  const accounts = await getJSON(kv, K.accounts, {});
  const errors = [];
  for (const o of ops) {
    try {
      if (o.op === 'createApple' || o.op === 'updateApple') {
        const p = o.plan;
        const calKey = o.cal || p.for;
        const target = writeTarget(map, accounts, calKey);
        const existing = o.uid ? apple.get(o.uid) : null;
        const uid = o.uid || `zolz-${p.pageId}`;
        const ics = buildICS({ ...p, uid, ai: ['Claude', 'Grok'].includes(p.createdBy) });
        let res;
        if (o.op === 'updateApple' && existing) res = await putEventAt(env, accountFor(calKey), existing.href, ics, existing.etag, f);
        else {
          if (!target.cal) throw new Error(`No Apple calendar found for ${calKey}`);
          res = await putEvent(env, target.person, target.cal.url, uid, ics, null, f);
        }
        const page = await client.pages.update({ page_id: p.pageId, properties: { 'Synced to Apple': { checkbox: true } } });
        ledger[p.pageId] = { uid, href: res.href, cal: calKey, etag: res.etag, notionEdited: page.last_edited_time, hash: planHash(p) };
      } else if (o.op === 'updateNotion') {
        const e = o.event;
        const page = await client.pages.update({ page_id: o.pageId, properties: {
          Title: { title: rt(e.title) }, Start: { date: { start: e.start } }, End: { date: { start: e.end } }, Location: { rich_text: rt(e.location || '') },
        } });
        const p = fromPlan(page);
        ledger[o.pageId] = { ...ledger[o.pageId], etag: e.etag, notionEdited: page.last_edited_time, hash: planHash(p) };
      } else if (o.op === 'archiveNotion') {
        await client.pages.update({ page_id: o.pageId, in_trash: true });
        delete ledger[o.pageId];
      } else if (o.op === 'deleteApple') {
        await deleteEvent(env, accountFor(o.cal), o.href, apple.get(ledger[o.pageId].uid)?.etag, f);
        delete ledger[o.pageId];
      } else if (o.op === 'relink') {
        ledger[o.pageId] = { ...ledger[o.pageId], etag: o.etag };
      } else if (o.op === 'forget') {
        delete ledger[o.pageId];
      }
    } catch (e) {
      errors.push(`${o.op}: ${e.message}`);
    }
  }
  await putIfChanged(kv, K.ledger, ledger);
  return { applied: ops.length, errors };
}

/** Step 3: reminders due, short notes that expired, trips cache. Returns new alerts. */
export async function stepB(env, now) {
  const kv = env.ZOLZ_KV;
  const client = notion(env);
  const ids = dbIds(env);
  const alerts = [];
  if (!client) return alerts;
  if (ids.reminders) {
    const rem = (await queryAll(client, ids.reminders, { filter: { property: 'Done', checkbox: { equals: false } } })).map(fromReminder);
    const due = dueAlerts(rem, now);
    alerts.push(...due);
    for (const id of new Set(due.map((a) => a.reminderId))) {
      const r = rem.find((x) => x.id === id);
      await client.pages.update({ page_id: id, properties: { 'Last nudged': { rich_text: rt(r.due) } } });
    }
  }
  if (ids.notes) {
    const expired = (await queryAll(client, ids.notes, { filter: { property: 'Expires', date: { before: new Date(now).toISOString() } } })).map(fromNote);
    for (const n of expired) await client.pages.update({ page_id: n.id, in_trash: true });
  }
  if (ids.trips) {
    const trips = (await queryAll(client, ids.trips)).filter((p) => !p.in_trash).map(fromTrip);
    await putIfChanged(kv, K.trips, trips);
  }
  return alerts;
}

/** Steps 4: queue and release alerts. */
export async function deliverAlerts(env, now, newAlerts, f = fetch) {
  const kv = env.ZOLZ_KV;
  const queue = await getJSON(kv, K.queue, []);
  const sent = await getJSON(kv, K.sent, []);
  const { queue: q } = enqueue(queue, newAlerts, sent);
  if (!q.length) return { sent: 0, held: 0 };
  const events = await loadEvents(kv);
  const people = await loadPeople(kv);
  const asleep = asleepChecker(people, events, now);
  const { send, hold } = releaseAlerts(q, asleep, now);
  const nowSent = [];
  for (const a of send) {
    try { await pushTo(env, a.person, a, env.APP_ORIGIN); nowSent.push(a.id); } catch { hold.push(a); }
  }
  await putIfChanged(kv, K.queue, hold);
  if (nowSent.length) await putJSON(kv, K.sent, [...sent, ...nowSent].slice(-300));
  return { sent: nowSent.length, held: hold.length };
}

export async function run(env, now, f = fetch) {
  const kv = env.ZOLZ_KV;
  const t0 = performance.now();
  const prev = await getJSON(kv, K.status, {});
  const status = { ...prev, lastRun: now, errors: [] };
  const alerts = [];
  let cal = { fetched: new Set(), ok: false, authFailed: false, errors: [] };
  try {
    cal = await syncCalendars(env, now, f);
  } catch (e) {
    cal.errors.push(e.message);
  }
  status.errors.push(...cal.errors);
  status.authFailed = cal.authFailed;
  if (cal.ok) status.lastGood = now;
  try {
    const r = await syncPlans(env, now, cal.fetched, f, cal.listedNames);
    status.plans = r;
  } catch (e) { status.errors.push(`plans: ${e.message}`); }
  try { alerts.push(...(await stepB(env, now))); } catch (e) { status.errors.push(`step B: ${e.message}`); }

  const events = await loadEvents(kv);
  alerts.push(...leaveAlertsDue(events, prev.lastRun || now - 5 * MIN, now));
  const broken = syncBroken(status, now);
  if (broken) {
    status.brokenSince ||= now;
    alerts.push({ id: `sync-broken:${status.brokenSince}`, person: 'naim', kind: 'sync', title: 'Zolz sync is broken', body: broken.text, createdAt: now });
  } else {
    delete status.brokenSince;
  }
  try { status.alerts = await deliverAlerts(env, now, alerts, f); } catch (e) { status.errors.push(`alerts: ${e.message}`); }
  status.runMs = Math.round(performance.now() - t0);
  await putJSON(kv, K.status, status);
  return status;
}
