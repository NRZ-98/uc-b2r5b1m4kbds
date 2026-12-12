// Notion: the data store for Plans, Tasks, Reminders, Notes and Trips (plan section 5.3).
// The integration token is the NOTION_TOKEN secret; the data source ids are in NOTION_DB_IDS
// (JSON: {"plans":"...","tasks":"...","reminders":"...","notes":"...","trips":"..."}).
import { Client } from '@notionhq/client';

export function notion(env) {
  if (!env.NOTION_TOKEN) return null;
  return new Client({ auth: env.NOTION_TOKEN, fetch: (...a) => fetch(...a) });
}

export function dbIds(env) {
  try { return env.NOTION_DB_IDS ? JSON.parse(env.NOTION_DB_IDS) : {}; } catch { return {}; }
}

const FOR = { Naim: 'naim', Annaliese: 'annaliese', Joint: 'joint' };
const FOR_NAME = { naim: 'Naim', annaliese: 'Annaliese', joint: 'Joint' };
export const forName = (f) => FOR_NAME[f] || 'Joint';

const plain = (rt) => (rt || []).map((t) => t.plain_text).join('');
const prop = (page, name) => page.properties?.[name];
const title = (page, name = 'Title') => plain(prop(page, name)?.title);
const textP = (page, name) => plain(prop(page, name)?.rich_text);
const select = (page, name) => prop(page, name)?.select?.name || null;
const check = (page, name) => !!prop(page, name)?.checkbox;
const date = (page, name) => prop(page, name)?.date || null;

export const rt = (s) => [{ type: 'text', text: { content: String(s || '').slice(0, 1900) } }];

/** Read every page of a data source (handles paging). */
export async function queryAll(client, dataSourceId, extra = {}) {
  const out = [];
  let cursor;
  do {
    const res = await client.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100, ...extra });
    out.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return out;
}

export const fromPlan = (p) => ({
  pageId: p.id,
  title: title(p),
  for: FOR[select(p, 'For')] || 'joint',
  start: date(p, 'Start')?.start || null,
  end: date(p, 'End')?.start || date(p, 'Start')?.end || null,
  tz: textP(p, 'Time zone') || null,
  kind: (select(p, 'Kind') || 'Plan').toLowerCase().replace(' ', '-'),
  createdBy: select(p, 'Created by') || 'App',
  synced: check(p, 'Synced to Apple'),
  notes: textP(p, 'Notes'),
  location: textP(p, 'Location'),
  lastEdited: p.last_edited_time,
});

export function planProps(plan) {
  const kind = { plan: 'Plan', travel: 'Travel', 'extra-work': 'Extra work', work: 'Extra work' }[plan.kind] || 'Plan';
  const props = {
    Title: { title: rt(plan.title) },
    For: { select: { name: forName(plan.for) } },
    Start: { date: { start: plan.start } },
    End: { date: { start: plan.end } },
    Kind: { select: { name: kind } },
    'Synced to Apple': { checkbox: !!plan.synced },
  };
  if (plan.tz) props['Time zone'] = { rich_text: rt(plan.tz) };
  if (plan.createdBy) props['Created by'] = { select: { name: plan.createdBy } };
  if (plan.notes !== undefined) props.Notes = { rich_text: rt(plan.notes) };
  if (plan.location !== undefined) props.Location = { rich_text: rt(plan.location) };
  return props;
}

export const fromTask = (p) => ({
  id: p.id, kind: 'task', title: title(p), for: FOR[select(p, 'For')] || 'joint', done: check(p, 'Done'),
  due: date(p, 'Due')?.start || null, assignedBy: select(p, 'Assigned by') || 'Manual', createdBy: select(p, 'Created by') || 'App',
  notes: textP(p, 'Notes'), remindersId: textP(p, 'Reminders ID') || null, updated: p.last_edited_time,
});
export const fromReminder = (p) => ({
  id: p.id, kind: 'reminder', title: title(p), for: FOR[select(p, 'For')] || 'joint', done: check(p, 'Done'),
  due: date(p, 'Due')?.start || null, hasTime: /T/.test(date(p, 'Due')?.start || ''), repeat: select(p, 'Repeat') || 'None',
  lastNudged: textP(p, 'Last nudged') || null, createdBy: select(p, 'Created by') || 'App',
  remindersId: textP(p, 'Reminders ID') || null, updated: p.last_edited_time,
});
export const fromNote = (p) => ({
  id: p.id, title: title(p), body: textP(p, 'Body'), for: FOR[select(p, 'For')] || 'joint', pinned: check(p, 'Pinned'),
  type: select(p, 'Type') || 'Note', expires: date(p, 'Expires')?.start || null, createdBy: select(p, 'Created by') || 'App', updated: p.last_edited_time,
});
export const fromTrip = (p) => ({
  id: p.id, name: title(p, 'Name'), where: textP(p, 'Where'), start: date(p, 'Start')?.start || null, end: date(p, 'End')?.start || null,
  who: select(p, 'Who') || 'Both', confirmed: check(p, 'Confirmed'), tz: textP(p, 'Time zone') || null, notes: textP(p, 'Notes'),
  createdBy: select(p, 'Created by') || 'App',
});

/** Property schemas, used by scripts/notion-setup.mjs to create the databases. */
const who = { select: { options: [{ name: 'Naim', color: 'green' }, { name: 'Annaliese', color: 'blue' }, { name: 'Joint', color: 'red' }] } };
const creator = { select: { options: ['Naim', 'Annaliese', 'Claude', 'Grok', 'App', 'Shortcut'].map((name) => ({ name })) } };
export const SCHEMAS = {
  plans: { title: 'Zolz Plans', properties: {
    Title: { title: {} }, For: who, Start: { date: {} }, End: { date: {} }, 'Time zone': { rich_text: {} },
    Kind: { select: { options: [{ name: 'Plan' }, { name: 'Travel' }, { name: 'Extra work' }] } }, 'Created by': creator,
    'Synced to Apple': { checkbox: {} }, Location: { rich_text: {} }, Notes: { rich_text: {} } } },
  tasks: { title: 'Zolz Tasks', properties: {
    Title: { title: {} }, For: who, Done: { checkbox: {} }, Due: { date: {} },
    'Assigned by': { select: { options: [{ name: 'Manual' }, { name: 'Auto' }] } }, 'Created by': creator, Notes: { rich_text: {} }, 'Reminders ID': { rich_text: {} } } },
  reminders: { title: 'Zolz Reminders', properties: {
    Title: { title: {} }, For: who, Due: { date: {} }, Repeat: { select: { options: ['None', 'Daily', 'Weekly', 'Monthly'].map((name) => ({ name })) } },
    Done: { checkbox: {} }, 'Last nudged': { rich_text: {} }, 'Created by': creator, 'Reminders ID': { rich_text: {} } } },
  notes: { title: 'Zolz Notes', properties: {
    Title: { title: {} }, Body: { rich_text: {} }, For: who, Pinned: { checkbox: {} },
    Type: { select: { options: [{ name: 'Note' }, { name: 'Short note' }] } }, Expires: { date: {} }, 'Created by': creator } },
  trips: { title: 'Zolz Trips', properties: {
    Name: { title: {} }, Where: { rich_text: {} }, Start: { date: {} }, End: { date: {} },
    Who: { select: { options: [{ name: 'Both' }, { name: 'Naim' }, { name: 'Annaliese' }] } }, Confirmed: { checkbox: {} },
    'Time zone': { rich_text: {} }, 'Created by': creator, Notes: { rich_text: {} } } },
};
