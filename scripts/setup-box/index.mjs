#!/usr/bin/env node
// The private setup page. Runs only on your own Mac and stores the Zolz secrets in Cloudflare
// without them ever going into chat, code, git, Notion or the terminal.
//
//   node scripts/setup-box/index.mjs      then open http://localhost:8790
//
// You type each value into the page. It is piped straight into `wrangler ... secret put` (which
// reads it from stdin) and then forgotten. Nothing is written to disk or printed. The terminal
// only shows lines like "Saved: Apple (Naim)". Needs `npx wrangler login` first.
//
// Settings (not secret): ZOLZ_PROJECT (Pages project name, default zolz-dash), SETUP_BOX_DRY=1
// (test mode: nothing is sent to Cloudflare or Notion).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { webcrypto as crypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SCHEMAS } from '../../server/notion.js';

const PORT = Number(process.env.SETUP_BOX_PORT || 8790);
const PROJECT = process.env.ZOLZ_PROJECT || 'zolz-dash';
const DRY = process.env.SETUP_BOX_DRY === '1';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const saved = {}; // group -> ISO time. Never values.
export const dryLog = []; // test mode only: [name, where] pairs, no values

function putSecret(name, value, where) {
  if (DRY) { dryLog.push([name, where]); return Promise.resolve(true); }
  const args = where === 'pages'
    ? ['wrangler', 'pages', 'secret', 'put', name, '--project-name', PROJECT]
    : ['wrangler', 'secret', 'put', name, '--config', 'worker/wrangler.toml'];
  return new Promise((resolve) => {
    const p = spawn('npx', args, { cwd: ROOT, stdio: ['pipe', 'ignore', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', () => resolve(false));
    p.on('close', (code) => {
      if (code !== 0) console.error(`Could not store ${name} (${where}). ${err.split(value).join('[hidden]').split('\n').filter(Boolean).slice(-2).join(' ')}`);
      resolve(code === 0);
    });
    p.stdin.end(value);
  });
}

async function putAll(pairs) {
  for (const [name, value, where] of pairs) {
    for (const w of where === 'both' ? ['pages', 'worker'] : [where]) {
      if (!(await putSecret(name, value, w))) throw new Error(`Cloudflare did not accept ${name}. Is this Mac logged in to Cloudflare?`);
    }
  }
}

const token = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const email = (v) => { const e = String(v || '').trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('That does not look like an email.'); return e; };
const appleId = (v) => { const e = String(v || '').trim(); if (!e) throw new Error('Type the Apple ID.'); return e; };
const appPw = (v) => { const p = String(v || '').replace(/\s+/g, ''); if (!/^[a-z]{4}-?[a-z]{4}-?[a-z]{4}-?[a-z]{4}$/i.test(p)) throw new Error('App-specific passwords look like abcd-efgh-ijkl-mnop.'); return p; };

let notionIds = null;
async function notionSetup(tok, link) {
  const m = /([0-9a-f]{32})/i.exec(String(link || '').replace(/-/g, ''));
  if (!m) throw new Error('Paste the link to the "Zolz data" page.');
  if (!tok || tok.length < 20) throw new Error('Paste the Notion integration token.');
  if (DRY) return { plans: 'p', tasks: 't', reminders: 'r', notes: 'n', trips: 'x' };
  const { Client } = await import('@notionhq/client');
  const notion = new Client({ auth: tok });
  const ids = {};
  for (const [key, s] of Object.entries(SCHEMAS)) {
    const db = await notion.databases.create({
      parent: { type: 'page_id', page_id: m[1] },
      title: [{ type: 'text', text: { content: s.title } }],
      initial_data_source: { properties: s.properties },
    }).catch((e) => { throw new Error(e.code === 'object_not_found' || e.code === 'unauthorized' ? 'Notion says no: connect the Zolz integration to that page first (••• menu, Connections).' : 'Notion error: ' + (e.code || 'unknown')); });
    ids[key] = db.data_sources?.[0]?.id || db.id;
  }
  return ids;
}

export const GROUPS = {
  people: { label: 'Login emails', async run(b) {
    const n = email(b.naim), a = email(b.annaliese);
    if (n === a) throw new Error('The two emails must be different.');
    await putAll([['PERSON_EMAILS', JSON.stringify({ [n]: 'naim', [a]: 'annaliese' }), 'pages']]);
  } },
  appleNaim: { label: 'Apple (Naim)', async run(b) {
    await putAll([['ICLOUD_ID_NAIM', appleId(b.id), 'both'], ['ICLOUD_APP_PASSWORD_NAIM', appPw(b.pw), 'both']]);
  } },
  appleAnnaliese: { label: 'Apple (Annaliese)', async run(b) {
    await putAll([['ICLOUD_ID_ANNALIESE', appleId(b.id), 'both'], ['ICLOUD_APP_PASSWORD_ANNALIESE', appPw(b.pw), 'both']]);
  } },
  access: { label: 'Login lock (Access)', async run(b) {
    const aud = String(b.aud || '').trim(), team = String(b.team || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!/^[0-9a-f]{32,128}$/i.test(aud)) throw new Error('The Application Audience (AUD) tag is a long code of letters a-f and numbers.');
    if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(team)) throw new Error('The team domain ends in .cloudflareaccess.com');
    await putAll([['ACCESS_AUD', aud, 'pages'], ['ACCESS_TEAM_DOMAIN', team, 'pages']]);
  } },
  notion: { label: 'Notion', async run(b) {
    const tok = String(b.token || '').trim();
    if (!notionIds) notionIds = await notionSetup(tok, b.page);
    await putAll([['NOTION_TOKEN', tok, 'both'], ['NOTION_DB_IDS', JSON.stringify(notionIds), 'both']]);
  } },
  tokens: { label: 'App keys', async run() {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const t = { AWAKE_TOKEN_NAIM: token(), AWAKE_TOKEN_ANNALIESE: token(), SYNC_TOKEN_NAIM: token(), FEED_TOKEN: token() };
    await putAll([...Object.entries(t).map(([k, v]) => [k, v, 'pages']), ['VAPID_PRIVATE_KEY', JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)), 'both']]);
    return { show: { 'Naim, Alarm stopped': t.AWAKE_TOKEN_NAIM, 'Annaliese, Alarm stopped': t.AWAKE_TOKEN_ANNALIESE, 'Naim, Zolz Sync (Reminders)': t.SYNC_TOKEN_NAIM, 'Backup feed (add to the Zolz address)': '/feed/' + t.FEED_TOKEN } };
  } },
};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Zolz private setup</title><style>
:root{color-scheme:light dark;font-family:-apple-system,system-ui,sans-serif}body{max-width:560px;margin:24px auto;padding:0 16px;font-size:17px}
h1{font-size:26px}.c{border:1px solid #8884;border-radius:14px;padding:14px 16px;margin:14px 0}.c h2{font-size:19px;margin:0 0 6px}
label{display:block;margin:10px 0 4px;font-weight:600}input{width:100%;box-sizing:border-box;font-size:17px;padding:10px;border-radius:10px;border:1px solid #8886}
button{margin-top:12px;font-size:17px;padding:10px 18px;border-radius:10px;border:0;background:#34C759;color:#000;font-weight:600}
.s{margin-top:8px;font-weight:600}.ok{color:#1a8f3a}.bad{color:#d33}.hint{color:#888;font-size:15px}code{word-break:break-all}
</style></head><body><h1>Zolz private setup</h1>
<p class="hint">This page runs only on this Mac. What you type goes straight to Cloudflare as a hidden secret and is then forgotten. Fill in only the box Claude asks for.</p>
<div id="boxes"></div>
<script>
const BOXES=[
 ['people','Login emails','The two emails that may log in to Zolz.',[['naim','Naim\\'s email','email'],['annaliese','Annaliese\\'s email','email']]],
 ['appleNaim','Apple (Naim)','Your Apple ID and the "Zolz" app-specific password.',[['id','Apple ID','email'],['pw','Zolz app-specific password','password']]],
 ['access','Login lock','Copy these two from the Cloudflare page Claude points you to.',[['aud','Application Audience (AUD) tag','text'],['team','Team domain (ends in .cloudflareaccess.com)','text']]],
 ['notion','Notion','The Zolz integration token and the link to your "Zolz data" page.',[['token','Integration token','password'],['page','Link to the "Zolz data" page','url']]],
 ['tokens','App keys','Makes the private keys for phone alerts and Shortcuts. Press once.',[]],
 ['appleAnnaliese','Apple (Annaliese, later)','Annaliese types her own Apple ID and her own "Zolz" password.',[['id','Apple ID','email'],['pw','Zolz app-specific password','password']]],
];
const root=document.getElementById('boxes');
fetch('/status').then(r=>r.json()).then(st=>{for(const [g,t,h,fs] of BOXES){const c=document.createElement('form');c.className='c';c.id=g;
c.innerHTML='<h2></h2><div class="hint"></div>'+fs.map(([n,l,ty])=>'<label>'+l+'</label><input name="'+n+'" type="'+ty+'" autocomplete="off" autocapitalize="off" spellcheck="false" required>').join('')+'<button>'+(g==='tokens'?'Make keys':'Save')+'</button><div class="s"></div>';
c.querySelector('h2').textContent=t;c.querySelector('.hint').textContent=h;const s=c.querySelector('.s');if(st.saved[g]){s.textContent='Saved ✓';s.className='s ok'}
c.onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(c));s.textContent='Saving…';s.className='s';
const r=await fetch('/save/'+g,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json()).catch(()=>({error:'The setup page stopped. Tell Claude.'}));
c.reset();if(r.ok){s.textContent='Saved ✓ You can tell Claude "done".';s.className='s ok';if(r.show){const d=document.createElement('div');d.innerHTML='<p class="hint">Shown once, for the optional iPhone Shortcuts. Never paste these into chat.</p>';for(const[k,v]of Object.entries(r.show)){const p=document.createElement('p');p.innerHTML='<b></b><br><code></code>';p.querySelector('b').textContent=k;p.querySelector('code').textContent=v;d.appendChild(p)}s.after(d)}}else{s.textContent=r.error||'Something went wrong.';s.className='s bad'}};
root.appendChild(c)}});
</script></body></html>`;

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

export function handler(req, res) {
  const host = req.headers.host || '';
  if (!new RegExp(`^(localhost|127\\.0\\.0\\.1):${PORT}$`).test(host)) return send(res, 403, { error: 'local only' });
  const url = new URL(req.url, `http://${host}`);
  if (req.method === 'GET' && url.pathname === '/') return send(res, 200, PAGE, 'text/html; charset=utf-8');
  if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, { saved });
  const m = /^\/save\/(\w+)$/.exec(url.pathname);
  if (req.method !== 'POST' || !m || !GROUPS[m[1]]) return send(res, 404, { error: 'not found' });
  const origin = req.headers.origin || '';
  if (origin !== `http://${host}` || !(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 403, { error: 'local only' });
  let raw = '';
  req.on('data', (d) => { raw += d; if (raw.length > 20000) req.destroy(); });
  req.on('end', async () => {
    let b; try { b = JSON.parse(raw || '{}'); } catch { return send(res, 400, { error: 'bad request' }); }
    try {
      const out = (await GROUPS[m[1]].run(b)) || {};
      saved[m[1]] = new Date().toISOString();
      console.log(`Saved: ${GROUPS[m[1]].label}`);
      send(res, 200, { ok: true, ...out });
    } catch (e) {
      console.log(`Not saved: ${GROUPS[m[1]].label} (${e.message})`);
      send(res, 400, { error: e.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  http.createServer(handler).listen(PORT, '127.0.0.1', () => {
    console.log(`Zolz private setup page: http://localhost:${PORT}  (project ${PROJECT}${DRY ? ', TEST MODE' : ''})`);
    console.log('Values typed into the page are never shown here. Press Ctrl+C to stop.');
  });
}
