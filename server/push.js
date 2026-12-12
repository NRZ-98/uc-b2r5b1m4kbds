// Phone alerts with Kukuroo (Declarative Web Push, iOS 18.4+, app opened from the home-screen icon).
// Kukuroo sends to every subscription in a KV namespace; we give it a per-person view of our
// one namespace, so an alert goes only to the person it is for.
// Secret: VAPID_PRIVATE_KEY (a JWK). The public key is served to the app by /api/push/key.
import { send, importVapidKeys, subscriptionKey } from 'kukuroo';
import { K } from './kv.js';

/** A KV view where every key lives under a prefix, and kukuroo's "sub:" list stays per person. */
export function prefixedKV(kv, prefix) {
  return {
    get: (k, t) => kv.get(prefix + k, t),
    put: (k, v, o) => kv.put(prefix + k, v, o),
    delete: (k) => kv.delete(prefix + k),
    async list(opts = {}) {
      const res = await kv.list({ ...opts, prefix: prefix + (opts.prefix || '') });
      return { ...res, keys: res.keys.map((k) => ({ ...k, name: k.name.slice(prefix.length) })) };
    },
  };
}

function kukurooEnv(env, person, origin) {
  return {
    KUKUROO_SUBS: prefixedKV(env.ZOLZ_KV, K.pushPrefix(person)),
    KUKUROO_VAPID_PRIVATE: env.VAPID_PRIVATE_KEY,
    KUKUROO_NAVIGATE_ORIGIN: origin || env.APP_ORIGIN || undefined,
  };
}

export async function vapidPublicKey(env) {
  if (!env.VAPID_PRIVATE_KEY) return null;
  const k = await importVapidKeys(env.VAPID_PRIVATE_KEY);
  return k.publicKeyB64;
}

const b64urlLen = (s) => (typeof s === 'string' ? Math.floor((s.replace(/=+$/, '').length * 3) / 4) : 0);

/** Save a phone's subscription for a person. */
export async function saveSubscription(env, person, sub, label) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint)) throw new Error('bad endpoint');
  if (b64urlLen(sub.keys?.p256dh) !== 65 || b64urlLen(sub.keys?.auth) !== 16) throw new Error('bad keys');
  const row = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, createdAt: new Date().toISOString(), label: String(label || 'iPhone').slice(0, 64) };
  const key = await subscriptionKey(row.endpoint);
  await env.ZOLZ_KV.put(K.pushPrefix(person) + key, JSON.stringify(row));
}

/** Send one alert to one person's phones. */
export async function pushTo(env, person, alert, origin) {
  if (!env.VAPID_PRIVATE_KEY) return { delivered: 0, removed: 0, failures: [{ detail: 'no VAPID key' }] };
  const base = origin || env.APP_ORIGIN;
  return send(kukurooEnv(env, person, base), {
    notification: { title: alert.title, body: alert.body || '', navigate: `${base}/#${alert.kind === 'reminder' ? 'reminders' : 'dashboard'}`, tag: alert.kind },
    ttl: 4 * 3600,
  });
}
