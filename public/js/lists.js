// To-do (like Apple Reminders lists), Reminders (Overdue / Today / Scheduled), Notes (like
// Apple Notes) and the Trips sheet. Data lives in Notion; the shared Apple Reminders list
// "Zolz" is bridged by the "Zolz Sync" Shortcut on Naim's iPhone.
import { esc, icon, seg, wireSegs, segValue, openSheet, closeSheet, toast, switchEl } from './ui.js';
import { groupReminders, suggestAssignee } from '../lib/reminders.js';
import { visibleNotes } from '../lib/notes.js';
import { statusAt } from '../lib/status.js';
import { fmtTime, fmtDayKey, dayKey, zonedToUtc, DAY, fmtDuration } from '../lib/time.js';

const NAMES = { naim: 'Naim', annaliese: 'Annaliese', joint: 'Joint' };
export const listState = { todoFilter: 'all', showDone: false, noteQuery: '' };

/** When someone is next awake and not at work. */
export function nextFree(intervals, now) {
  let t = now;
  for (let i = 0; i < 12; i++) {
    const s = statusAt(intervals, t);
    if (s.kind === 'awake') return t;
    if (!s.until) return null;
    t = s.until + 1;
  }
  return null;
}

function notReady(app, type) {
  const l = app.lists[type];
  if (l === undefined) return '<div class="empty">Loading…</div>';
  if (l === null) return `<div class="empty">This list needs Notion connected.<br><span class="small">See docs/SETUP.md, step 4.</span></div>`;
  return null;
}

const check = (item) => `<button type="button" class="check c-${item.for}${item.done ? ' on' : ''}" data-done="${esc(item.id)}" role="checkbox" aria-checked="${!!item.done}" aria-label="Done: ${esc(item.title)}"></button>`;

/* ---------- To-do ---------- */
export function renderTodo(app) {
  const m = app.model;
  const head = `<header class="nav"><div><h1>To-do</h1></div><div class="nav-actions"><button type="button" class="icon-btn fill" data-add aria-label="New to-do">${icon('plus')}</button></div></header>
    <div class="controls">${seg('todoFilter', [['all', 'All'], ['mine', 'Mine'], ['theirs', 'Theirs'], ['shared', 'Shared']], listState.todoFilter)}</div>`;
  const nr = notReady(app, 'tasks');
  if (nr) return head + nr;
  const f = listState.todoFilter;
  const items = app.lists.tasks.filter((t) => f === 'all' || (f === 'mine' && t.for === m.me) || (f === 'theirs' && t.for === m.them) || (f === 'shared' && t.for === 'joint'));
  const open = items.filter((t) => !t.done), done = items.filter((t) => t.done);
  const row = (t) => `<div class="row indent${t.done ? ' done' : ''}">${check(t)}<button type="button" class="grow" data-edit="${esc(t.id)}"><div class="title">${esc(t.title)}</div>${t.due ? `<div class="due">${esc(fmtDayKey(t.due.slice(0, 10)))}</div>` : ''}</button><span class="dot ${t.for}" title="${NAMES[t.for]}"></span></div>`;
  return `${head}
    <div class="card">${open.map(row).join('') || '<div class="empty" style="padding:24px">All done</div>'}
      <button type="button" class="row add-row" data-add style="width:100%">${icon('plus', 'style="width:22px;height:22px"')}<span>New to-do</span></button></div>
    ${done.length ? `<button type="button" class="link" data-showdone style="margin:14px 4px;font-size:15px">${listState.showDone ? 'Hide' : 'Show'} completed (${done.length})</button>` : ''}
    ${listState.showDone && done.length ? `<div class="card">${done.map(row).join('')}</div>` : ''}`;
}

function todoSheet(app, item = null) {
  const m = app.model;
  const free = { naim: nextFree(m.people.naim.intervals, m.now), annaliese: nextFree(m.people.annaliese.intervals, m.now) };
  const suggestion = suggestAssignee(free);
  const when = (id) => (free[id] === null ? 'not soon' : free[id] <= m.now + 60_000 ? 'free now' : `free in ${fmtDuration(free[id] - m.now)}`);
  const sheet = openSheet({ title: item ? 'To-do' : 'New To-do', right: item ? 'Save' : 'Add', html: `
    <div class="card"><div class="field"><input type="text" name="title" placeholder="Title" aria-label="Title" maxlength="200" value="${esc(item?.title || '')}" autofocus></div></div>
    <div class="caps">For</div>
    <div class="card" style="padding:8px">${seg('for', [['naim', 'Naim'], ['annaliese', 'Annaliese'], ['joint', 'Joint']], item?.for || 'joint')}</div>
    ${item ? '' : `<div class="suggest" style="padding:8px 4px 0">Suggested: <b>${NAMES[suggestion]}</b> (${esc(when(suggestion))})<button type="button" class="chip" data-suggest="${suggestion}">Use</button><button type="button" class="chip" data-suggest="${suggestion === 'naim' ? 'annaliese' : 'naim'}">Swap</button></div>`}
    <div class="caps">Due (optional)</div>
    <div class="card"><div class="field"><label for="td-d">Date</label><input id="td-d" type="date" name="due" value="${esc(item?.due ? item.due.slice(0, 10) : '')}"></div></div>
    ${item ? '<button type="button" class="btn danger" data-delete>Delete</button>' : ''}`, onRight: save });
  let auto = false;
  wireSegs(sheet, () => { auto = false; });
  sheet.querySelectorAll('[data-suggest]').forEach((b) => b.addEventListener('click', () => {
    sheet.querySelectorAll('[data-seg=for] button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.value === b.dataset.suggest)));
    auto = true;
  }));
  sheet.querySelector('[data-delete]')?.addEventListener('click', async () => { await app.saveItem('tasks', 'PATCH', { id: item.id, delete: true }); closeSheet(); });
  async function save(s) {
    const title = s.querySelector('[name=title]').value.trim();
    if (!title) return;
    const due = s.querySelector('[name=due]').value || null;
    const body = { title, for: segValue(s, 'for'), due, ...(item ? { id: item.id } : { assignedBy: auto ? 'Auto' : 'Manual' }) };
    const r = await app.saveItem('tasks', item ? 'PATCH' : 'POST', body);
    if (r.ok) closeSheet(); else toast(r.error);
  }
}

/* ---------- Reminders ---------- */
export function renderReminders(app) {
  const m = app.model;
  const tz = m.people[m.me].place.tz;
  const head = `<header class="nav"><div><h1>Reminders</h1></div><div class="nav-actions"><button type="button" class="icon-btn fill" data-add aria-label="New reminder">${icon('plus')}</button></div></header>`;
  const nr = notReady(app, 'reminders');
  if (nr) return head + nr;
  const g = groupReminders(app.lists.reminders, new Date(m.now), tz);
  const row = (r, late) => `<div class="row indent${r.done ? ' done' : ''}">${check(r)}<button type="button" class="grow" data-edit="${esc(r.id)}"><div class="title">${esc(r.title)}</div>
    ${r.due ? `<div class="due${late ? ' late' : ''}">${esc(dayKey(new Date(r.due), tz) === dayKey(new Date(m.now), tz) ? '' : `${fmtDayKey(dayKey(new Date(r.due), tz))}, `)}${r.hasTime === false ? '' : fmtTime(new Date(r.due), tz)}${r.repeat && r.repeat !== 'None' ? ` · ${esc(r.repeat)}` : ''}</div>` : ''}</button><span class="dot ${r.for}" title="${NAMES[r.for]}"></span></div>`;
  const group = (name, list, cls, late = false) => list.length ? `<div class="group-title ${cls}"><span>${name}</span><span class="grey small">${list.length}</span></div><div class="card">${list.map((r) => row(r, late)).join('')}</div>` : '';
  const total = g.overdue.length + g.today.length + g.scheduled.length + g.none.length;
  return `${head}
    ${group('Overdue', g.overdue, 'red', true)}${group('Today', g.today, 'blue')}${group('Scheduled', g.scheduled, '')}${group('No date', g.none, '')}
    ${total ? '' : '<div class="empty">Nothing to remember</div>'}
    <button type="button" class="link" data-add style="margin:16px 4px;font-size:17px;display:flex;gap:6px;align-items:center">${icon('plus', 'style="width:22px;height:22px"')}New Reminder</button>
    ${g.done.length ? `<button type="button" class="link" data-showdone style="margin:0 4px;font-size:15px">${listState.showDone ? 'Hide' : 'Show'} completed (${g.done.length})</button>${listState.showDone ? `<div class="card" style="margin-top:8px">${g.done.map((r) => row(r)).join('')}</div>` : ''}` : ''}
    <p class="footnote" style="margin:16px 4px">Phone alerts arrive at the due time, held while the person is asleep. The shared Apple Reminders list "Zolz" catches up within minutes to hours.</p>`;
}

function reminderSheet(app, item = null) {
  const m = app.model;
  const tz = m.people[m.me].place.tz;
  const d = item?.due ? new Date(item.due) : new Date(Math.ceil((m.now + 3_600_000) / 3_600_000) * 3_600_000);
  const sheet = openSheet({ title: item ? 'Reminder' : 'New Reminder', right: item ? 'Save' : 'Add', html: `
    <div class="card"><div class="field"><input type="text" name="title" placeholder="Title" aria-label="Title" maxlength="200" value="${esc(item?.title || '')}" autofocus></div></div>
    <div class="caps">For</div><div class="card" style="padding:8px">${seg('for', [['naim', 'Naim'], ['annaliese', 'Annaliese'], ['joint', 'Joint']], item?.for || 'joint')}</div>
    <div class="caps">Due (${esc(m.people[m.me].place.city)} time)</div>
    <div class="card"><div class="field"><label for="r-d">Date</label><input id="r-d" type="date" name="day" value="${dayKey(d, tz)}"></div>
      <div class="field"><label for="r-t">Time</label><input id="r-t" type="time" name="time" value="${fmtTime(d, tz)}"></div></div>
    <div class="caps">Repeat</div><div class="card" style="padding:8px">${seg('repeat', [['None', 'Never'], ['Daily', 'Daily'], ['Weekly', 'Weekly'], ['Monthly', 'Monthly']], item?.repeat || 'None')}</div>
    ${item ? '<button type="button" class="btn danger" data-delete>Delete</button>' : ''}`, onRight: save });
  wireSegs(sheet, () => {});
  sheet.querySelector('[data-delete]')?.addEventListener('click', async () => { await app.saveItem('reminders', 'PATCH', { id: item.id, delete: true }); closeSheet(); });
  async function save(s) {
    const title = s.querySelector('[name=title]').value.trim();
    if (!title) return;
    const [y, mo, dd] = s.querySelector('[name=day]').value.split('-').map(Number);
    const [h, mi] = (s.querySelector('[name=time]').value || '09:00').split(':').map(Number);
    const due = y ? zonedToUtc(y, mo, dd, h, mi, tz).toISOString() : null;
    const body = { title, for: segValue(s, 'for'), due, repeat: segValue(s, 'repeat'), ...(item ? { id: item.id } : {}) };
    const r = await app.saveItem('reminders', item ? 'PATCH' : 'POST', body);
    if (r.ok) closeSheet(); else toast(r.error);
  }
}

/* ---------- Notes ---------- */
export function renderNotes(app) {
  const head = `<header class="nav"><div><h1>Notes</h1></div><div class="nav-actions"><button type="button" class="icon-btn fill" data-add aria-label="New note">${icon('plus')}</button></div></header>
    <label class="search">${icon('search', 'style="width:18px;height:18px"')}<input type="search" placeholder="Search" data-search value="${esc(listState.noteQuery)}" aria-label="Search notes"></label>`;
  const nr = notReady(app, 'notes');
  if (nr) return head + nr;
  const now = app.model.now;
  const notes = visibleNotes(app.lists.notes, now, listState.noteQuery);
  const row = (n) => `<button type="button" class="row note-row" data-edit="${esc(n.id)}" style="width:100%;text-align:left"><span class="grow"><div class="title">${esc(n.title)}</div>
    <div class="preview">${n.type === 'Short note' && n.expires ? `<span style="color:#FF9500">Disappears in ${esc(fmtDuration(Date.parse(n.expires) - now))}</span> ` : ''}${esc((n.body || '').split('\n')[0] || 'No additional text')}</div></span>${n.pinned ? icon('pin', 'style="width:16px;height:16px;color:var(--grey)"') : ''}</button>`;
  const pinned = notes.filter((n) => n.pinned), rest = notes.filter((n) => !n.pinned);
  return `${head}
    ${pinned.length ? `<div class="group-title">Pinned</div><div class="card">${pinned.map(row).join('')}</div>` : ''}
    ${rest.length ? `<div class="group-title">Notes</div><div class="card">${rest.map(row).join('')}</div>` : ''}
    ${notes.length ? '' : `<div class="empty">${listState.noteQuery ? 'No results' : 'No notes'}</div>`}
    <p class="footnote" style="margin:16px 4px">Short notes disappear on their own after 24 hours.</p>`;
}

function noteSheet(app, item = null) {
  const sheet = openSheet({ title: item ? 'Note' : 'New Note', right: 'Done', html: `
    <div class="card"><div class="field"><input type="text" name="title" placeholder="Title" aria-label="Title" maxlength="200" value="${esc(item?.title || '')}" autofocus></div>
      <div class="field"><textarea name="body" placeholder="Note" aria-label="Note" maxlength="1900">${esc(item?.body || '')}</textarea></div></div>
    <div class="caps">Type</div><div class="card" style="padding:8px">${seg('type', [['Note', 'Note'], ['Short note', 'Short note (24 h)']], item?.type || 'Note')}</div>
    <div class="card" style="margin-top:16px"><div class="row"><span class="grow">Pin to top</span>${switchEl('pinned', item?.pinned, 'Pin to top')}</div></div>
    ${item ? '<button type="button" class="btn danger" data-delete>Delete</button>' : ''}`, onRight: save });
  wireSegs(sheet, () => {});
  sheet.querySelectorAll('[data-switch]').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true'))));
  sheet.querySelector('[data-delete]')?.addEventListener('click', async () => { await app.saveItem('notes', 'PATCH', { id: item.id, delete: true }); closeSheet(); });
  async function save(s) {
    const title = s.querySelector('[name=title]').value.trim();
    const body = s.querySelector('[name=body]').value;
    if (!title && !body.trim()) { closeSheet(); return; }
    const data = { title: title || body.trim().split('\n')[0].slice(0, 80), body, type: segValue(s, 'type'), pinned: s.querySelector('[data-switch=pinned]').getAttribute('aria-checked') === 'true', ...(item ? { id: item.id } : {}) };
    if (item && data.type !== item.type) data.expires = data.type === 'Short note' ? new Date(Date.now() + DAY).toISOString() : null;
    const r = await app.saveItem('notes', item ? 'PATCH' : 'POST', data);
    if (r.ok) closeSheet(); else toast(r.error);
  }
}

/* ---------- Trips ---------- */
export function openTrips(app) {
  const m = app.model;
  const trips = [...m.trips].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const sheet = openSheet({ title: 'Trips', left: 'Done', html: `
    <p class="footnote" style="margin:0 4px 10px">A countdown starts only when Confirmed is on.</p>
    <div class="card">${trips.length ? trips.map((t) => `<div class="row"><span class="grow"><div class="title">${esc(t.name)}</div><div class="meta">${esc(t.where || '')}${t.start ? ` · ${esc(fmtDayKey(t.start.slice(0, 10)))}` : ''}${t.end ? `–${esc(fmtDayKey(t.end.slice(0, 10)))}` : ''}</div></span>
      <span class="small grey">Confirmed</span>${switchEl(`trip:${t.id}`, t.confirmed, `Confirmed: ${t.name}`)}</div>`).join('') : '<div class="empty" style="padding:20px">No trips yet</div>'}</div>
    <div class="caps">New trip</div>
    <div class="card"><div class="field"><input type="text" name="name" placeholder="Name" aria-label="Trip name" maxlength="120"></div>
      <div class="field"><input type="text" name="where" placeholder="Where" aria-label="Where" maxlength="120"></div>
      <div class="field"><label for="tr-s">Starts</label><input id="tr-s" type="date" name="start"></div>
      <div class="field"><label for="tr-e">Ends</label><input id="tr-e" type="date" name="end"></div></div>
    <div class="card" style="margin-top:12px;padding:8px">${seg('who', [['Both', 'Both'], ['Naim', 'Naim'], ['Annaliese', 'Annaliese']], 'Both')}</div>
    <button type="button" class="btn" data-addtrip>Add trip</button>` });
  wireSegs(sheet, () => {});
  sheet.querySelectorAll('[data-switch]').forEach((b) => b.addEventListener('click', async () => {
    const on = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(on));
    const r = await app.saveItem('trips', 'PATCH', { id: b.dataset.switch.slice(5), confirmed: on });
    if (!r.ok) { b.setAttribute('aria-checked', String(!on)); toast(r.error); }
  }));
  sheet.querySelector('[data-addtrip]').addEventListener('click', async () => {
    const v = (n) => sheet.querySelector(`[name=${n}]`).value.trim();
    if (!v('name') || !v('start')) { toast('Add a name and a start date'); return; }
    const r = await app.saveItem('trips', 'POST', { name: v('name'), where: v('where'), start: v('start'), end: v('end') || v('start'), who: segValue(sheet, 'who') });
    if (r.ok) openTrips(app); else toast(r.error);
  });
}

/* ---------- wiring ---------- */
export function wireLists(root, app, tab) {
  wireSegs(root, (name, v) => { listState[name] = v; app.render(); });
  const type = { todo: 'tasks', reminders: 'reminders', notes: 'notes' }[tab];
  root.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async () => {
    const item = app.lists[type].find((x) => x.id === b.dataset.done);
    if (!item) return;
    b.classList.toggle('on');
    const r = await app.saveItem(type, 'PATCH', { id: item.id, done: !item.done, tz: app.model.people[app.model.me].place.tz });
    if (!r.ok) toast(r.error);
  }));
  root.querySelector('[data-showdone]')?.addEventListener('click', () => { listState.showDone = !listState.showDone; app.render(); });
  const sheetFor = { todo: todoSheet, reminders: reminderSheet, notes: noteSheet }[tab];
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => sheetFor(app)));
  root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => sheetFor(app, app.lists[type].find((x) => x.id === b.dataset.edit))));
  const search = root.querySelector('[data-search]');
  if (search) search.addEventListener('input', () => {
    listState.noteQuery = search.value;
    const pos = search.selectionStart;
    app.render();
    const s2 = document.querySelector('[data-search]');
    s2.focus(); s2.setSelectionRange(pos, pos);
  });
}
