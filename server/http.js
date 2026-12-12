// Small response helpers. Every response is noindex and never cached by the browser.
export const NOINDEX = 'noindex, nofollow, noarchive';
export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': NOINDEX, ...extra },
  });
}
export const empty = (status) => new Response(null, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': NOINDEX } });
export async function body(request) {
  try { return await request.json(); } catch { return null; }
}
