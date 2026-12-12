// Zolz Dash service worker. Caches the app shell so it opens fast and offline.
// API answers are never cached here (the last good data is kept by the page itself).
// Push: the Declarative Web Push payload is shown by Safari itself; this handler is a fallback.
const CACHE = 'zolz-v1';
const SHELL = ['/', '/index.html', '/app.css', '/manifest.webmanifest', '/icon-180.png', '/icon-192.png',
  '/js/app.js', '/js/ui.js', '/js/store.js', '/js/theme.js', '/js/clock.js', '/js/dashboard.js', '/js/calendar.js',
  '/js/lists.js', '/js/settings.js', '/js/push.js', '/demo/fake.js',
  '/config/colors.js', '/config/people.js',
  '/lib/time.js', '/lib/cities.js', '/lib/sun.js', '/lib/match.js', '/lib/travel.js', '/lib/status.js', '/lib/callslots.js',
  '/lib/alerts.js', '/lib/freshness.js', '/lib/reminders.js', '/lib/notes.js', '/lib/trips.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  const url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/feed/') || url.pathname.startsWith('/cdn-cgi/')) return;
  const key = r.mode === 'navigate' ? '/index.html' : r;
  // Network first (so updates and the login check win), cache as the offline fallback.
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && res.type === 'basic') caches.open(CACHE).then((c) => c.put(key, res.clone()));
    return res;
  }).catch(() => caches.match(key, { ignoreSearch: true })));
});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const n = d.notification || d;
  e.waitUntil(self.registration.showNotification(n.title || 'Zolz', { body: n.body || '', tag: n.tag, data: { url: n.navigate || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow((e.notification.data && e.notification.data.url) || '/'));
});
