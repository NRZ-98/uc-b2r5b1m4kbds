// Zolz Dash app: tabs, data loading, banners, and the ticking clocks.
import { esc, icon, toast } from './ui.js';
import { loadState, buildModel } from './store.js';
import { startTheme } from './theme.js';
import { tickClocks } from './clock.js';
import { renderDashboard, wireDashboard } from './dashboard.js';
import { renderCalendar, wireCalendar } from './calendar.js';
import { renderTodo, renderReminders, renderNotes, wireLists, openTrips } from './lists.js';
import { openSettings } from './settings.js';
import { fakeState, fakeLists } from '../demo/fake.js';
import { lastUpdatedLabel, syncBroken } from '../lib/freshness.js';
import { complete } from '../lib/reminders.js';
import { defaultExpiry } from '../lib/notes.js';

const TABS = [
  ['dashboard', 'Dashboard', 'dashboard'],
  ['calendar', 'Calendar', 'calendar'],
  ['todo', 'To-do', 'todo'],
  ['reminders', 'Reminders', 'reminders'],
  ['notes', 'Notes', 'notes'],
];

const params = new URLSearchParams(location.search);
const app = {
  mode: 'loading',
  state: null,
  model: null,
  tab: 'dashboard',
  lists: {},
  demo: params.has('demo'),
  render,
  async refresh() {
    const r = await loadState({ demo: app.demo, fake: () => fakeState(new Date(), params.get('as') === 'annaliese' ? 'annaliese' : 'naim') });
    app.mode = r.mode;
    if (r.mode === 'demo') app.demo = true;
    if (r.state || r.mode === 'loggedout') app.state = r.state;
    render();
  },
  async loadList(type) {
    if (app.demo) { app.lists[type] ??= fakeLists()[type]; return; }
    try {
      const res = await fetch(`/api/${type}`, { credentials: 'same-origin', redirect: 'manual' });
      if (res.status === 503) app.lists[type] = null;
      else if (res.ok) app.lists[type] = (await res.json()).items;
      else if (res.type === 'opaqueredirect' || res.status === 401) { app.mode = 'loggedout'; app.state = null; }
    } catch { /* keep what we have */ }
    render();
  },
  async saveItem(type, method, body) {
    if (app.demo) return demoSave(type, method, body);
    try {
      const res = await fetch(`/api/${type}`, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'Could not save' };
      if (type === 'trips') await app.refresh(); else await app.loadList(type);
      return { ok: true };
    } catch { return { ok: false, error: 'No connection. Try again in a moment.' }; }
  },
  async addPlan(plan) {
    if (app.demo) {
      app.state.events.push({ ...plan, id: `demo-${Date.now()}`, uid: 'x', cal: plan.for, allDay: false, kind: plan.kind === 'plan' ? null : plan.kind });
      render();
      return { ok: true, message: 'Added (demo only)' };
    }
    try {
      const res = await fetch('/api/plans', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'Could not save' };
      await app.refresh();
      return { ok: true, message: data.apple ? 'Added to Apple Calendar' : 'Saved. It will reach Apple Calendar shortly.' };
    } catch { return { ok: false, error: 'No connection. Try again in a moment.' }; }
  },
  async saveSettings(person, changes) {
    if (app.demo) { app.state.people[person].saved = { ...app.state.people[person].saved, ...changes }; render(); return { ok: true }; }
    try {
      const res = await fetch('/api/settings', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person, changes }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'Could not save' };
      await app.refresh();
      return { ok: true };
    } catch { return { ok: false, error: 'No connection' }; }
  },
  async approveSync() {
    if (app.demo) return { ok: true };
    const res = await fetch('/api/sync/approve', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    if (res && res.ok) { await app.refresh(); return { ok: true }; }
    return { ok: false, error: 'Could not approve' };
  },
};

function demoSave(type, method, body) {
  if (type === 'trips') {
    const t = app.state.trips;
    if (method === 'POST') t.push({ id: `t${Date.now()}`, confirmed: false, ...body });
    else Object.assign(t.find((x) => x.id === body.id) || {}, body);
    render();
    return { ok: true };
  }
  const list = app.lists[type];
  if (method === 'POST') list.push({ id: `d${Date.now()}`, done: false, for: 'joint', ...body, ...(body.type === 'Short note' ? { expires: defaultExpiry(Date.now()) } : {}), updated: new Date().toISOString() });
  else {
    const i = list.findIndex((x) => x.id === body.id);
    if (i >= 0) {
      if (body.delete) list.splice(i, 1);
      else if (type === 'reminders' && body.done === true) list[i] = complete(list[i], body.tz || 'UTC');
      else Object.assign(list[i], body, { updated: new Date().toISOString() });
    }
  }
  render();
  return { ok: true };
}

function banners() {
  const out = [];
  if (app.mode === 'demo') out.push('<div class="banner blue">Demo with fake data. Nothing here is real.</div>');
  if (app.mode === 'offline') out.push(`<div class="banner grey">Can't reach Zolz right now. Showing the last saved data${app.state?.sync?.lastGood ? ` (${esc(lastUpdatedLabel(app.state.sync.lastGood, Date.now()).toLowerCase())})` : ''}.<button type="button" data-retry>Retry</button></div>`);
  const broken = app.state && app.mode !== 'demo' ? syncBroken(app.state.sync, Date.now()) : null;
  if (broken) out.push(`<div class="banner red" role="alert">Sync broken. ${esc(broken.text)}</div>`);
  if (app.mode === 'live' && app.state?.sync?.review && app.state.me === 'naim') out.push('<div class="banner grey">Calendar sync is waiting for your OK.<button type="button" data-open="settings">Review</button></div>');
  return out.join('');
}

function tabbar() {
  return TABS.map(([id, label, ic]) => `<button type="button" data-tab="${id}" ${app.tab === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></button>`).join('');
}

function render() {
  const view = document.getElementById('view');
  document.getElementById('tabbar').innerHTML = tabbar();
  if (app.mode === 'loggedout') {
    document.getElementById('banners').innerHTML = '';
    view.innerHTML = `<div class="soon"><h1 style="color:var(--text)">Zolz Dash</h1><p>You're logged out. Your session lasts 7 days.</p><button type="button" class="btn" data-login>Log in</button></div>`;
    view.querySelector('[data-login]').addEventListener('click', () => location.reload());
    return;
  }
  if (!app.state) {
    document.getElementById('banners').innerHTML = banners();
    view.innerHTML = `<div class="soon">${app.mode === 'loading' ? 'Loading…' : "Can't reach Zolz and nothing is saved on this phone yet."}</div>`;
    wireCommon();
    return;
  }
  app.model = buildModel(app.state, Date.now());
  document.getElementById('banners').innerHTML = banners();
  const lastUpdated = `<div class="updated">${esc(app.mode === 'demo' ? 'Demo data' : lastUpdatedLabel(app.state.sync?.lastGood, Date.now()))}</div>`;
  let html = '';
  if (app.tab === 'dashboard') html = renderDashboard(app);
  else if (app.tab === 'calendar') html = renderCalendar(app);
  else {
    const type = { todo: 'tasks', reminders: 'reminders', notes: 'notes' }[app.tab];
    if (!(type in app.lists)) app.loadList(type);
    html = app.tab === 'todo' ? renderTodo(app) : app.tab === 'reminders' ? renderReminders(app) : renderNotes(app);
  }
  view.innerHTML = html + lastUpdated;
  if (app.tab === 'dashboard') wireDashboard(view, app);
  if (app.tab === 'calendar') wireCalendar(view, app);
  if (['todo', 'reminders', 'notes'].includes(app.tab)) wireLists(view, app, app.tab);
  wireCommon();
  tickClocks();
}

function wireCommon() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { location.hash = b.dataset.tab; });
  document.querySelectorAll('[data-open=settings]').forEach((b) => b.onclick = () => openSettings(app));
  document.querySelectorAll('[data-open=trips]').forEach((b) => b.onclick = () => openTrips(app));
  document.querySelectorAll('[data-retry]').forEach((b) => b.onclick = () => app.refresh());
}

function route() {
  const h = location.hash.replace('#', '');
  app.tab = TABS.some(([id]) => id === h) ? h : 'dashboard';
  window.scrollTo(0, 0);
  render();
}

window.addEventListener('hashchange', route);
startTheme();
route();
app.refresh();
setInterval(() => tickClocks(), 1000);
setInterval(() => { if (app.tab === 'dashboard' && !document.getElementById('sheet-root').innerHTML) render(); }, 30_000);
setInterval(() => { if (!document.hidden) app.refresh(); }, 120_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) app.refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
export { app, toast };
