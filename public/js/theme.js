// Appearance: Auto (default), Light or Dark, saved on this phone only.
// Auto follows daylight where this phone is: its location if allowed (kept on the phone,
// never sent anywhere), otherwise the city for the phone's time zone, otherwise 06:00-18:00.
import { resolveAppearance, nextSunChange } from '../lib/sun.js';

const KEY = 'zolz.appearance';
const LOC = 'zolz.coords';
const ASKED = 'zolz.locationAsked';

export const getChoice = () => localStorage.getItem(KEY) || 'auto';
export function setChoice(v) { localStorage.setItem(KEY, v); apply(); }
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export function coords() {
  try { return JSON.parse(localStorage.getItem(LOC) || 'null'); } catch { return null; }
}
export const locationAsked = () => localStorage.getItem(ASKED) === '1';

/** Ask for location once (optional). Coordinates stay on the phone. */
export function askLocation() {
  localStorage.setItem(ASKED, '1');
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition((p) => {
      localStorage.setItem(LOC, JSON.stringify({ lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) }));
      apply(); resolve(true);
    }, () => resolve(false), { maximumAge: 6 * 3600_000, timeout: 15000 });
  });
}
export function forgetLocation() { localStorage.removeItem(LOC); apply(); }

let timer = null;
export function apply(now = new Date()) {
  const mode = resolveAppearance(getChoice(), now, deviceZone(), coords());
  const root = document.documentElement;
  root.dataset.theme = mode;
  const color = mode === 'dark' ? '#000000' : '#F2F2F7';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', color);
  document.querySelector('meta[name=color-scheme]')?.setAttribute('content', mode);
  document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.setAttribute('content', mode === 'dark' ? 'black' : 'default');
  // Re-check exactly at the next sunrise or sunset too.
  clearTimeout(timer);
  if (getChoice() === 'auto') {
    const next = nextSunChange(now, deviceZone(), coords());
    if (next && next - now < 24 * 3600_000) timer = setTimeout(() => apply(), next - now + 1000);
  }
  return mode;
}

export function startTheme() {
  apply();
  setInterval(() => apply(), 60_000); // every minute while open
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); }); // on open
}
