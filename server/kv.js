// KV helpers. The free plan allows 1,000 writes a day, so we only write when content changed.
export async function getJSON(kv, key, fallback = null) {
  const v = await kv.get(key, 'json');
  return v === null || v === undefined ? fallback : v;
}

async function sha(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Write only if the JSON differs from what is stored. Returns true when it wrote. */
export async function putIfChanged(kv, key, value) {
  const json = JSON.stringify(value);
  const old = await kv.get(key);
  if (old !== null && (old === json || (await sha(old)) === (await sha(json)))) return false;
  await kv.put(key, json);
  return true;
}

export async function putJSON(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
}

export const K = {
  cal: (c) => `cal:${c}`,
  accounts: 'caldav:accounts',
  status: 'sync:status',
  review: 'sync:review',
  approved: 'sync:approved',
  allowDeletes: 'sync:allowDeletesOnce',
  ledger: 'ledger:plans',
  settings: (p) => `settings:${p}`,
  awake: (p) => `awake:${p}`,
  queue: 'alerts:queue',
  sent: 'alerts:sent',
  trips: 'cache:trips',
  pushPrefix: (p) => `push:${p}:`,
};
