#!/usr/bin/env node
// Creates the five Zolz databases in Notion (Plans, Tasks, Reminders, Notes, Trips) under a page
// you choose, then prints the NOTION_DB_IDS value to store as a Cloudflare secret.
// Run on your own computer:  node scripts/notion-setup.mjs <parent page link or id>
// It asks for the integration token without showing it. The token is not saved anywhere.
import { Client } from '@notionhq/client';
import { SCHEMAS } from '../server/notion.js';

function askHidden(q) {
  return new Promise((resolve) => {
    process.stdout.write(q);
    const stdin = process.stdin;
    let v = '';
    stdin.setRawMode?.(true); stdin.resume(); stdin.setEncoding('utf8');
    const on = (c) => {
      if (c === '\r' || c === '\n' || c === '\u0004') { stdin.setRawMode?.(false); stdin.pause(); stdin.off('data', on); process.stdout.write('\n'); resolve(v.trim()); }
      else if (c === '\u0003') process.exit(1);
      else if (c === '\u007f') v = v.slice(0, -1);
      else v += c;
    };
    stdin.on('data', on);
  });
}

const arg = process.argv[2] || '';
const m = /([0-9a-f]{32})/i.exec(arg.replace(/-/g, ''));
if (!m) { console.error('Usage: node scripts/notion-setup.mjs <parent page link or id>\nShare that page with your Notion integration first.'); process.exit(2); }
const parent = m[1];
const token = process.env.NOTION_TOKEN || (await askHidden('Notion integration token (hidden): '));
const notion = new Client({ auth: token });
const ids = {};
for (const [key, s] of Object.entries(SCHEMAS)) {
  const db = await notion.databases.create({
    parent: { type: 'page_id', page_id: parent },
    title: [{ type: 'text', text: { content: s.title } }],
    initial_data_source: { properties: s.properties },
  });
  ids[key] = db.data_sources?.[0]?.id || db.id;
  console.log(`Created ${s.title}`);
}
const value = JSON.stringify(ids);
console.log('\nNOTION_DB_IDS (not secret, but store it with the other settings):\n' + value);
console.log('\nStore it (paste the value when asked):');
console.log('  npx wrangler pages secret put NOTION_DB_IDS --project-name zolz-dash');
console.log('  npx wrangler secret put NOTION_DB_IDS --config worker/wrangler.toml');
