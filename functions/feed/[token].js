// GET /feed/<FEED_TOKEN>: optional read-only backup calendar feed, so plans can still be seen in
// Apple Calendar if sync breaks. The address is long and secret (FEED_TOKEN), never in the repo.
import { safeEqual, rateLimited } from '../../server/auth.js';
import { empty } from '../../server/http.js';
import { loadEvents } from '../../server/model.js';
import { buildICS } from '../../public/lib/ical.js';

export async function onRequestGet({ request, env, params }) {
  const caller = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(`feed:${caller}`)) return empty(429);
  if (!env.FEED_TOKEN || env.FEED_TOKEN.length < 43 || !safeEqual(params.token, env.FEED_TOKEN)) return empty(404);
  const now = Date.now();
  const events = (await loadEvents(env.ZOLZ_KV)).filter((e) => Date.parse(e.end) > now - 7 * 86_400_000 && Date.parse(e.start) < now + 90 * 86_400_000);
  const names = { naim: 'Naim', annaliese: 'Annaliese', joint: 'Joint' };
  const bodies = events.map((e) => buildICS({ ...e, uid: `feed-${e.id}`, title: `${names[e.cal] || ''}: ${e.title}` })
    .split('\r\n').filter((l) => l && !/^(BEGIN|END):VCALENDAR$|^VERSION|^PRODID|^CALSCALE/.test(l)).join('\r\n'));
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zolz Dash//Backup//EN', 'X-WR-CALNAME:Zolz (backup)', ...bodies, 'END:VCALENDAR', ''].join('\r\n');
  return new Response(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
