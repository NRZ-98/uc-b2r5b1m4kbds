// Small UI helpers: escaping, icons, segmented controls, sheets, toasts.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// SF Symbols-style outline icons (drawn here, no icon font or outside files).
const P = {
  dashboard: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  todo: '<circle cx="6" cy="7" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="6" cy="17" r="1.6"/><path d="M10.5 7H20M10.5 12H20M10.5 17H20"/>',
  reminders: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4.5l3 2M5 4.5 3 6.5M19 4.5l2 2"/>',
  notes: '<rect x="4.5" y="3.5" width="15" height="17" rx="3"/><path d="M8 8.5h8M8 12.5h8M8 16.5h5"/>',
  gear: '<circle cx="12" cy="12" r="7.6" stroke-width="3.2" stroke-dasharray="2.6 3.37"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  pin: '<path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5zM12 13v7.5"/>',
  repeat: '<path d="M4 11V9a3 3 0 0 1 3-3h12l-3-3M20 13v2a3 3 0 0 1-3 3H5l3 3"/>',
  plane: '<path d="M21 14.5v-1.8l-7.5-4.6V3.5a1.5 1.5 0 0 0-3 0v4.6L3 12.7v1.8l7.5-2.3v4.6l-2 1.5V20l3.5-1 3.5 1v-1.7l-2-1.5v-4.6z"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
};
export function icon(name, extra = '') {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${P[name] || ''}</svg>`;
}

/** Segmented control. options: [[value, label]] */
export function seg(name, options, current, extra = '') {
  return `<div class="seg" role="group" data-seg="${esc(name)}" ${extra}>${options.map(([v, l]) =>
    `<button type="button" data-value="${esc(v)}" aria-pressed="${String(v) === String(current)}">${esc(l)}</button>`).join('')}</div>`;
}

/** Wire every segmented control inside root: onChange(name, value). */
export function wireSegs(root, onChange) {
  root.querySelectorAll('[data-seg]').forEach((g) => {
    g.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-value]');
      if (!b) return;
      g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange(g.dataset.seg, b.dataset.value);
    });
  });
}

export function segValue(root, name) {
  const b = root.querySelector(`[data-seg="${name}"] button[aria-pressed=true]`);
  return b ? b.dataset.value : null;
}

let sheetCloser = null;
/** Open a bottom sheet. Returns the sheet element. */
export function openSheet({ title, left = 'Cancel', right = '', html, onRight, onClose }) {
  closeSheet();
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-back" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grab"></div>
      <div class="sheet-head"><button type="button" class="link" data-close style="justify-self:start">${esc(left)}</button><h3>${esc(title)}</h3>${right ? `<button type="button" class="link right" data-right>${esc(right)}</button>` : '<span></span>'}</div>
      <div class="wrap sheet-body">${html}</div>
    </section>`;
  const sheet = root.querySelector('.sheet');
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeSheet()));
  const r = root.querySelector('[data-right]');
  if (r && onRight) r.addEventListener('click', () => onRight(sheet));
  sheetCloser = onClose || null;
  document.body.style.overflow = 'hidden';
  setTimeout(() => (sheet.querySelector('input[autofocus]') || sheet).focus?.(), 50);
  return sheet;
}
export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (root && root.innerHTML) {
    root.innerHTML = '';
    document.body.style.overflow = '';
    const c = sheetCloser; sheetCloser = null;
    if (c) c();
  }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export function toast(text, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export function switchEl(name, on, label = '') {
  return `<button type="button" class="switch" role="switch" aria-checked="${!!on}" data-switch="${esc(name)}" aria-label="${esc(label)}"></button>`;
}
