// Who is calling. Two layers:
//  1. Cloudflare Access (email one-time code, only the two emails) stops everyone else
//     before they reach the site.
//  2. Here we check the Access token again (signature, audience, expiry) and map the
//     email to a person with the PERSON_EMAILS secret. A third email is refused, and a
//     request with no valid Access token (for example a preview address without Access)
//     gets no data.
// Secrets used: PERSON_EMAILS, ACCESS_AUD, ACCESS_TEAM_DOMAIN. Never logged.

const enc = new TextEncoder();

function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

let certCache = { at: 0, keys: null, url: null };
async function accessKeys(teamDomain, fetcher = fetch) {
  const url = `https://${teamDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/cdn-cgi/access/certs`;
  if (certCache.keys && certCache.url === url && Date.now() - certCache.at < 3_600_000) return certCache.keys;
  const res = await fetcher(url);
  if (!res.ok) throw new Error('Access certs unavailable');
  const { keys } = await res.json();
  certCache = { at: Date.now(), keys, url };
  return keys;
}

/** Verify a Cloudflare Access JWT. Returns the email or null. */
export async function verifyAccessJwt(token, env, { now = Date.now(), fetcher = fetch } = {}) {
  if (!token || !env.ACCESS_AUD || !env.ACCESS_TEAM_DOMAIN) return null;
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  } catch { return null; }
  if (header.alg !== 'RS256') return null;
  const keys = await accessKeys(env.ACCESS_TEAM_DOMAIN, fetcher);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), enc.encode(`${h}.${p}`));
  if (!ok) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (!payload.exp || payload.exp * 1000 < now) return null;
  return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
}

/** email -> 'naim' | 'annaliese' | null, from the PERSON_EMAILS secret (JSON). */
export function personForEmail(email, env) {
  if (!email || !env.PERSON_EMAILS) return null;
  let map;
  try { map = JSON.parse(env.PERSON_EMAILS); } catch { return null; }
  for (const [e, person] of Object.entries(map)) {
    if (e.toLowerCase() === email.toLowerCase() && (person === 'naim' || person === 'annaliese')) return person;
  }
  return null;
}

/**
 * The person behind a request, or null.
 * Local development only: when ACCESS_AUD is not set and DEV_PERSON is (in the git-ignored
 * .dev.vars file), that person is used. In production ACCESS_AUD is always set.
 */
export async function identify(request, env, opts) {
  if (!env.ACCESS_AUD) {
    return env.DEV_PERSON === 'naim' || env.DEV_PERSON === 'annaliese' ? env.DEV_PERSON : null;
  }
  const email = await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), env, opts);
  return personForEmail(email, env);
}

/** Constant-time string compare (same length check leaks only the length). */
export function safeEqual(a, b) {
  const A = enc.encode(String(a || '')), B = enc.encode(String(b || ''));
  let diff = A.length ^ B.length;
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) diff |= (A[i] || 0) ^ (B[i] || 0);
  return diff === 0;
}

/** Which person a Shortcut token belongs to. Tokens must be at least 32 random bytes (43+ chars). */
export function personForToken(token, env, kind = 'AWAKE') {
  if (!token || token.length < 43) return null;
  let found = null;
  for (const person of ['naim', 'annaliese']) {
    const secret = env[`${kind}_TOKEN_${person.toUpperCase()}`];
    if (secret && secret.length >= 43 && safeEqual(token, secret)) found = person;
  }
  return found;
}

// Rate limit for the token endpoints: 10 a minute per caller, per Worker instance.
const hits = new Map();
export function rateLimited(key, now = Date.now(), limit = 10) {
  const windowStart = now - 60_000;
  const list = (hits.get(key) || []).filter((t) => t > windowStart);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 1000) hits.clear();
  return list.length > limit;
}
export function resetRateLimits() { hits.clear(); }
