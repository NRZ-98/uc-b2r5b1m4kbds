// GET /api/push/key: the VAPID public key, so the phone can subscribe.
import { json } from '../../../server/http.js';
import { vapidPublicKey } from '../../../server/push.js';
export async function onRequestGet({ env }) {
  const key = await vapidPublicKey(env).catch(() => null);
  return key ? json({ key }) : json({ error: 'Phone alerts are not set up yet' }, 503);
}
