// The "Last updated X min ago" label, and when to warn that sync is broken.
import { MIN } from './time.js';

export const SYNC_BROKEN_AFTER_MIN = 30;

export function lastUpdatedLabel(lastGood, now) {
  if (!lastGood) return 'Not synced yet';
  const mins = Math.floor((now - lastGood) / MIN);
  if (mins < 1) return 'Updated just now';
  if (mins === 1) return 'Updated 1 min ago';
  if (mins < 60) return `Updated ${mins} min ago`;
  const h = Math.floor(mins / 60);
  if (h < 48) return `Updated ${h} h ago`;
  return `Updated ${Math.floor(h / 24)} days ago`;
}

/** Broken when Apple rejected a password, or no good sync for 30 minutes. */
export function syncBroken(sync, now) {
  if (!sync) return null;
  if (sync.authFailed) return { reason: 'auth', text: 'Apple rejected a password. Sync is stopped.' };
  if (sync.lastGood && now - sync.lastGood > SYNC_BROKEN_AFTER_MIN * MIN) {
    return { reason: 'stale', text: `Calendar sync has not worked for ${Math.floor((now - sync.lastGood) / MIN)} min.` };
  }
  return null;
}
