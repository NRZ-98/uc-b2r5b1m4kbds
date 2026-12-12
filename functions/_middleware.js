// Runs before every request. API calls need a logged-in person (Cloudflare Access + PERSON_EMAILS),
// except the Shortcut endpoints and the backup feed, which use their own secret tokens.
// Every response gets noindex and strict security headers. No tracking, no third-party scripts.
import { identify } from '../server/auth.js';
import { json, NOINDEX } from '../server/http.js';

const TOKEN_PATHS = [/^\/api\/awake\/?$/, /^\/api\/reminders\/sync\/?$/, /^\/feed\/[^/]+$/];

const SECURITY_HEADERS = {
  'x-robots-tag': NOINDEX,
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(self)',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/') && !TOKEN_PATHS.some((r) => r.test(url.pathname))) {
    const me = await identify(request, env).catch(() => null);
    if (!me) return json({ error: 'login required' }, 401);
    context.data.me = me;
  }
  const res = await context.next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}
