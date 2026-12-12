// Calendar: Day, Week and Month, like Apple Calendar. Three colours, a filter,
// my time / their time, and quick add (saved to Apple Calendar).
import { esc, icon, seg, wireSegs, segValue, openSheet, closeSheet, toast } from './ui.js';
import { dayKey, addDaysKey, startOfDayKey, weekdayOfKey, parseDayKey, fmtTime, fmtDayKey, MONTHS, WEEKDAYS, DAY, HOUR, zonedToUtc, isValidZone } from '../lib/time.js';
import { isTravel } from '../lib/travel.js';
import { CITIES } from '../lib/cities.js';

const NAMES = { naim: 'Naim', annaliese: 'Annaliese', joint: 'Joint' };
const HOUR_PX = 52;

export const calState = { view: 'month', filter: 'all', tz: 'mine', day: null };

function viewTz(m) {
  return (calState.tz === 'theirs' ? m.people[m.them] : m.people[m.me]).place.tz;
}
function visible(m) {
  return m.events.filter((e) => calState.filter === 'all' || e.cal === calState.filter);
}
function onDay(events, key, tz) {
  const s = startOfDayKey(key, tz).getTime(), e = startOfDayKey(addDaysKey(key, 1), tz).getTime();
  return events.filter((ev) => {
    if (ev.allDay) {
      const a = ev.start.slice(0, 10), b = ev.end.slice(0, 10);
      return a <= key && key < (b > a ? b : addDaysKey(a, 1));
    }
    return Date.parse(ev.end) > s && Date.parse(ev.start) < e;
  });
}
const evClass = (e) => `ev c-${e.cal}${e.ai ? ' ai' : ''}${isTravel(e) ? ' travel' : ''}`;

/** Place overlapping events side by side. */
function layout(events, dayStart) {
  const items = events.map((e) => ({ e, s: Math.max(Date.parse(e.start), dayStart), en: Math.min(Date.parse(e.end), dayStart + DAY) }))
    .filter((x) => x.en > x.s).sort((a, b) => a.s - b.s || b.en - a.en);
  const clusters = [];
  let cur = null;
  for (const it of items) {
    if (!cur || it.s >= cur.end) { cur = { end: it.en, items: [] }; clusters.push(cur); }
    cur.end = Math.max(cur.end, it.en);
    cur.items.push(it);
  }
  for (const c of clusters) {
    const cols = [];
    for (const it of c.items) {
      let i = cols.findIndex((end) => end <= it.s);
      if (i < 0) { i = cols.length; cols.push(0); }
      cols[i] = it.en; it.col = i;
    }
    for (const it of c.items) it.cols = cols.length;
  }
  return items;
}

function hoursGrid(cls = '') {
  return Array.from({ length: 24 }, (_, h) => `<div class="hour ${cls}"><span>${h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}</span></div>`).join('');
}

function dayView(m, key) {
  const tz = viewTz(m);
  const evs = onDay(visible(m), key, tz);
  const allDay = evs.filter((e) => e.allDay);
  const timed = evs.filter((e) => !e.allDay);
  const dayStart = startOfDayKey(key, tz).getTime();
  const pxPerMs = HOUR_PX / HOUR;
  const blocks = layout(timed, dayStart).map((it) => {
    const top = (it.s - dayStart) * pxPerMs, h = Math.max(22, (it.en - it.s) * pxPerMs - 2);
    const left = `calc(52px + (100% - 56px) * ${it.col / it.cols})`, width = `calc((100% - 56px) / ${it.cols} - 2px)`;
    return `<button type="button" class="${evClass(it.e)}" data-ev="${esc(it.e.id)}" style="top:${top}px;height:${h}px;left:${left};width:${width}"><b>${esc(it.e.title)}</b>${h > 34 ? `<span>${fmtTime(new Date(Date.parse(it.e.start)), tz)}${it.e.location ? ` · ${esc(it.e.location)}` : ''}</span>` : ''}</button>`;
  }).join('');
  const isToday = key === dayKey(new Date(m.now), tz);
  const nowLine = isToday ? `<div class="nowline" style="top:${(m.now - dayStart) * pxPerMs}px"></div>` : '';
  return `<div class="card">
    ${allDay.length ? `<div class="allday">${allDay.map((e) => `<button type="button" class="${evClass(e)}" data-ev="${esc(e.id)}"><b>${esc(e.title)}</b></button>`).join('')}</div>` : ''}
    <div class="hours" id="hours" style="padding:10px 4px 10px 0">${hoursGrid()}${nowLine}<div style="position:absolute;inset:10px 4px 10px 0">${blocks}</div></div>
  </div>`;
}

function weekView(m, key) {
  const tz = viewTz(m);
  const wd = (weekdayOfKey(key) + 6) % 7;
  const monday = addDaysKey(key, -wd);
  const days = Array.from({ length: 7 }, (_, i) => addDaysKey(monday, i));
  const today = dayKey(new Date(m.now), tz);
  const vis = visible(m);
  const pxPerMs = HOUR_PX / HOUR;
  const cols = days.map((k, i) => {
    const ds = startOfDayKey(k, tz).getTime();
    return layout(onDay(vis, k, tz).filter((e) => !e.allDay), ds).map((it) => {
      const top = (it.s - ds) * pxPerMs, h = Math.max(16, (it.en - it.s) * pxPerMs - 1);
      const colW = `((100% - 40px) / 7)`;
      return `<button type="button" class="${evClass(it.e)}" data-ev="${esc(it.e.id)}" style="top:${top}px;height:${h}px;left:calc(40px + ${colW} * ${i} + ${colW} * ${it.col / it.cols});width:calc(${colW} / ${it.cols} - 1px)"><b>${esc(it.e.title)}</b></button>`;
    }).join('');
  }).join('');
  const allDays = days.map((k) => onDay(vis, k, tz).filter((e) => e.allDay));
  const hasAllDay = allDays.some((a) => a.length);
  return `<div class="card">
    <div class="week-head"><span></span>${days.map((k) => `<button type="button" data-day="${k}" class="${k === today ? 'today' : ''}">${WEEKDAYS[weekdayOfKey(k)].slice(0, 1)}<br><b style="font-size:15px">${parseDayKey(k).d}</b></button>`).join('')}</div>
    ${hasAllDay ? `<div class="week-head" style="padding:2px 0 4px"><span class="small">all-day</span>${allDays.map((a) => `<div>${a.map((e) => `<button type="button" class="${evClass(e)}" data-ev="${esc(e.id)}" style="font-size:10px;padding:1px 3px"><b>${esc(e.title)}</b></button>`).join('')}</div>`).join('')}</div>` : ''}
    <div class="hours week" id="hours" style="padding:10px 2px 10px 0">${hoursGrid()}<div style="position:absolute;inset:10px 2px 10px 0">${cols}</div></div>
  </div>`;
}

function monthView(m, key) {
  const tz = viewTz(m);
  const { y, m: mo } = parseDayKey(key);
  const first = `${y}-${String(mo).padStart(2, '0')}-01`;
  const start = addDaysKey(first, -((weekdayOfKey(first) + 6) % 7));
  const today = dayKey(new Date(m.now), tz);
  const vis = visible(m);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const k = addDaysKey(start, i);
    if (i >= 35 && parseDayKey(k).m !== mo) break;
    const cals = new Set(onDay(vis, k, tz).map((e) => e.cal));
    const dots = ['naim', 'annaliese', 'joint'].filter((c) => cals.has(c)).map((c) => `<i style="background:var(--${c})"></i>`).join('');
    const cls = [parseDayKey(k).m !== mo ? 'other' : '', k === today ? 'today' : '', k === key ? 'sel' : ''].join(' ');
    cells.push(`<button type="button" class="cell ${cls}" data-day="${k}" aria-label="${esc(fmtDayKey(k))}"><span class="num">${parseDayKey(k).d}</span><span class="dots">${dots}</span></button>`);
  }
  const list = onDay(vis, key, tz).sort((a, b) => (b.allDay - a.allDay) || Date.parse(a.start) - Date.parse(b.start));
  return `<div class="card" style="padding:0 4px 6px"><div class="month">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<div class="wd">${d}</div>`).join('')}${cells.join('')}</div></div>
    <div class="caps">${esc(fmtDayKey(key))}</div>
    <div class="card daylist">${list.length ? list.map((e) => `<button type="button" class="row" data-ev="${esc(e.id)}" style="width:100%;text-align:left">
      <span class="dot ${e.cal}"></span><span class="grow"><div class="title">${esc(e.title)}${e.ai ? ' <span class="grey small">(added by AI)</span>' : ''}</div>
      <div class="meta">${e.allDay ? 'All day' : `${fmtTime(new Date(e.start), tz)}–${fmtTime(new Date(e.end), tz)}`}${e.location ? ` · ${esc(e.location)}` : ''}</div></span></button>`).join('') : '<div class="empty" style="padding:20px">No events</div>'}</div>`;
}

export function renderCalendar(app) {
  const m = app.model;
  const tz = viewTz(m);
  if (!calState.day) calState.day = dayKey(new Date(m.now), tz);
  const key = calState.day;
  const { y, m: mo } = parseDayKey(key);
  const title = calState.view === 'month' ? `${MONTHS[mo - 1]}` : calState.view === 'week' ? `${MONTHS[mo - 1]} ${y}` : fmtDayKey(key);
  const zoneCity = (calState.tz === 'theirs' ? m.people[m.them] : m.people[m.me]).place.city;
  let body = '';
  if (calState.view === 'day') body = dayView(m, key);
  else if (calState.view === 'week') body = weekView(m, key);
  else body = monthView(m, key);
  return `<header class="nav"><div><h1>${esc(title)}</h1><div class="sub">${calState.view === 'month' ? `${y} · ` : ''}${esc(zoneCity)} time</div></div>
    <div class="nav-actions">
      <button type="button" class="icon-btn" data-nav="-1" aria-label="Previous">${icon('left')}</button>
      <button type="button" class="link" data-nav="0" style="font-size:15px">Today</button>
      <button type="button" class="icon-btn" data-nav="1" aria-label="Next">${icon('right')}</button>
      <button type="button" class="icon-btn fill" data-add aria-label="Add">${icon('plus')}</button></div></header>
    <div class="controls">
      ${seg('view', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], calState.view)}
      ${seg('filter', [['all', 'All'], ['naim', 'Naim'], ['annaliese', 'Annaliese'], ['joint', 'Joint']], calState.filter)}
      ${seg('tz', [['mine', 'My time'], ['theirs', 'Their time']], calState.tz)}
    </div>
    ${body}`;
}

export function wireCalendar(root, app) {
  const m = app.model;
  wireSegs(root, (name, v) => { calState[name] = v; app.render(); });
  root.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
    if (calState.day === b.dataset.day && calState.view === 'month') calState.view = 'day';
    calState.day = b.dataset.day;
    app.render();
  }));
  root.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.nav);
    if (n === 0) calState.day = dayKey(new Date(m.now), viewTz(m));
    else if (calState.view === 'day') calState.day = addDaysKey(calState.day, n);
    else if (calState.view === 'week') calState.day = addDaysKey(calState.day, 7 * n);
    else { const { y, m: mo } = parseDayKey(calState.day); const t = new Date(Date.UTC(y, mo - 1 + n, 1)); calState.day = t.toISOString().slice(0, 10); }
    app.render();
  }));
  root.querySelectorAll('[data-ev]').forEach((b) => b.addEventListener('click', () => showEvent(app, b.dataset.ev)));
  root.querySelector('[data-add]')?.addEventListener('click', () => quickAdd(app));
  const hours = root.querySelector('#hours');
  if (hours && calState.view !== 'month') window.scrollTo({ top: hours.getBoundingClientRect().top + window.scrollY + 7 * HOUR_PX - 120 });
}

function showEvent(app, id) {
  const m = app.model;
  const e = m.events.find((x) => x.id === id);
  if (!e) return;
  const me = m.people[m.me], them = m.people[m.them];
  const when = (p) => e.allDay ? 'All day' : `${fmtDayKey(dayKey(new Date(e.start), p.place.tz))}, ${fmtTime(new Date(e.start), p.place.tz)}–${fmtTime(new Date(e.end), p.place.tz)}`;
  openSheet({ title: 'Event', left: 'Done', html: `
    <div class="card" style="padding:16px"><div style="font-size:22px;font-weight:700">${esc(e.title)}</div>
      ${e.location ? `<div class="grey" style="margin-top:4px">${esc(e.location)}</div>` : ''}
      <div style="margin-top:12px">${esc(me.name)}: ${esc(when(me))}</div>
      <div class="grey">${esc(them.name)}: ${esc(when(them))}</div></div>
    <div class="card" style="margin-top:16px">
      <div class="row"><span class="grow">Calendar</span><span class="dot ${e.cal}"></span><span class="meta">${NAMES[e.cal]}</span></div>
      ${isTravel(e) ? '<div class="row"><span class="grow">Travel</span><span class="meta">Time zone switches on arrival</span></div>' : ''}
      ${e.ai ? '<div class="row"><span class="grow">Added by</span><span class="meta">Claude or Grok</span></div>' : ''}
      ${e.recurring ? '<div class="row"><span class="grow">Repeats</span><span class="meta">Yes</span></div>' : ''}
    </div>
    ${e.notes ? `<div class="caps">Notes</div><div class="card" style="padding:12px 16px;white-space:pre-wrap">${esc(e.notes)}</div>` : ''}
    <p class="footnote" style="margin:14px 4px">To change or delete it, use Apple Calendar. Zolz picks it up within about 5 to 15 minutes.</p>` });
}

export function quickAdd(app, preset = {}) {
  const m = app.model;
  const tz = viewTz(m);
  const now = new Date(m.now);
  const startH = new Date(Math.ceil(m.now / HOUR) * HOUR);
  const day = calState.day && calState.day > dayKey(now, tz) ? calState.day : dayKey(now, tz);
  const hh = (d) => fmtTime(d, tz);
  const zoneOptions = ['<option value="">Not set</option>', ...[...new Map(CITIES.map((c) => [c.tz, c])).values()].map((c) => `<option value="${esc(c.tz)}">${esc(c.name)}</option>`)].join('');
  const sheet = openSheet({ title: 'New Event', right: 'Add', html: `
    <div class="card"><div class="field"><input type="text" name="title" placeholder="Title" aria-label="Title" autofocus maxlength="200" value="${esc(preset.title || '')}"></div>
      <div class="field"><input type="text" name="location" placeholder="Location (for the leave-on-time nudge)" aria-label="Location" maxlength="200"></div></div>
    <div class="caps">Add to</div>
    <div class="card" style="padding:8px">${seg('for', [['naim', 'Naim'], ['annaliese', 'Annaliese'], ['joint', 'Joint']], preset.for || 'joint')}</div>
    <div class="caps">Kind</div>
    <div class="card" style="padding:8px">${seg('kind', [['plan', 'Plan'], ['travel', 'Travel'], ['extra-work', 'Extra work']], 'plan')}</div>
    <div class="caps">When (${esc((calState.tz === 'theirs' ? m.people[m.them] : m.people[m.me]).place.city)} time)</div>
    <div class="card">
      <div class="field"><label for="qa-day">Date</label><input id="qa-day" type="date" name="day" value="${day}"></div>
      <div class="field"><label for="qa-s">Starts</label><input id="qa-s" type="time" name="start" value="${hh(startH)}"></div>
      <div class="field"><label for="qa-e">Ends</label><input id="qa-e" type="time" name="end" value="${hh(new Date(startH.getTime() + HOUR))}"></div>
      <div class="field" data-arrive hidden><label for="qa-z">Arrives in</label><select id="qa-z" name="endTz">${zoneOptions}</select></div>
    </div>
    <p class="err" data-err hidden></p>
    <button type="button" class="btn" data-save>Add to Apple Calendar</button>`,
  onRight: (s) => save(s) });
  wireSegs(sheet, (name, v) => { if (name === 'kind') sheet.querySelector('[data-arrive]').hidden = v !== 'travel'; });
  sheet.querySelector('[data-save]').addEventListener('click', () => save(sheet));

  async function save(s) {
    const v = (n) => s.querySelector(`[name=${n}]`).value.trim();
    const err = s.querySelector('[data-err]');
    const [y, mo, d] = v('day').split('-').map(Number);
    const [sh, sm] = v('start').split(':').map(Number), [eh, em] = v('end').split(':').map(Number);
    if (!v('title')) { err.hidden = false; err.textContent = 'Add a title.'; return; }
    if (!y || Number.isNaN(sh) || Number.isNaN(eh)) { err.hidden = false; err.textContent = 'Check the date and times.'; return; }
    const start = zonedToUtc(y, mo, d, sh, sm, tz);
    let end = zonedToUtc(y, mo, d, eh, em, tz);
    if (end <= start) end = new Date(end.getTime() + DAY); // ends after midnight
    const kind = segValue(s, 'kind');
    const endTz = kind === 'travel' && isValidZone(v('endTz')) ? v('endTz') : null;
    const plan = { title: v('title'), location: v('location'), for: segValue(s, 'for'), kind, start: start.toISOString(), end: end.toISOString(), tz, endTz };
    const btn = s.querySelector('[data-save]');
    btn.disabled = true; btn.textContent = 'Saving…';
    const r = await app.addPlan(plan);
    if (r.ok) { closeSheet(); toast(r.message || 'Added'); }
    else { err.hidden = false; err.textContent = r.error; btn.disabled = false; btn.textContent = 'Add to Apple Calendar'; }
  }
}
