// POST /api/awake: called by the iPhone Shortcut "Alarm stopped".
// Not behind the Access login. Needs the person's own token (AWAKE_TOKEN_NAIM or
// AWAKE_TOKEN_ANNALIESE, 32+ random bytes) in the X-Zolz-Token header. Compared in constant
// time, never logged, 10 calls a minute at most. Answers 204 or 401 with no body.
import { personForToken, rateLimited } from '../../server/auth.js';
import { empty } from '../../server/http.js';
import { K } from '../../server/kv.js';

export async function onRequestPost({ request, env }) {
  const caller = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(`awake:${caller}`)) return empty(429);
  const person = personForToken(request.headers.get('x-zolz-token'), env, 'AWAKE');
  if (!person) return empty(401);
  await env.ZOLZ_KV.put(K.awake(person), String(Date.now()));
  return empty(204);
}

export const onRequest = () => empty(405);
