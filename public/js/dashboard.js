// Dashboard: clocks, status, Next time together, trip countdowns, best time to call,
// Now and Next, and the joint timeline. Widgets look like iOS widgets.
import { esc, icon } from './ui.js';
import { analogue } from './clock.js';
import { statusAt, STATUS_TEXT } from '../lib/status.js';
import { nextTogether, ownersOf, isTravel } from '../lib/travel.js';
import { findCallSlots } from '../lib/callslots.js';
import { leaveAt } from '../lib/alerts.js';
import { tripCountdowns } from '../lib/trips.js';
import { fmtTime, fmtDay, dayKey, zoneGapHours, fmtDuration, HOUR, MIN, DAY, daysBetweenKeys, fmtDayKey } from '../lib/time.js';
import { getChoice, locationAsked, askLocation } from './theme.js';

export const clockStyle = () => localStorage.getItem('zolz.clocks') || 'both';

function relDay(t, tz, now) {
  const d = daysBetweenKeys(dayKey(new Date(now), tz), dayKey(new Date(t), tz));
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  return fmtDay(new Date(t), tz);
}

function clockCol(p, m) {
  const st = statusAt(p.intervals, m.now);
  const tz = p.place.tz;
  const style = clockStyle();
  const until = st.until ? ` until ${fmtTime(new Date(st.until), tz)}` : '';
  const myKey = dayKey(new Date(m.now), m.people[m.me].place.tz), theirKey = dayKey(new Date(m.now), tz);
  const dayNote = p.id === m.me ? '' : theirKey > myKey ? ' · tomorrow' : theirKey < myKey ? ' · yesterday' : '';
  return `<div class="clock-col">
    <div class="who"><span class="dot ${p.id}"></span>${esc(p.name)}</div>
    ${style !== 'digital' ? analogue(tz) : ''}
    ${style !== 'analogue' ? `<div class="digital" data-digital="${esc(tz)}">${fmtTime(new Date(m.now), tz)}</div>` : ''}
    <div class="place">${esc(p.place.city)}${dayNote}</div>
    <span class="pill ${st.kind}">${STATUS_TEXT[st.kind]}<span style="font-weight:400">${esc(until)}</span></span>
  </div>`;
}

function togetherWidget(m) {
  const me = m.people[m.me], them = m.people[m.them];
  const r = nextTogether(me.timeline, them.timeline, new Date(m.now), me.place.tz);
  if (!r) return `<div class="widget"><h2>Next time together</h2><div class="grey">No trip in the calendar yet.</div><div class="footnote" style="margin-top:6px">Add a travel event, like "Flight to Brisbane".</div></div>`;
  if (r.together) {
    return `<div class="widget"><h2>Together</h2><div class="big" style="font-size:34px">Now</div><div class="grey" style="margin-top:6px">In ${esc(r.city)}${r.until ? ` until ${esc(fmtDay(r.until, me.place.tz))}` : ''}</div></div>`;
  }
  const label = r.days === 0 ? 'Today' : r.days === 1 ? '1 day' : `${r.days} days`;
  return `<div class="widget"><h2>Next time together</h2><div class="big">${r.days <= 1 ? esc(label) : `${r.days}<small>days</small>`}</div><div class="grey" style="margin-top:6px">${esc(r.city)} · ${esc(fmtDay(r.at, me.place.tz))}</div></div>`;
}

function tripsWidget(m) {
  const list = tripCountdowns(m.trips, new Date(m.now), m.people[m.me].place.tz).slice(0, 2);
  const pending = m.trips.filter((t) => !t.confirmed && t.start && Date.parse(t.end || t.start) >= m.now).length;
  const rows = list.map((t) => `<div style="margin-bottom:8px"><div class="big" style="font-size:30px">${t.now ? 'Now' : `${t.days}<small>${t.days === 1 ? 'day' : 'days'}</small>`}</div><div class="grey small">${esc(t.name)}</div></div>`).join('');
  return `<button type="button" class="widget" data-open="trips" style="text-align:left;display:block;width:100%">
    <h2>${icon('plane', 'style="width:16px;height:16px"')}Trips</h2>
    ${rows || '<div class="grey">No confirmed trip</div>'}
    ${pending ? `<div class="footnote">${pending} waiting for Confirm</div>` : ''}
  </button>`;
}

function callWidget(m) {
  const me = m.people[m.me], them = m.people[m.them];
  const slots = findCallSlots(me.intervals, them.intervals, m.now, { count: 3 });
  if (!slots.length) return `<div class="widget"><h2>${icon('phone', 'style="width:16px;height:16px"')}Best time to call</h2><div class="grey">No shared free time in the next few days.</div></div>`;
  const line = (p, s) => `${esc(p.name)}: ${esc(relDay(s.start, p.place.tz, m.now))} ${fmtTime(new Date(s.start), p.place.tz)}–${s.open ? 'later' : fmtTime(new Date(s.end), p.place.tz)}`;
  const items = slots.map((s, i) => {
    const isNow = s.start <= m.now + MIN;
    const tz = me.place.tz;
    const main = isNow ? `Now · until ${s.open ? 'later' : fmtTime(new Date(s.end), tz)}` : `${relDay(s.start, tz, m.now)} ${fmtTime(new Date(s.start), tz)}–${s.open ? 'later' : fmtTime(new Date(s.end), tz)}`;
    return `<button type="button" class="slot" data-slot="${i}" aria-expanded="false"><div class="t">${esc(main)}</div>
      <div class="grey small">${esc(fmtDuration(s.end - Math.max(s.start, m.now)))} free${isNow ? '' : ''} · tap for both times</div>
      <div class="both" hidden>${line(me, s)}<br>${line(them, s)}</div></button>`;
  }).join('');
  return `<div class="widget"><h2>${icon('phone', 'style="width:16px;height:16px"')}Best time to call</h2>${items}</div>`;
}

function nowNext(p, m) {
  const mine = m.events.filter((e) => !e.allDay && ownersOf(e).includes(p.id));
  const cur = mine.find((e) => Date.parse(e.start) <= m.now && m.now < Date.parse(e.end));
  const next = mine.filter((e) => Date.parse(e.start) > m.now && Date.parse(e.start) < m.now + 7 * DAY).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  const st = statusAt(p.intervals, m.now);
  const tz = p.place.tz;
  let nudge = '';
  if (next) {
    const la = leaveAt(next);
    if (la !== null) {
      const mins = Math.round((la - m.now) / MIN);
      if (mins <= 0 && m.now < Date.parse(next.start)) nudge = 'Leave now';
      else if (mins > 0 && mins <= 60) nudge = `Leave in ${mins} min`;
    }
  }
  return `<div>
    <div class="who" style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:15px"><span class="dot ${p.id}"></span>${esc(p.name)}</div>
    <div class="lab">Now</div><div class="val">${esc(cur ? cur.title : STATUS_TEXT[st.kind])}</div>
    <div class="lab">Next</div><div class="val">${next ? `${esc(fmtTime(new Date(next.start), tz))} ${esc(next.title)}` : '<span class="grey">Nothing planned</span>'}</div>
    ${next && daysBetweenKeys(dayKey(new Date(m.now), tz), dayKey(new Date(next.start), tz)) > 0 ? `<div class="footnote">${esc(relDay(next.start, tz, m.now))}</div>` : ''}
    ${nudge ? `<div class="nudge">${esc(nudge)}</div>` : ''}
  </div>`;
}

function timelineWidget(m) {
  const from = m.now - 2 * HOUR, to = m.now + 22 * HOUR, span = to - from;
  const pct = (t) => `${(((Math.min(Math.max(t, from), to) - from) / span) * 100).toFixed(2)}%`;
  const width = (s, e) => `${(((Math.min(e, to) - Math.max(s, from)) / span) * 100).toFixed(2)}%`;
  const seg = (s, e, cls, style = '', title = '') => (e > from && s < to ? `<div class="tl-seg ${cls}" style="left:${pct(s)};width:${width(s, e)};${style}" title="${esc(title)}"></div>` : '');
  const color = { naim: 'var(--naim)', annaliese: 'var(--annaliese)', joint: 'var(--joint)' };
  const lane = (id, name) => {
    const p = m.people[id];
    let html = '';
    if (p) {
      for (const iv of p.intervals) {
        if (iv.kind === 'sleep') html += seg(iv.start, iv.end, 'sleep', '', 'Asleep');
        else html += seg(iv.start, iv.end, '', `background:color-mix(in srgb, ${color[id]} 45%, transparent)`, iv.label);
      }
    }
    for (const e of m.events) {
      if (e.allDay || e.cal !== id) continue;
      const s = Date.parse(e.start), en = Date.parse(e.end);
      const travel = isTravel(e);
      html += seg(s, en, '', travel
        ? `background:repeating-linear-gradient(135deg, ${color[id]} 0 4px, color-mix(in srgb, ${color[id]} 35%, transparent) 4px 8px)`
        : `background:${color[id]}`, e.title);
    }
    return `<div class="tl-lane"><div style="display:flex;align-items:center;gap:6px"><span class="dot ${id}"></span>${esc(name)}</div><div class="tl-bar">${html}<div class="tl-now" style="left:${pct(m.now)}"></div></div></div>`;
  };
  const tz = m.people[m.me].place.tz;
  const ticks = [];
  for (let t = Math.ceil(from / (6 * HOUR)) * 6 * HOUR; t < to; t += HOUR) {
    const h = new Date(t);
    if (Number(fmtTime(h, tz).slice(0, 2)) % 6 === 0 && fmtTime(h, tz).endsWith(':00')) ticks.push(`<span style="left:${pct(t)}">${fmtTime(h, tz)}</span>`);
  }
  return `<div class="widget"><h2>Next 24 hours</h2>
    ${lane('naim', 'Naim')}${lane('annaliese', 'Annaliese')}${lane('joint', 'Joint')}
    <div class="tl-hours"><span></span><div class="ticks">${ticks.join('')}</div></div>
    <div class="legend"><span><i style="background:var(--sleep)"></i>Asleep</span><span><i style="background:color-mix(in srgb, var(--grey) 45%, transparent)"></i>Work or shift</span><span><i style="background:var(--grey)"></i>Plans</span><span><i style="background:repeating-linear-gradient(135deg,var(--grey) 0 3px,transparent 3px 6px)"></i>Travel</span></div>
    <div class="footnote" style="margin-top:4px">Times in your zone (${esc(m.people[m.me].place.city)})</div>
  </div>`;
}

export function renderDashboard(app) {
  const m = app.model;
  const me = m.people[m.me], them = m.people[m.them];
  const tz = me.place.tz;
  const gap = zoneGapHours(new Date(m.now), tz, them.place.tz);
  const gapText = gap === 0 ? 'Same time zone' : `${esc(them.name)} is ${Math.abs(gap)} h ${gap > 0 ? 'ahead' : 'behind'}`;
  const askLoc = !locationAsked() && getChoice() === 'auto' && 'geolocation' in navigator;
  return `
    <header class="nav"><div><h1>Today</h1><div class="sub">${esc(fmtDayKey(dayKey(new Date(m.now), tz)))}</div></div>
      <div class="nav-actions"><button type="button" class="icon-btn fill" data-open="settings" aria-label="Settings">${icon('gear')}</button></div></header>
    ${askLoc ? `<div class="widget" id="loc-ask"><div style="font-weight:600">Light and dark by your sunrise</div><div class="grey small" style="margin:4px 0 10px">Use this phone's location to switch at sunrise and sunset? It stays on this phone. Without it, your time zone's city is used.</div><div class="grid2"><button type="button" class="btn secondary" style="margin:0;height:40px" data-loc="no">Not now</button><button type="button" class="btn" style="margin:0;height:40px" data-loc="yes">Allow</button></div></div>` : ''}
    <section class="widget" aria-label="Clocks"><div class="grid2">${clockCol(me, m)}${clockCol(them, m)}</div><div class="gap-line">${gapText}</div></section>
    <div class="grid2">${togetherWidget(m)}${tripsWidget(m)}</div>
    ${callWidget(m)}
    <section class="widget" aria-label="Now and Next"><h2>Now and next</h2><div class="nn">${nowNext(me, m)}${nowNext(them, m)}</div></section>
    ${timelineWidget(m)}
  `;
}

export function wireDashboard(root, app) {
  root.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => {
    const d = b.querySelector('.both');
    d.hidden = !d.hidden;
    b.setAttribute('aria-expanded', String(!d.hidden));
  }));
  root.querySelectorAll('[data-loc]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.loc === 'yes') await askLocation(); else localStorage.setItem('zolz.locationAsked', '1');
    app.render();
  }));
}
