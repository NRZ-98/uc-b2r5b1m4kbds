// Phone alerts: Declarative Web Push (iOS 18.4 or later), only when Zolz is opened from the
// home-screen icon. Subscribing needs a tap (Apple's rule).
export function pushSupport() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { ok: false, why: standalone ? 'This iPhone needs iOS 18.4 or later for alerts.' : 'Add Zolz to your Home Screen and open it from the icon to turn on alerts.' };
  if (!standalone && /iPhone|iPad/.test(navigator.userAgent)) return { ok: false, why: 'Open Zolz from the Home Screen icon to turn on alerts.' };
  return { ok: true };
}

const b64ToBytes = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export async function pushState() {
  if (!pushSupport().ok) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'off';
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}

export async function enablePush() {
  const s = pushSupport();
  if (!s.ok) throw new Error(s.why);
  const res = await fetch('/api/push/key', { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Phone alerts are not set up yet (VAPID key missing).');
  const { key } = await res.json();
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed. You can allow them in Settings, Notifications.');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const save = await fetch('/api/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), label: 'iPhone' }) });
  if (!save.ok) throw new Error('Could not save this phone for alerts.');
  return true;
}
