import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequestPost as awake } from '../functions/api/awake.js';
import { onRequestGet as state } from '../functions/api/state.js';
import { onRequestPost as plans, validatePlan } from '../functions/api/plans.js';
import { onRequestPost as approve } from '../functions/api/sync/approve.js';
import { cleanSettings } from '../functions/api/settings.js';
import { onRequestPost as remSync } from '../functions/api/reminders/sync.js';
import { resetRateLimits, safeEqual, personForEmail } from '../server/auth.js';
import { deliverAlerts, run } from '../worker/src/index.js';
import { memKV } from './helpers.js';

const TOKEN_N = 'n'.repeat(43) + 'A';
const TOKEN_A = 'a'.repeat(43) + 'B';

// A real RS256 key pair, so the Access token check is tested end to end with fake emails.
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function accessJwt(email, { aud = 'aud-test', exp = Math.floor(Date.now() / 1000) + 3600 } = {}) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const p = b64u(JSON.stringify({ email, aud: [aud], exp }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}

function env(extra = {}) {
  return {
    ZOLZ_KV: memKV(),
    ACCESS_AUD: 'aud-test',
    ACCESS_TEAM_DOMAIN: 'example-team.cloudflareaccess.com',
    PERSON_EMAILS: JSON.stringify({ 'person-one@example.com': 'naim', 'person-two@example.com': 'annaliese' }),
    AWAKE_TOKEN_NAIM: TOKEN_N,
    AWAKE_TOKEN_ANNALIESE: TOKEN_A,
    ...extra,
  };
}

async function callApi(path, e, headers = {}, handler = state) {
  const request = new Request(`https://zolz.example${path}`, { headers });
  const ctx = { request, env: e, data: {}, next: () => handler({ request, env: e, data: ctx.data }) };
  return middleware(ctx);
}

beforeEach(() => {
  resetRateLimits();
  vi.stubGlobal('fetch', async (url) => {
    if (String(url).endsWith('/cdn-cgi/access/certs')) return new Response(JSON.stringify({ keys: [jwk] }));
    throw new Error(`unexpected fetch ${url}`);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('login', () => {
  it('logged out shows no data', async () => {
    const res = await callApi('/api/state', env());
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).not.toContain('events');
  });
  it('a preview address without Access (no token) demands login', async () => {
    const res = await callApi('/api/state', env(), { host: 'abc123.zolz-dash.pages.dev' });
    expect(res.status).toBe(401);
  });
  it('one of the two emails gets data and is told who they are', async () => {
    const res = await callApi('/api/state', env(), { 'cf-access-jwt-assertion': await accessJwt('person-two@example.com') });
    expect(res.status).toBe(200);
    expect((await res.json()).me).toBe('annaliese');
  });
  it('a third email is refused', async () => {
    const res = await callApi('/api/state', env(), { 'cf-access-jwt-assertion': await accessJwt('someone-else@example.com') });
    expect(res.status).toBe(401);
  });
  it('a token for another application or an expired one is refused', async () => {
    expect((await callApi('/api/state', env(), { 'cf-access-jwt-assertion': await accessJwt('person-one@example.com', { aud: 'other' }) })).status).toBe(401);
    expect((await callApi('/api/state', env(), { 'cf-access-jwt-assertion': await accessJwt('person-one@example.com', { exp: 1000 }) })).status).toBe(401);
  });
  it('a forged signature is refused', async () => {
    const t = await accessJwt('person-one@example.com');
    const forged = t.slice(0, -4) + (t.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect((await callApi('/api/state', env(), { 'cf-access-jwt-assertion': forged })).status).toBe(401);
  });
  it('every response is noindex', async () => {
    const res = await callApi('/api/state', env(), { 'cf-access-jwt-assertion': await accessJwt('person-one@example.com') });
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
  });
  it('maps emails ignoring case', () => {
    expect(personForEmail('PERSON-ONE@example.com', env())).toBe('naim');
  });
});

describe('/api/awake', () => {
  const post = (e, token, ip = '1.2.3.4') => awake({ request: new Request('https://zolz.example/api/awake', { method: 'POST', headers: { ...(token ? { 'x-zolz-token': token } : {}), 'cf-connecting-ip': ip } }), env: e });
  it('a wrong token gets 401 with no body', async () => {
    const res = await post(env(), 'x'.repeat(44));
    expect(res.status).toBe(401);
    expect(await res.text()).toBe('');
    expect((await post(env(), null)).status).toBe(401);
  });
  it('the right token marks that person awake', async () => {
    const e = env();
    const res = await post(e, TOKEN_A);
    expect(res.status).toBe(204);
    expect(Number(await e.ZOLZ_KV.get('awake:annaliese'))).toBeGreaterThan(0);
    expect(await e.ZOLZ_KV.get('awake:naim')).toBe(null);
  });
  it('is rate-limited to 10 a minute', async () => {
    const e = env();
    for (let i = 0; i < 10; i++) await post(e, 'x'.repeat(44), '9.9.9.9');
    expect((await post(e, TOKEN_N, '9.9.9.9')).status).toBe(429);
  });
  it('short tokens are never accepted', async () => {
    expect((await post(env({ AWAKE_TOKEN_NAIM: 'short' }), 'short')).status).toBe(401);
  });
  it('compares in constant time', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('/api/reminders/sync token', () => {
  it('a wrong token gets 401', async () => {
    const res = await remSync({ request: new Request('https://zolz.example/api/reminders/sync', { method: 'POST', headers: { 'x-zolz-token': 'y'.repeat(50) } }), env: env({ SYNC_TOKEN_NAIM: 's'.repeat(44) }) });
    expect(res.status).toBe(401);
  });
});

describe('quick add', () => {
  it('validates input', () => {
    expect(validatePlan({ title: 'Dinner', for: 'joint', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z' })).toBe(null);
    expect(validatePlan({ title: '', for: 'joint', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z' })).toBeTruthy();
    expect(validatePlan({ title: 'x', for: 'someone', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z' })).toBeTruthy();
    expect(validatePlan({ title: 'x', for: 'naim', start: '2027-01-22T10:00:00Z', end: '2027-01-22T08:00:00Z' })).toBeTruthy();
  });
  it('says clearly when Apple and Notion are not connected yet', async () => {
    const res = await plans({ request: new Request('https://zolz.example/api/plans', { method: 'POST', body: JSON.stringify({ title: 'Dinner', for: 'joint', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z' }) }), env: env(), data: { me: 'naim' } });
    expect(res.status).toBe(503);
  });
  it('writes to Apple Calendar and shows it at once', async () => {
    const e = env({ ICLOUD_ID_NAIM: 'fake-id', ICLOUD_APP_PASSWORD_NAIM: 'fake-pass' });
    await e.ZOLZ_KV.put('caldav:accounts', JSON.stringify({ naim: { calendars: [{ url: 'https://caldav.example/cal/home/', displayName: 'Home' }, { url: 'https://caldav.example/cal/joint/', displayName: 'Joint' }] } }));
    const puts = [];
    vi.stubGlobal('fetch', async (url, init) => { puts.push({ url, init }); return new Response('', { status: 201, headers: { etag: '"e1"' } }); });
    const res = await plans({ request: new Request('https://zolz.example/api/plans', { method: 'POST', body: JSON.stringify({ title: 'Dinner', for: 'joint', start: '2027-01-22T08:00:00Z', end: '2027-01-22T10:00:00Z' }) }), env: e, data: { me: 'naim' } });
    expect(res.status).toBe(200);
    expect(puts[0].url).toMatch(/^https:\/\/caldav\.example\/cal\/joint\/zolz-.*\.ics$/);
    expect(puts[0].init.headers['if-none-match']).toBe('*');
    const cache = JSON.parse(await e.ZOLZ_KV.get('cal:joint'));
    expect(cache.events[0].title).toBe('Dinner');
  });
});

describe('settings and sync approval', () => {
  it('only accepts known settings in the right format', () => {
    expect(cleanSettings({ bedtime: '00:30', shiftKeywords: ['ICU'] })).toEqual({ bedtime: '00:30', shiftKeywords: ['ICU'] });
    expect(() => cleanSettings({ wake: '8am' })).toThrow();
    expect(() => cleanSettings({ tzOverride: 'Mars/Base' })).toThrow();
  });
  it('only Naim can approve the first real sync', async () => {
    const e = env();
    expect((await approve({ env: e, data: { me: 'annaliese' } })).status).toBe(403);
    expect((await approve({ env: e, data: { me: 'naim' } })).status).toBe(200);
    expect(await e.ZOLZ_KV.get('sync:approved')).toBe('1');
  });
});

describe('cron Worker', () => {
  it('runs with nothing set up yet and writes a status', async () => {
    const e = env();
    const s = await run(e, Date.parse('2026-12-15T12:00:00Z'));
    expect(s.lastRun).toBe(Date.parse('2026-12-15T12:00:00Z'));
    expect(JSON.parse(await e.ZOLZ_KV.get('sync:status')).lastRun).toBeTruthy();
  });
  it('holds an alert while the person is asleep and keeps it queued', async () => {
    const e = env();
    const now = Date.parse('2026-12-15T03:00:00Z'); // 03:00 in London: Naim asleep
    const r = await deliverAlerts(e, now, [{ id: 'a1', person: 'naim', kind: 'sync', title: 'Zolz sync is broken' }]);
    expect(r).toEqual({ sent: 0, held: 1 });
    expect(JSON.parse(await e.ZOLZ_KV.get('alerts:queue')).length).toBe(1);
  });
  it('delivers it when he is awake', async () => {
    const e = env();
    await e.ZOLZ_KV.put('alerts:queue', JSON.stringify([{ id: 'a1', person: 'naim', kind: 'sync', title: 'Zolz sync is broken' }]));
    const now = Date.parse('2026-12-15T08:30:00Z'); // 08:30 in London: awake
    const r = await deliverAlerts(e, now, []);
    // No VAPID key in tests, so the push itself reports "not set up", but it left the hold queue.
    expect(r.held).toBe(0);
    expect(JSON.parse(await e.ZOLZ_KV.get('alerts:sent'))).toContain('a1');
  });
  it('reports a rejected Apple password as sync broken', async () => {
    const e = env({ ICLOUD_ID_NAIM: 'fake-id', ICLOUD_APP_PASSWORD_NAIM: 'wrong' });
    vi.stubGlobal('fetch', async () => new Response('', { status: 401 }));
    const s = await run(e, Date.parse('2026-12-15T12:00:00Z'));
    expect(s.authFailed).toBe(true);
    const q = JSON.parse((await e.ZOLZ_KV.get('alerts:queue')) || '[]');
    const sent = JSON.parse((await e.ZOLZ_KV.get('alerts:sent')) || '[]');
    expect([...q.map((a) => a.id), ...sent].some((id) => id.startsWith('sync-broken'))).toBe(true);
  });
});
