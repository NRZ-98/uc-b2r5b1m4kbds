// Best time to call: the next slots when both are awake and not at work.
import { MIN, HOUR, DAY } from './time.js';

/** Merge overlapping intervals. */
export function merge(intervals) {
  const s = intervals.map((i) => ({ start: i.start, end: i.end })).sort((a, b) => a.start - b.start);
  const out = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
    else out.push({ ...iv });
  }
  return out;
}

/**
 * Next `count` free windows of at least `minMinutes` within `horizonMs` from now.
 * busyA/busyB: the two people's sleep and work intervals.
 */
export function findCallSlots(busyA, busyB, now, { count = 3, minMinutes = 30, horizonMs = 4 * DAY } = {}) {
  const start = typeof now === 'number' ? now : now.getTime();
  const end = start + horizonMs;
  const busy = merge([...busyA, ...busyB]).filter((b) => b.end > start && b.start < end);
  const slots = [];
  let cursor = start;
  for (const b of busy) {
    if (b.start > cursor) slots.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < end) slots.push({ start: cursor, end, open: true });
  return slots.filter((s) => s.end - s.start >= minMinutes * MIN).slice(0, count);
}

export { HOUR };
