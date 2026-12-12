#!/usr/bin/env node
// Checks that an address demands login (Cloudflare Access) and shows no data.
// Use it on the live address AND on a preview address, for example:
//   node scripts/check-login.mjs https://zolz-dash.pages.dev
//   node scripts/check-login.mjs https://abc123.zolz-dash.pages.dev
const base = process.argv[2];
if (!base) { console.error('Usage: node scripts/check-login.mjs <address>'); process.exit(2); }
let failed = false;
for (const path of ['/', '/api/state', '/api/settings']) {
  const res = await fetch(new URL(path, base), { redirect: 'manual' });
  const loc = res.headers.get('location') || '';
  const toLogin = res.status >= 300 && res.status < 400 && /cloudflareaccess\.com/.test(loc);
  const refused = res.status === 401 || res.status === 403;
  const ok = toLogin || refused;
  if (!ok) failed = true;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${path} -> ${res.status}${toLogin ? ' (login page)' : ''}`);
}
console.log(failed ? '\nSomething answered without login. Do not share this address; check the Access application covers it.' : '\nGood: nothing is shown without logging in.');
process.exit(failed ? 1 : 0);
