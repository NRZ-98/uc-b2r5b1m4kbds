// Keyword matching for event titles: whole words, any case.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function hasKeyword(text, keywords) {
  if (!text || !keywords || !keywords.length) return false;
  return keywords.some((k) => k && new RegExp(`(^|[^\\p{L}])${escapeRe(k.trim())}($|[^\\p{L}])`, 'iu').test(text));
}
