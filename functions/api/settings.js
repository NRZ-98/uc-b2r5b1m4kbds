// GET and POST /api/settings: sleep hours, wake times, time zone override, keywords.
// (Appearance and clock style are saved on each phone.)
import { json, body } from '../../server/http.js';
import { getJSON, putIfChanged, K } from '../../server/kv.js';
import { hhmm, isValidZone } from '../../public/lib/time.js';

const TIMES = ['bedtime', 'wake', 'weekendWake'];
const LISTS = ['shiftKeywords', 'workKeywords'];

export function cleanSettings(input) {
  const out = {};
  for (const k of TIMES) if (input[k] !== undefined) {
    if (hhmm(input[k]) === null) throw new Error(`${k} must be HH:MM`);
    out[k] = input[k];
  }
  for (const k of LISTS) if (input[k] !== undefined) {
    if (!Array.isArray(input[k])) throw new Error(`${k} must be a list`);
    out[k] = input[k].map((s) => String(s).trim().slice(0, 40)).filter(Boolean).slice(0, 20);
  }
  if (input.tzOverride !== undefined) {
    if (input.tzOverride && !isValidZone(input.tzOverride)) throw new Error('Unknown time zone');
    out.tzOverride = input.tzOverride || null;
  }
  return out;
}

export async function onRequestGet({ env }) {
  return json({
    naim: await getJSON(env.ZOLZ_KV, K.settings('naim'), {}),
    annaliese: await getJSON(env.ZOLZ_KV, K.settings('annaliese'), {}),
  });
}

export async function onRequestPost({ request, env, data }) {
  const b = await body(request);
  const person = b?.person === 'naim' || b?.person === 'annaliese' ? b.person : data.me;
  let changes;
  try { changes = cleanSettings(b?.changes || {}); } catch (e) { return json({ error: e.message }, 400); }
  const current = await getJSON(env.ZOLZ_KV, K.settings(person), {});
  const next = { ...current, ...changes };
  await putIfChanged(env.ZOLZ_KV, K.settings(person), next);
  return json({ ok: true, person, settings: next });
}
