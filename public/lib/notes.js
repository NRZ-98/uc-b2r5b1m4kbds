// Notes like Apple Notes: pinned at top, then newest. Short notes disappear on their own.
export const SHORT_NOTE_HOURS = 24;

export function isExpired(note, now) {
  return !!note.expires && Date.parse(note.expires) <= now;
}

export function visibleNotes(notes, now, query = '') {
  const q = query.trim().toLowerCase();
  return notes
    .filter((n) => !isExpired(n, now))
    .filter((n) => !q || `${n.title} ${n.body || ''}`.toLowerCase().includes(q))
    .sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || (Date.parse(b.updated || 0) - Date.parse(a.updated || 0)));
}

export function defaultExpiry(now) {
  return new Date(now + SHORT_NOTE_HOURS * 3_600_000).toISOString();
}
