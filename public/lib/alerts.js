// Quiet phone alerts. Every alert is held while the person who would receive it is asleep,
// and delivered when they wake (plan section 7.5).
import { MIN } from './time.js';
import { ownersOf } from './travel.js';

export const LEAVE_BUFFER_MIN = 15; // fixed 15-minute buffer before an event with a location

/** When to leave for an event: 15 minutes before it starts. Null if it has no location. */
export function leaveAt(ev) {
  if (!ev.location || ev.allDay) return null;
  return Date.parse(ev.start) - LEAVE_BUFFER_MIN * MIN;
}

/** "Leave in X min" alerts whose leave time fell in (since, now]. */
export function leaveAlertsDue(events, since, now) {
  const out = [];
  for (const ev of events) {
    const at = leaveAt(ev);
    if (at === null || at <= since || at > now) continue;
    for (const person of ownersOf(ev)) {
      out.push({
        id: `leave:${ev.id}:${person}`,
        person,
        kind: 'leave',
        title: `Leave now for ${ev.title}`,
        body: `Starts in ${LEAVE_BUFFER_MIN} min${ev.location ? ` at ${ev.location}` : ''}.`,
        createdAt: now,
        expiresAt: Date.parse(ev.start) + 30 * MIN, // a leave alert is no use long after the start
      });
    }
  }
  return out;
}

/** Add alerts to a queue, skipping ids already there or already sent. */
export function enqueue(queue, alerts, sentIds = []) {
  const have = new Set([...queue.map((a) => a.id), ...sentIds]);
  const added = alerts.filter((a) => !have.has(a.id));
  return { queue: [...queue, ...added], added: added.length };
}

/**
 * Split the queue into what to send now and what to keep holding.
 * isAsleep(person, now) decides. Expired alerts are dropped.
 */
export function releaseAlerts(queue, isAsleep, now) {
  const send = [], hold = [], dropped = [];
  for (const a of queue) {
    if (a.expiresAt && now > a.expiresAt) { dropped.push(a); continue; }
    if (isAsleep(a.person, now)) hold.push(a); else send.push(a);
  }
  return { send, hold, dropped };
}
