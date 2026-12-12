// Shared handlers for the step B lists kept in Notion: tasks, reminders, notes, trips.
import { json, body } from './http.js';
import { notion, dbIds, queryAll, rt, forName, fromTask, fromReminder, fromNote, fromTrip } from './notion.js';
import { complete } from '../public/lib/reminders.js';
import { defaultExpiry } from '../public/lib/notes.js';
import { getJSON, putIfChanged, K } from './kv.js';

const FOR = ['naim', 'annaliese', 'joint'];
const who = (me) => (me === 'naim' ? 'Naim' : 'Annaliese');
const dateOrNull = (v) => (v ? { date: { start: String(v) } } : { date: null });

export const TYPES = {
  tasks: {
    from: fromTask,
    props(b, me, creating) {
      const p = {};
      if (b.title !== undefined) p.Title = { title: rt(b.title) };
      if (b.for !== undefined) { if (!FOR.includes(b.for)) throw new Error('Pick Naim, Annaliese or Joint'); p.For = { select: { name: forName(b.for) } }; }
      if (b.done !== undefined) p.Done = { checkbox: !!b.done };
      if (b.due !== undefined) p.Due = dateOrNull(b.due);
      if (b.assignedBy !== undefined) p['Assigned by'] = { select: { name: b.assignedBy === 'Auto' ? 'Auto' : 'Manual' } };
      if (b.notes !== undefined) p.Notes = { rich_text: rt(b.notes) };
      if (creating) p['Created by'] = { select: { name: who(me) } };
      return p;
    },
  },
  reminders: {
    from: fromReminder,
    props(b, me, creating) {
      const p = TYPES.tasks.props({ ...b, assignedBy: undefined, notes: undefined }, me, creating);
      if (b.repeat !== undefined) p.Repeat = { select: { name: ['None', 'Daily', 'Weekly', 'Monthly'].includes(b.repeat) ? b.repeat : 'None' } };
      return p;
    },
  },
  notes: {
    from: fromNote,
    props(b, me, creating) {
      const p = {};
      if (b.title !== undefined) p.Title = { title: rt(b.title) };
      if (b.body !== undefined) p.Body = { rich_text: rt(b.body) };
      if (b.for !== undefined) { if (!FOR.includes(b.for)) throw new Error('Pick Naim, Annaliese or Joint'); p.For = { select: { name: forName(b.for) } }; }
      if (b.pinned !== undefined) p.Pinned = { checkbox: !!b.pinned };
      if (b.type !== undefined) {
        p.Type = { select: { name: b.type === 'Short note' ? 'Short note' : 'Note' } };
        if (creating && b.type === 'Short note' && !b.expires) p.Expires = { date: { start: defaultExpiry(Date.now()) } };
      }
      if (b.expires !== undefined) p.Expires = dateOrNull(b.expires);
      if (creating) { p['Created by'] = { select: { name: who(me) } }; if (!p.For) p.For = { select: { name: 'Joint' } }; }
      return p;
    },
  },
  trips: {
    from: fromTrip,
    props(b, me, creating) {
      const p = {};
      if (b.name !== undefined) p.Name = { title: rt(b.name) };
      if (b.where !== undefined) p.Where = { rich_text: rt(b.where) };
      if (b.start !== undefined) p.Start = dateOrNull(b.start);
      if (b.end !== undefined) p.End = dateOrNull(b.end);
      if (b.who !== undefined) p.Who = { select: { name: ['Both', 'Naim', 'Annaliese'].includes(b.who) ? b.who : 'Both' } };
      if (b.confirmed !== undefined) p.Confirmed = { checkbox: !!b.confirmed };
      if (b.notes !== undefined) p.Notes = { rich_text: rt(b.notes) };
      if (creating) { p['Created by'] = { select: { name: who(me) } }; if (b.confirmed === undefined) p.Confirmed = { checkbox: false }; }
      return p;
    },
  },
};

function setup(env, type) {
  const client = notion(env);
  const id = dbIds(env)[type];
  return client && id ? { client, id } : null;
}

export function handlers(type) {
  const T = TYPES[type];
  const notReady = () => json({ error: 'Notion is not connected yet', items: [] }, 503);
  return {
    async onRequestGet({ env }) {
      const s = setup(env, type);
      if (!s) return notReady();
      const pages = await queryAll(s.client, s.id);
      return json({ items: pages.filter((p) => !p.in_trash).map(T.from) });
    },
    async onRequestPost({ request, env, data }) {
      const s = setup(env, type);
      if (!s) return notReady();
      const b = await body(request);
      if (!b || !String(b.title ?? b.name ?? '').trim()) return json({ error: 'Add a title' }, 400);
      let props;
      try { props = T.props({ for: 'joint', ...b }, data.me, true); } catch (e) { return json({ error: e.message }, 400); }
      const page = await s.client.pages.create({ parent: { data_source_id: s.id }, properties: props });
      const item = T.from(page);
      if (type === 'trips') await refreshTrips(env, s);
      return json({ ok: true, item });
    },
    async onRequestPatch({ request, env, data }) {
      const s = setup(env, type);
      if (!s) return notReady();
      const b = await body(request);
      if (!b?.id) return json({ error: 'Which item?' }, 400);
      let changes = { ...b };
      if (type === 'reminders' && b.done === true) {
        // A repeating reminder moves on to its next due date instead of closing.
        const cur = fromReminder(await s.client.pages.retrieve({ page_id: b.id }));
        const next = complete(cur, b.tz || 'UTC');
        changes = { ...changes, done: next.done, due: next.due };
      }
      let props;
      try { props = T.props(changes, data.me, false); } catch (e) { return json({ error: e.message }, 400); }
      const page = await s.client.pages.update({ page_id: b.id, properties: props, ...(b.delete ? { in_trash: true } : {}) });
      if (type === 'trips') await refreshTrips(env, s);
      return json({ ok: true, item: T.from(page) });
    },
  };
}

async function refreshTrips(env, s) {
  const trips = (await queryAll(s.client, s.id)).filter((p) => !p.in_trash).map(fromTrip);
  await putIfChanged(env.ZOLZ_KV, K.trips, trips);
}

export { getJSON };
