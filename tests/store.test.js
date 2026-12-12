import { describe, it, expect } from 'vitest';
import { loadState, buildModel, CACHE_KEY } from '../public/js/store.js';
import { fakeState } from '../public/demo/fake.js';

function mem() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; }
const good = { me: 'naim', events: [], people: {}, sync: { lastGood: 1 } };

describe('loading data on the phone', () => {
  it('keeps the last good data and shows it when Zolz cannot be reached', async () => {
    const storage = mem();
    expect((await loadState({ fetchImpl: async () => new Response(JSON.stringify(good)), storage })).mode).toBe('live');
    const r = await loadState({ fetchImpl: async () => { throw new TypeError('offline'); }, storage });
    expect(r.mode).toBe('offline');
    expect(r.state.sync.lastGood).toBe(1);
    const r2 = await loadState({ fetchImpl: async () => new Response('down', { status: 502 }), storage });
    expect(r2.mode).toBe('offline');
    expect(r2.state).toEqual(good);
  });
  it('logged out shows no data and deletes the saved copy', async () => {
    const storage = mem();
    storage.setItem(CACHE_KEY, JSON.stringify(good));
    const r = await loadState({ fetchImpl: async () => new Response('', { status: 401 }), storage });
    expect(r).toEqual({ mode: 'loggedout', state: null });
    expect(storage.getItem(CACHE_KEY)).toBe(null);
    const redirect = { type: 'opaqueredirect', status: 0, ok: false };
    storage.setItem(CACHE_KEY, JSON.stringify(good));
    expect((await loadState({ fetchImpl: async () => redirect, storage })).mode).toBe('loggedout');
    expect(storage.getItem(CACHE_KEY)).toBe(null);
  });
  it('the demo uses fake data only', async () => {
    const r = await loadState({ demo: true, fake: () => fakeState(new Date('2026-12-12T10:00:00Z')), storage: mem() });
    expect(r.mode).toBe('demo');
    expect(r.state.demo).toBe(true);
  });
  it('builds a model for both people', () => {
    const m = buildModel(fakeState(new Date('2026-12-12T10:00:00Z')), Date.parse('2026-12-12T10:00:00Z'));
    expect(m.people.naim.place.city).toBe('London');
    expect(m.people.annaliese.place.city).toBe('Brisbane');
    expect(m.them).toBe('annaliese');
  });
});
