// POST /api/plans: quick add. Saves to Apple Calendar (the chosen calendar) at once,
// shows it in Zolz straight away, and records it in the Notion Plans database.
import { json, body } from '../../server/http.js';
import { getJSON, putJSON, putIfChanged, K } from '../../server/kv.js';
import { calendarMap, writeTarget, putEvent, credentials } from '../../server/caldav.js';
import { notion, dbIds, planProps, fromPlan } from '../../server/notion.js';
import { buildICS } from '../../public/lib/ical.js';
import { isValidZone } from '../../public/lib/time.js';
import { planHash } from '../../worker/src/plansync.js';

const FOR = ['naim', 'annaliese', 'joint'];
const KINDS = ['plan', 'travel', 'extra-work'];

export function validatePlan(b) {
  if (!b || typeof b !== 'object') return 'Missing details';
  const title = String(b.title || '').trim();
  if (!title || title.length > 200) return 'Add a title';
  if (!FOR.includes(b.for)) return 'Pick Naim, Annaliese or Joint';
  const s = Date.parse(b.start), e = Date.parse(b.end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 'Check the start and end';
  if (e - s > 60 * 86_400_000) return 'That is longer than 60 days';
  if (b.kind && !KINDS.includes(b.kind)) return 'Unknown kind';
  if (b.tz && !isValidZone(b.tz)) return 'Unknown time zone';
  if (b.endTz && !isValidZone(b.endTz)) return 'Unknown arrival time zone';
  return null;
}

export async function onRequestPost({ request, env, data }) {
  const b = await body(request);
  const problem = validatePlan(b);
  if (problem) return json({ error: problem }, 400);
  const kv = env.ZOLZ_KV;
  const plan = {
    title: String(b.title).trim(), for: b.for, start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString(),
    allDay: !!b.allDay, location: String(b.location || '').slice(0, 200), notes: String(b.notes || '').slice(0, 1000),
    kind: b.kind || 'plan', tz: b.tz || null, endTz: b.endTz || null,
    createdBy: data.me === 'naim' ? 'Naim' : 'Annaliese',
  };
  const uid = `zolz-${crypto.randomUUID()}`;
  let apple = null, appleError = null;
  const map = calendarMap(env);
  const accounts = await getJSON(kv, K.accounts, {});
  const target = writeTarget(map, accounts, plan.for);
  if (credentials(env, target.person) && target.cal) {
    try {
      apple = await putEvent(env, target.person, target.cal.url, uid, buildICS({ ...plan, uid }));
    } catch (e) { appleError = e.auth ? 'Apple rejected the password' : e.message; }
  } else appleError = 'Apple Calendar is not connected yet';

  // Show it in Zolz at once.
  if (apple) {
    const cache = await getJSON(kv, K.cal(plan.for), { events: [], objects: {} });
    const ev = { id: uid, uid, cal: plan.for, title: plan.title, location: plan.location, notes: plan.notes, start: plan.start, end: plan.end, allDay: plan.allDay, tz: plan.tz, endTz: plan.endTz, kind: plan.kind === 'plan' ? null : plan.kind, ai: false, work: false, recurring: false };
    cache.events = [...(cache.events || []), ev].sort((a, c) => Date.parse(a.start) - Date.parse(c.start));
    cache.objects = { ...(cache.objects || {}), [uid]: { uid, href: apple.href, etag: apple.etag, cal: plan.for, title: plan.title, start: plan.start, end: plan.end, location: plan.location } };
    await putJSON(kv, K.cal(plan.for), cache);
  }

  // Record it in Notion (if set up). If Apple failed, the cron Worker will add it later.
  const client = notion(env);
  const ids = dbIds(env);
  if (client && ids.plans) {
    try {
      const page = await client.pages.create({ parent: { data_source_id: ids.plans }, properties: planProps({ ...plan, synced: !!apple, createdBy: 'App' }) });
      if (apple) {
        const ledger = await getJSON(kv, K.ledger, {});
        ledger[page.id] = { uid, href: apple.href, cal: plan.for, etag: apple.etag, notionEdited: page.last_edited_time, hash: planHash(fromPlan(page)) };
        await putIfChanged(kv, K.ledger, ledger);
      }
      return json({ ok: true, apple: !!apple, queued: !apple, uid, warning: appleError });
    } catch (e) {
      if (!apple) return json({ error: `Could not save: ${appleError}; Notion: ${e.message}` }, 502);
    }
  }
  if (!apple) return json({ error: `Could not save: ${appleError}` }, 503);
  return json({ ok: true, apple: true, uid });
}
