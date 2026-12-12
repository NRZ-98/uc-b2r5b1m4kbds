#!/usr/bin/env node
// Makes the random tokens and the push key on YOUR computer and stores them straight into
// Cloudflare as secrets (for both the Pages project and the cron Worker). Nothing goes into the
// repo, chat or Notion. The two "Alarm stopped" tokens and the Reminders bridge token are shown
// once, here only, so you can paste them into the Shortcuts on each iPhone.
//   node scripts/make-secrets.mjs
import { webcrypto as crypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const token = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'); // 32 random bytes
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vapid = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));

const secrets = {
  AWAKE_TOKEN_NAIM: token(),
  AWAKE_TOKEN_ANNALIESE: token(),
  SYNC_TOKEN_NAIM: token(),
  FEED_TOKEN: token(),
  VAPID_PRIVATE_KEY: vapid,
};
const forWorker = ['VAPID_PRIVATE_KEY'];

function put(name, value, args) {
  const r = spawnSync('npx', ['wrangler', ...args, 'secret', 'put', name, ...(args[0] === 'pages' ? ['--project-name', 'zolz-dash'] : ['--config', 'worker/wrangler.toml'])], { input: value, stdio: ['pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) { console.error(`Could not store ${name}. Are you logged in (npx wrangler login)?`); process.exit(1); }
}
for (const [name, value] of Object.entries(secrets)) {
  put(name, value, ['pages']);
  if (forWorker.includes(name)) put(name, value, []);
}
console.log('\nStored in Cloudflare. For the Shortcuts (type them into the Shortcut on the phone, never into chat):');
console.log(`  Naim, Alarm stopped:       ${secrets.AWAKE_TOKEN_NAIM}`);
console.log(`  Annaliese, Alarm stopped:  ${secrets.AWAKE_TOKEN_ANNALIESE}`);
console.log(`  Naim, Zolz Sync (Reminders): ${secrets.SYNC_TOKEN_NAIM}`);
console.log(`  Backup feed address: <your Zolz address>/feed/${secrets.FEED_TOKEN}`);
console.log('\nClear this terminal afterwards (Cmd+K on a Mac).');
