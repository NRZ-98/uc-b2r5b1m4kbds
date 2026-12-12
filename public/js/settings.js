// Settings: Appearance (Auto, Light, Dark), clocks, sleep and wake times, time zone override,
// shift keywords, phone alerts, location for daylight, and calendar sync status.
import { esc, seg, wireSegs, openSheet, closeSheet, toast, switchEl } from './ui.js';
import { getChoice, setChoice, coords, askLocation, forgetLocation } from './theme.js';
import { clockStyle } from './dashboard.js';
import { pushState, enablePush, pushSupport } from './push.js';
import { lastUpdatedLabel, syncBroken } from '../lib/freshness.js';
import { CITIES } from '../lib/cities.js';
import { fmtTime } from '../lib/time.js';

let editing = null;

export async function openSettings(app) {
  const m = app.model;
  editing ||= m.me;
  const p = m.people[editing];
  const s = p.settings;
  const zones = [...new Map(CITIES.map((c) => [c.tz, c])).values()];
  const pState = await pushState().catch(() => 'unsupported');
  const broken = syncBroken(m.sync, Date.now());
  const review = m.sync.review;
  const html = `
    <div class="caps">Appearance</div>
    <div class="card" style="padding:8px">${seg('appearance', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], getChoice())}</div>
    <p class="footnote" style="margin:6px 16px 0">Auto: light from sunrise to sunset where this phone is${coords() ? ' (using this phone\'s location)' : ' (using the city for this phone\'s time zone)'}. Saved on this phone.</p>
    <div class="card" style="margin-top:10px"><div class="row"><span class="grow">Use location for sunrise</span>${switchEl('location', !!coords(), 'Use location for sunrise')}</div></div>

    <div class="caps">Clocks</div>
    <div class="card" style="padding:8px">${seg('clocks', [['analogue', 'Analogue'], ['digital', 'Digital'], ['both', 'Both']], clockStyle())}</div>

    <div class="caps">Sleep and wake</div>
    <div class="card" style="padding:8px">${seg('editing', [['naim', 'Naim'], ['annaliese', 'Annaliese']], editing)}</div>
    <div class="card" style="margin-top:10px">
      <div class="field"><label for="s-bed">Bedtime</label><input id="s-bed" type="time" name="bedtime" value="${esc(s.bedtime)}"></div>
      <div class="field"><label for="s-wake">${s.mode === 'shifts' ? 'Wake on shift days' : 'Wake (weekdays)'}</label><input id="s-wake" type="time" name="wake" value="${esc(s.wake)}"></div>
      <div class="field"><label for="s-wk">${s.mode === 'shifts' ? 'Wake on days off' : 'Wake (weekend)'}</label><input id="s-wk" type="time" name="weekendWake" value="${esc(s.weekendWake)}"></div>
      ${s.mode === 'shifts' ? `<div class="field"><label for="s-kw">Shift words</label><input id="s-kw" type="text" name="shiftKeywords" value="${esc((s.shiftKeywords || []).join(', '))}"></div>` : `<div class="field"><label for="s-kw">Work words</label><input id="s-kw" type="text" name="workKeywords" value="${esc((s.workKeywords || []).join(', '))}"></div>`}
      <div class="field"><label for="s-tz">Time zone</label><select id="s-tz" name="tzOverride"><option value="">Automatic (from travel)</option>${zones.map((c) => `<option value="${esc(c.tz)}" ${s.tzOverride === c.tz ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    </div>
    <p class="footnote" style="margin:6px 16px 0">${s.mode === 'shifts' ? 'Awake 1 hour before a shift starts; after a night shift, asleep until 6 hours after it ends.' : 'At work Mon to Fri 09:00 to 18:00 London time, plus events with these words.'} The Alarm stopped Shortcut marks someone awake straight away.${p.awakeAt ? ` Last alarm: ${esc(fmtTime(new Date(p.awakeAt), p.place.tz))}.` : ''}</p>
    <button type="button" class="btn secondary" data-savesleep>Save sleep and wake</button>

    <div class="caps">Phone alerts</div>
    <div class="card"><div class="row"><span class="grow">Alerts on this iPhone<div class="meta">${pState === 'on' ? 'On' : pState === 'denied' ? 'Not allowed in iPhone Settings' : pState === 'unsupported' ? esc(pushSupport().why || 'Not available here') : 'Off'}</div></span>
      ${pState === 'off' ? '<button type="button" class="link" data-push>Allow notifications</button>' : ''}</div></div>
    <p class="footnote" style="margin:6px 16px 0">"Leave in 15 min" and "sync broken" alerts. Held while you are asleep and delivered when you wake.</p>

    <div class="caps">Calendar sync</div>
    <div class="card">
      <div class="row"><span class="grow">Status</span><span class="meta" style="${broken ? 'color:var(--red)' : ''}">${broken ? esc(broken.text) : esc(lastUpdatedLabel(m.sync.lastGood, Date.now()))}</span></div>
      <div class="row"><span class="grow">Apple Calendar</span><span class="meta">${m.setup.apple ? `${m.setup.apple.naim ? 'Naim connected' : 'Naim not connected'} · ${m.setup.apple.annaliese ? 'Annaliese connected' : 'Annaliese not connected'}` : '—'}</span></div>
      <div class="row"><span class="grow">Notion</span><span class="meta">${m.setup.notion ? 'Connected' : 'Not connected'}</span></div>
    </div>
    ${review ? `<div class="caps">${review.blocked ? 'Stopped: many deletions' : 'Dry run: waiting for your OK'}</div>
      <div class="card">${(review.ops || []).slice(0, 30).map((o) => `<div class="row"><span class="grow"><div class="title">${esc(o.action)}: ${esc(o.title)}</div><div class="meta">${o.when ? esc(new Date(o.when).toLocaleString('en-GB')) : ''}${o.reason ? ` · ${esc(o.reason)}` : ''}</div></span></div>`).join('') || '<div class="row grey">Nothing would change.</div>'}</div>
      ${m.me === 'naim' ? `<button type="button" class="btn" data-approve>${review.blocked ? 'Allow these deletions once' : 'Looks right: start syncing'}</button>` : '<p class="footnote" style="margin:6px 16px">Naim approves this.</p>'}` : ''}
    <p class="footnote" style="margin:20px 16px">Zolz Dash v1 · No tracking · Your calendars stay private (iCloud CalDAV, never public links).</p>`;
  const sheet = openSheet({ title: 'Settings', left: 'Done', html, onClose: () => { editing = null; } });
  wireSegs(sheet, async (name, v) => {
    if (name === 'appearance') { setChoice(v); }
    if (name === 'clocks') { localStorage.setItem('zolz.clocks', v); app.render(); }
    if (name === 'editing') { editing = v; openSettings(app); }
  });
  sheet.querySelector('[data-switch=location]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (b.getAttribute('aria-checked') === 'true') { forgetLocation(); b.setAttribute('aria-checked', 'false'); }
    else { const ok = await askLocation(); b.setAttribute('aria-checked', String(ok)); if (!ok) toast('Location not allowed: using your time zone city.'); }
  });
  sheet.querySelector('[data-savesleep]').addEventListener('click', async () => {
    const v = (n) => sheet.querySelector(`[name=${n}]`)?.value;
    const changes = { bedtime: v('bedtime'), wake: v('wake'), weekendWake: v('weekendWake'), tzOverride: v('tzOverride') || null };
    const kw = sheet.querySelector('[name=shiftKeywords],[name=workKeywords]');
    if (kw) changes[kw.name] = kw.value.split(',').map((x) => x.trim()).filter(Boolean);
    const r = await app.saveSettings(editing, changes);
    toast(r.ok ? 'Saved' : r.error);
  });
  sheet.querySelector('[data-push]')?.addEventListener('click', async () => {
    try { await enablePush(); toast('Alerts are on for this iPhone'); openSettings(app); } catch (e) { toast(e.message, 4000); }
  });
  sheet.querySelector('[data-approve]')?.addEventListener('click', async () => {
    const r = await app.approveSync();
    if (r.ok) { toast('Approved. The next run (within 5 minutes) syncs for real.'); closeSheet(); } else toast(r.error);
  });
}
