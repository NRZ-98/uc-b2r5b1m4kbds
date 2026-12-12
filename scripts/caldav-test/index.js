// Step 0 of the build plan: a private CalDAV test, run locally in the Workers runtime (wrangler dev).
// Checks that iCloud's per-account server redirect works from the Workers runtime, lists your
// calendars, and measures how long a change made on your iPhone takes to show up.
//
// Open http://localhost:8787 after `npm run caldav-test`. You can type your Apple ID and the "Zolz"
// app-specific password into the page: they are kept only in this running test's memory (never
// written to disk, never logged, never shown again) and are gone when the test stops.
// Alternatively put them in scripts/caldav-test/.dev.vars (git-ignored).
// /result gives a summary with no secrets and no calendar names, safe to share.
import { discover, listCalendars, fetchObjects } from '../../server/caldav.js';
import { eventsFromICS } from '../../public/lib/ical.js';

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Zolz private calendar test</title>
<style>body{font:17px -apple-system,system-ui,sans-serif;max-width:620px;margin:24px auto;padding:0 16px;background:#F2F2F7;color:#000}
.card{background:#fff;border-radius:12px;padding:16px;margin:14px 0}label{display:block;font-size:15px;color:#555;margin:10px 0 4px}
input{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #C6C6C8;border-radius:10px}
button{font:inherit;font-weight:600;padding:11px 16px;border-radius:10px;border:0;background:#007AFF;color:#fff;margin:10px 8px 0 0}
button:disabled{opacity:.5}pre{white-space:pre-wrap;font:14px ui-monospace,Menlo,monospace}.ok{color:#1E7B34}.bad{color:#C1271D}.small{font-size:14px;color:#666}</style>
<h1>Zolz private calendar test</h1>
<div class="card" id="creds-card"><b>1. Your Apple details</b>
<p class="small">Typed here, they stay only in this test on your Mac, in memory. Nothing is saved, logged or sent anywhere except to Apple. Closing the test forgets them.</p>
<form id="creds" autocomplete="off"><label for="id">Apple ID (email)</label><input id="id" name="id" type="email" autocomplete="off" required>
<label for="pw">App-specific password "Zolz"</label><input id="pw" name="pw" type="password" autocomplete="off" required placeholder="xxxx-xxxx-xxxx-xxxx">
<button type="submit">Save for this test</button></form><p id="credsmsg" class="small"></p></div>
<div class="card"><b>2. Run the test</b><br><button id="run">Run test</button><pre id="out">Not run yet.</pre></div>
<div class="card"><b>3. Measure the delay</b><p class="small">After the test passes: add any event in Apple Calendar on your iPhone, then press this button straight away. This page checks every 20 seconds.</p>
<button id="mark">I just added an event</button><pre id="delay"></pre></div>
<script>
const $ = (id) => document.getElementById(id);
async function refreshCreds(){ const j = await (await fetch('/status')).json(); if (j.haveCreds) { $('credsmsg').textContent = 'Saved for this test. You can run it now.'; $('pw').value=''; } }
refreshCreds();
$('creds').onsubmit = async (e) => { e.preventDefault(); const r = await fetch('/creds', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ id: $('id').value.trim(), pw: $('pw').value.trim() }) }); $('pw').value=''; $('credsmsg').textContent = r.ok ? 'Saved for this test. You can run it now.' : 'Please fill in both boxes.'; };
$('run').onclick = async () => { $('out').textContent = 'Running…'; const j = await (await fetch('/run')).json(); $('out').innerHTML = (j.report.ok ? '<span class="ok">PASSED</span>\\n' : '<span class="bad">NOT PASSED</span>\\n') + JSON.stringify(j.report, null, 2).replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c])); };
let timer = null;
$('mark').onclick = async () => {
  const r = await (await fetch('/mark', { method: 'POST' })).json();
  if (!r.ok) { $('delay').textContent = r.problem; return; }
  $('delay').textContent = 'Waiting for the change to show up';
  clearInterval(timer);
  timer = setInterval(async () => { const j = await (await fetch('/check')).json(); if (j.delaySeconds != null) { clearInterval(timer); $('delay').innerHTML = '<span class="ok">Change seen after ' + j.delaySeconds + ' seconds.</span> You can close this page.'; } else $('delay').textContent += '.'; }, 20000);
};
</script>`;

// Kept only in memory while the test runs.
let memCreds = null;
let account = null;
let baseline = null; // { at, ctags }
const summary = { passed: null, redirectWorks: null, server: null, calendars: null, events30d: null, timingsMs: {}, problem: null, delaySeconds: null, delayCalendarChanged: null, measuredAt: null };

function envWith(env) {
  if (memCreds) return { ...env, ICLOUD_ID_NAIM: memCreds.id, ICLOUD_APP_PASSWORD_NAIM: memCreds.pw };
  return env;
}
const haveCreds = (env) => !!(env.ICLOUD_ID_NAIM && env.ICLOUD_APP_PASSWORD_NAIM);
const isLocal = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

async function ctags(env) {
  if (!account) account = await discover(env, 'naim');
  const cals = await listCalendars(env, 'naim', account);
  return { cals, map: Object.fromEntries(cals.map((c) => [c.url, c.ctag])) };
}

export default {
  async fetch(request, rawEnv) {
    const url = new URL(request.url);
    if (!isLocal(url)) return new Response('Local use only', { status: 403 });
    const env = envWith(rawEnv);
    const json = (d, s = 200) => Response.json(d, { status: s, headers: { 'cache-control': 'no-store' } });
    if (url.pathname === '/') return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    if (url.pathname === '/status') return json({ haveCreds: haveCreds(env) });
    if (url.pathname === '/result') return json(summary);
    if (url.pathname === '/creds' && request.method === 'POST') {
      // Same-origin only, so no other web page can post here.
      const origin = request.headers.get('origin');
      if (origin && !isLocal(new URL(origin))) return json({ ok: false }, 403);
      let b = null;
      try { b = await request.json(); } catch { b = null; }
      if (!b || typeof b.id !== 'string' || typeof b.pw !== 'string' || !b.id.includes('@') || b.pw.length < 8) return json({ ok: false }, 400);
      memCreds = { id: b.id, pw: b.pw };
      account = null;
      return json({ ok: true });
    }
    if (!haveCreds(env)) return json({ report: { ok: false, problem: 'Enter your Apple ID and the Zolz app-specific password in step 1 first.' } });

    try {
      if (url.pathname === '/run') {
        const report = { ok: false, steps: [] };
        account = null;
        const t0 = Date.now();
        account = await discover(env, 'naim');
        const redirected = !!account.homeUrl && !/^https:\/\/caldav\.icloud\.com\//.test(account.homeUrl);
        report.steps.push({ step: 'Find your calendar server (follows Apple\'s per-account redirect)', ms: Date.now() - t0, redirected });
        const t1 = Date.now();
        const { cals } = await ctags(env);
        report.steps.push({ step: 'List calendars', ms: Date.now() - t1, calendars: cals.map((c) => c.displayName) });
        const start = new Date(), end = new Date(Date.now() + 30 * 86_400_000);
        let total = 0, parseMs = 0;
        const t2 = Date.now();
        for (const c of cals) {
          const objs = await fetchObjects(env, 'naim', c, start, end);
          const t3 = performance.now();
          total += objs.flatMap((o) => (o.data ? eventsFromICS(o.data, start, end, { cal: 'naim' }) : [])).length;
          parseMs += performance.now() - t3;
        }
        report.steps.push({ step: 'Read events for the next 30 days', ms: Date.now() - t2, events: total });
        report.ok = cals.length > 0;
        report.result = report.ok ? 'Passed: Apple Calendar works from the Cloudflare Workers runtime. Now do step 3.' : 'Connected, but no calendars were found.';
        Object.assign(summary, {
          passed: report.ok, redirectWorks: true, problem: null,
          server: account.homeUrl ? new URL(account.homeUrl).host.replace(/^p\d+-/, 'pNN-') : null,
          calendars: cals.length, events30d: total,
          timingsMs: { discover: report.steps[0].ms, listCalendars: report.steps[1].ms, readEvents: report.steps[2].ms, parseEvents: Math.round(parseMs) },
        });
        return json({ report });
      }
      if (url.pathname === '/mark' && request.method === 'POST') {
        if (!summary.passed) return json({ ok: false, problem: 'Run the test first (step 2).' });
        baseline = { at: Date.now(), ctags: (await ctags(env)).map };
        summary.delaySeconds = null;
        return json({ ok: true });
      }
      if (url.pathname === '/check') {
        if (!baseline) return json({ delaySeconds: null });
        if (summary.delaySeconds != null) return json({ delaySeconds: summary.delaySeconds });
        const { map } = await ctags(env);
        if (Object.keys(map).some((k) => map[k] !== baseline.ctags[k])) {
          summary.delaySeconds = Math.round((Date.now() - baseline.at) / 1000);
          summary.measuredAt = new Date().toISOString();
        }
        return json({ delaySeconds: summary.delaySeconds, waitingSeconds: Math.round((Date.now() - baseline.at) / 1000) });
      }
    } catch (e) {
      summary.passed = false;
      summary.problem = e.auth ? 'Apple rejected the Apple ID or app-specific password.' : `Failed: ${e.message}`;
      if (e.auth) { memCreds = null; account = null; }
      return json({ report: { ok: false, problem: summary.problem } });
    }
    return new Response('Not found', { status: 404 });
  },
};
