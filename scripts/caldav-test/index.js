// Step 0 of the build plan: a private CalDAV test, run locally in the Workers runtime (wrangler dev).
// Checks that iCloud's per-account server redirect works from the Workers runtime, lists your
// calendars, and measures how long a change made on your iPhone takes to show up.
// Open http://localhost:8787 after `npm run caldav-test`. Nothing secret is ever shown.
import { discover, listCalendars, fetchObjects } from '../../server/caldav.js';
import { eventsFromICS } from '../../public/lib/ical.js';

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zolz CalDAV test</title>
<style>body{font:16px -apple-system,system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px}pre{background:#f2f2f7;padding:12px;border-radius:10px;white-space:pre-wrap}button{font:inherit;padding:10px 14px;border-radius:10px;border:0;background:#007AFF;color:#fff}</style>
<h1>Zolz private CalDAV test</h1>
<p>1. Press <b>Run test</b>. 2. Then add an event in Apple Calendar on your iPhone, and press <b>I just added an event</b>. This page checks every 20 seconds and shows how long it took.</p>
<p><button id="run">Run test</button> <button id="mark">I just added an event</button></p>
<pre id="out">Not run yet.</pre>
<script>
const out = document.getElementById('out');
let base = null, mark = null, timer = null;
async function check() { const r = await fetch('/check'); return r.json(); }
document.getElementById('run').onclick = async () => { out.textContent = 'Running…'; const r = await fetch('/run'); const j = await r.json(); base = j.ctags; out.textContent = JSON.stringify(j.report, null, 2); };
document.getElementById('mark').onclick = () => {
  if (!base) { out.textContent += '\\nRun the test first.'; return; }
  mark = Date.now(); out.textContent += '\\nWaiting for the change to show up…';
  clearInterval(timer);
  timer = setInterval(async () => {
    const j = await check();
    const changed = Object.keys(j.ctags).filter((k) => j.ctags[k] !== base[k]);
    if (changed.length) { clearInterval(timer); out.textContent += '\\nChange seen after ' + Math.round((Date.now() - mark) / 1000) + ' seconds (calendar: ' + changed.join(', ') + '). Write this number in the hub Log.'; }
    else out.textContent += '.';
  }, 20000);
};
</script>`;

let account = null;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (!env.ICLOUD_ID_NAIM || !env.ICLOUD_APP_PASSWORD_NAIM) {
      return Response.json({ report: { ok: false, problem: 'Add ICLOUD_ID_NAIM and ICLOUD_APP_PASSWORD_NAIM to scripts/caldav-test/.dev.vars (see docs/SETUP.md). They stay on this computer.' }, ctags: {} });
    }
    const report = { ok: false, steps: [] };
    const step = (name, ms, extra = {}) => report.steps.push({ step: name, ms, ...extra });
    try {
      if (url.pathname === '/run' || !account) {
        const t0 = Date.now();
        account = await discover(env, 'naim');
        step('Discover account (follows the per-account redirect)', Date.now() - t0, {
          redirected: !!account.homeUrl && !/^https:\/\/caldav\.icloud\.com\//.test(account.homeUrl),
          server: account.homeUrl ? new URL(account.homeUrl).host.replace(/^p\d+-/, 'pNN-') : null,
        });
      }
      const t1 = Date.now();
      const cals = await listCalendars(env, 'naim', account);
      step('List calendars', Date.now() - t1, { calendars: cals.map((c) => c.displayName) });
      const ctags = Object.fromEntries(cals.map((c) => [c.displayName, c.ctag]));
      if (url.pathname === '/check') return Response.json({ ctags });
      const start = new Date(), end = new Date(Date.now() + 30 * 86_400_000);
      let total = 0;
      const t2 = Date.now();
      for (const c of cals) {
        const objs = await fetchObjects(env, 'naim', c, start, end);
        const t3 = performance.now();
        const evs = objs.flatMap((o) => (o.data ? eventsFromICS(o.data, start, end, { cal: 'naim' }) : []));
        step(`Read "${c.displayName}" (next 30 days)`, null, { events: evs.length, parseMs: Math.round(performance.now() - t3) });
        total += evs.length;
      }
      step('Read all calendars', Date.now() - t2, { events: total });
      report.ok = true;
      report.result = 'The iCloud redirect works from the Workers runtime. Now measure the delay with the second button.';
      return Response.json({ report, ctags });
    } catch (e) {
      report.problem = e.auth ? 'Apple rejected the Apple ID or app-specific password.' : `Failed: ${e.message}`;
      return Response.json({ report, ctags: {} });
    }
  },
};
