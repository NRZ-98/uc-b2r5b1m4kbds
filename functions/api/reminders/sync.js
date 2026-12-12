// POST /api/reminders/sync: the bridge to the shared Apple Reminders list "Zolz".
// Called by the "Zolz Sync" Shortcut on Naim's iPhone (plan Appendix A). Not behind the Access
// login; needs SYNC_TOKEN_NAIM in the X-Zolz-Token header, with the same rules as /api/awake.
// Body: { items: [{ id, title, due, done }] }  Answer: { creates, adopt, done }
import { personForToken, rateLimited } from '../../../server/auth.js';
import { json, empty, body } from '../../../server/http.js';
import { notion, dbIds, queryAll, fromTask, fromReminder, rt } from '../../../server/notion.js';
import { reconcileBridge, complete } from '../../../public/lib/reminders.js';
import { PEOPLE } from '../../../public/config/people.js';

const RECENT = 3 * 86_400_000;

export async function onRequestPost({ request, env }) {
  const caller = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(`sync:${caller}`)) return empty(429);
  const person = personForToken(request.headers.get('x-zolz-token'), env, 'SYNC');
  if (!person) return empty(401);
  const client = notion(env);
  const ids = dbIds(env);
  if (!client || !ids.tasks || !ids.reminders) return json({ creates: [], adopt: [], done: [] }, 503);
  const b = await body(request);
  const phoneItems = Array.isArray(b?.items) ? b.items.slice(0, 500) : [];
  const now = Date.now();
  const tasks = (await queryAll(client, ids.tasks)).filter((p) => !p.in_trash).map(fromTask);
  const rems = (await queryAll(client, ids.reminders)).filter((p) => !p.in_trash).map(fromReminder);
  const zolz = [...tasks, ...rems].map((z) => ({ ...z, recentlyDone: z.done && now - Date.parse(z.updated) < RECENT }));
  const origin = env.APP_ORIGIN || new URL(request.url).origin;
  const makeUrl = (id) => `${origin}/i/${id}`;
  const result = reconcileBridge(phoneItems, zolz, makeUrl);
  const byId = new Map(zolz.map((z) => [z.id, z]));
  const tz = PEOPLE[person].home.tz;
  for (const c of result.changes) {
    if (c.type === 'create') {
      const due = c.due && Number.isFinite(Date.parse(c.due)) ? new Date(c.due).toISOString() : null;
      const page = await client.pages.create({
        parent: { data_source_id: due ? ids.reminders : ids.tasks },
        properties: { Title: { title: rt(c.title) }, For: { select: { name: 'Joint' } }, Done: { checkbox: !!c.done }, 'Created by': { select: { name: 'Shortcut' } }, ...(due ? { Due: { date: { start: due } } } : {}) },
      });
      await client.pages.update({ page_id: page.id, properties: { 'Reminders ID': { rich_text: rt(makeUrl(page.id)) } } });
      result.adopt.push({ id: makeUrl(page.id), title: c.title, due: c.due || '' });
    } else if (c.type === 'complete') {
      const z = byId.get(c.id);
      const next = z.kind === 'reminder' ? complete(z, tz) : { done: true };
      await client.pages.update({ page_id: c.id, properties: { Done: { checkbox: next.done }, ...(next.due && next.due !== z.due ? { Due: { date: { start: next.due } } } : {}) } });
    } else if (c.type === 'rename') {
      await client.pages.update({ page_id: c.id, properties: { Title: { title: rt(c.title) } } });
    } else if (c.type === 'stamp') {
      await client.pages.update({ page_id: c.id, properties: { 'Reminders ID': { rich_text: rt(c.remindersId) } } });
    }
  }
  return json({ creates: result.creates, adopt: result.adopt, done: result.done });
}
