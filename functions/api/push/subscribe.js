// POST /api/push/subscribe: saves this phone's push subscription for the logged-in person.
import { json, body } from '../../../server/http.js';
import { saveSubscription } from '../../../server/push.js';
export async function onRequestPost({ request, env, data }) {
  const b = await body(request);
  try { await saveSubscription(env, data.me, b?.subscription, b?.label); } catch (e) { return json({ error: 'That subscription looks wrong' }, 400); }
  return json({ ok: true });
}
