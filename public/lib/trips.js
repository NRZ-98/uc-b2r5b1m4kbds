// Trips: a countdown shows only when Confirmed is on.
import { dayKey, daysBetweenKeys } from './time.js';

export function tripCountdowns(trips, now, tz) {
  const today = dayKey(now, tz);
  return trips
    .filter((t) => t.confirmed && t.start && Date.parse(t.end || t.start) >= now.getTime())
    .map((t) => {
      const startKey = t.start.length === 10 ? t.start : dayKey(new Date(t.start), tz);
      const days = daysBetweenKeys(today, startKey);
      return { ...t, days, now: days <= 0 };
    })
    .sort((a, b) => a.days - b.days);
}
