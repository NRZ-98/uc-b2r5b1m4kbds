// Two-way sync between the Notion Plans database and Apple Calendar, with a dry run.
// Clash and deletion handling copied in spirit from ical-bridge (reference only):
//  - an edit on one side only goes to the other side;
//  - an edit on both sides: the newer edit wins; within 60 seconds Apple wins
//    (Apple Calendar is the source of truth for events);
//  - deleted in Apple and not edited in Notion since the last sync: removed from Notion;
//    edited in Notion after that: put back into Apple;
//  - deleted in Notion and not edited in Apple since the last sync: removed from Apple;
//    edited in Apple after that: kept in Apple and forgotten here;
//  - never mass-delete: more than MAX_DELETES deletions in one run stops the run.

export const MAX_DELETES = 3;
export const TIE_WINDOW_MS = 60_000;

export function planHash(p) {
  return JSON.stringify([p.title, p.for, p.start, p.end, p.location || '', p.kind || '', p.notes || '', p.tz || '']);
}

function sameContent(p, a) {
  return p.title === a.title && Date.parse(p.start) === Date.parse(a.start) && Date.parse(p.end) === Date.parse(a.end) && (p.location || '') === (a.location || '');
}

/**
 * plans:   live Notion Plans [{ pageId, title, for, start, end, location, kind, notes, tz, lastEdited, createdBy }]
 * apple:   Map uid -> { uid, href, etag, cal, title, start, end, location, lastModified }
 * ledger:  { [pageId]: { uid, href, cal, etag, notionEdited, hash } }
 * opts:    { fetchedCals: Set of calendar keys read OK this run, windowStart: ms }
 * Returns { ops, deletes, blocked }
 */
export function planSync(plans, apple, ledger, { fetchedCals, windowStart }) {
  const ops = [];
  const byPage = new Map(plans.map((p) => [p.pageId, p]));
  const ids = new Set([...byPage.keys(), ...Object.keys(ledger)]);
  for (const pageId of ids) {
    const p = byPage.get(pageId);
    const L = ledger[pageId];
    if (p && Date.parse(p.end) < windowStart) continue; // too old to compare safely
    if (p && !L) {
      ops.push({ op: 'createApple', pageId, plan: p });
      continue;
    }
    if (!fetchedCals.has(L.cal)) continue; // that calendar could not be read: do nothing
    const a = apple.get(L.uid);
    if (p) {
      const notionChanged = p.lastEdited !== L.notionEdited && planHash(p) !== L.hash;
      if (!a) {
        if (notionChanged) ops.push({ op: 'createApple', pageId, plan: p, reason: 'Deleted in Apple but edited in Notion afterwards' });
        else ops.push({ op: 'archiveNotion', pageId, title: p.title, reason: 'Deleted in Apple Calendar' });
        continue;
      }
      const appleChanged = a.etag !== L.etag;
      if (!notionChanged && !appleChanged) continue;
      if (notionChanged && !appleChanged) { ops.push({ op: 'updateApple', pageId, plan: p, uid: L.uid, href: L.href, cal: L.cal }); continue; }
      if (appleChanged && !notionChanged) {
        ops.push(sameContent(p, a) ? { op: 'relink', pageId, etag: a.etag } : { op: 'updateNotion', pageId, event: a });
        continue;
      }
      const tA = Date.parse(a.lastModified || 0), tN = Date.parse(p.lastEdited || 0);
      const appleWins = !tN || Math.abs(tA - tN) < TIE_WINDOW_MS || tA > tN;
      ops.push(appleWins ? { op: 'updateNotion', pageId, event: a, clash: true } : { op: 'updateApple', pageId, plan: p, uid: L.uid, href: L.href, cal: L.cal, clash: true });
      continue;
    }
    // In the ledger but gone from Notion.
    if (!a) { ops.push({ op: 'forget', pageId }); continue; }
    if (a.etag === L.etag) ops.push({ op: 'deleteApple', pageId, href: L.href, cal: L.cal, title: a.title, reason: 'Deleted in Notion' });
    else ops.push({ op: 'forget', pageId, reason: 'Deleted in Notion, but edited in Apple afterwards: kept in Apple' });
  }
  const deletes = ops.filter((o) => o.op === 'deleteApple' || o.op === 'archiveNotion').length;
  return { ops, deletes, blocked: deletes > MAX_DELETES };
}

/** A plain-English preview for the dry run. */
export function describeOps(ops) {
  const verb = { createApple: 'Create in Apple', updateApple: 'Change in Apple', deleteApple: 'Delete from Apple', updateNotion: 'Change in Notion', archiveNotion: 'Remove from Notion', relink: null, forget: null };
  return ops.filter((o) => verb[o.op]).map((o) => ({
    action: verb[o.op],
    title: (o.plan && o.plan.title) || (o.event && o.event.title) || o.title || '',
    when: (o.plan && o.plan.start) || (o.event && o.event.start) || null,
    reason: o.reason || (o.clash ? 'Edited on both sides: newer edit wins' : ''),
  }));
}
