// GET /api/state: everything the Dashboard and Calendar need, in one call.
import { json } from '../../server/http.js';
import { getJSON, K } from '../../server/kv.js';
import { credentials } from '../../server/caldav.js';
import { vapidPublicKey } from '../../server/push.js';

export async function onRequestGet({ env, data }) {
  const kv = env.ZOLZ_KV;
  const events = [];
  const calendars = {};
  for (const c of ['naim', 'annaliese', 'joint']) {
    const cache = await getJSON(kv, K.cal(c), null);
    if (cache?.events) events.push(...cache.events.map(({ href, etag, ...e }) => e));
    calendars[c] = !!cache;
  }
  const people = {};
  for (const id of ['naim', 'annaliese']) {
    const awake = await kv.get(K.awake(id));
    people[id] = { saved: await getJSON(kv, K.settings(id), {}), awakeAt: awake ? Number(awake) : null };
  }
  const status = await getJSON(kv, K.status, {});
  const review = data.me === 'naim' ? await getJSON(kv, K.review, null) : null;
  return json({
    me: data.me,
    now: Date.now(),
    events,
    people,
    trips: await getJSON(kv, K.trips, []),
    sync: {
      lastGood: status.lastGood || null,
      lastRun: status.lastRun || null,
      authFailed: !!status.authFailed,
      errors: (status.errors || []).slice(0, 5),
      calendars,
      review,
      approved: (await kv.get(K.approved)) === '1',
    },
    setup: {
      apple: { naim: !!credentials(env, 'naim'), annaliese: !!credentials(env, 'annaliese') },
      notion: !!env.NOTION_TOKEN && !!env.NOTION_DB_IDS,
      push: !!(await vapidPublicKey(env).catch(() => null)),
    },
  });
}
