// POST /api/sync/approve: Naim's OK after reading the dry run. Only Naim can approve.
import { json } from '../../../server/http.js';
import { K } from '../../../server/kv.js';
export async function onRequestPost({ env, data }) {
  if (data.me !== 'naim') return json({ error: 'Only Naim can approve the sync' }, 403);
  const review = await env.ZOLZ_KV.get(K.review, 'json');
  await env.ZOLZ_KV.put(K.approved, '1');
  // If the run was stopped because of many deletions, allow exactly the next run to do them.
  if (review?.blocked) await env.ZOLZ_KV.put(K.allowDeletes, '1');
  await env.ZOLZ_KV.delete(K.review);
  return json({ ok: true });
}
