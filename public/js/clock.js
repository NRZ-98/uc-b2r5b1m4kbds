// Analogue clock widget (SVG), ticking with real time in a given zone.
import { parts } from '../lib/time.js';

export function analogue(tz, size = 112) {
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const major = i % 5 === 0;
    const a = (i / 60) * Math.PI * 2;
    const r1 = major ? 40 : 43, r2 = 46;
    const x1 = 50 + r1 * Math.sin(a), y1 = 50 - r1 * Math.cos(a), x2 = 50 + r2 * Math.sin(a), y2 = 50 - r2 * Math.cos(a);
    return `<line class="tick${major ? '' : ' minor'}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke-width="${major ? 2 : 0.8}"/>`;
  }).join('');
  return `<svg class="analogue" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Analogue clock" data-clock="${tz}">
    <circle class="face" cx="50" cy="50" r="49"/>${ticks}
    <line class="hand" data-h x1="50" y1="54" x2="50" y2="27" stroke-width="3.6"/>
    <line class="hand" data-m x1="50" y1="56" x2="50" y2="12" stroke-width="2.6"/>
    <line class="hand sec" data-s x1="50" y1="60" x2="50" y2="9" stroke-width="1"/>
    <circle class="pin" cx="50" cy="50" r="2.4"/></svg>`;
}

const pad = (n) => String(n).padStart(2, '0');

/** Move every clock hand and digital time on the page to now. */
export function tickClocks(now = new Date()) {
  document.querySelectorAll('[data-clock]').forEach((svg) => {
    const p = parts(now, svg.dataset.clock);
    const s = p.s, m = p.mi + s / 60, h = (p.h % 12) + m / 60;
    svg.querySelector('[data-h]').setAttribute('transform', `rotate(${h * 30} 50 50)`);
    svg.querySelector('[data-m]').setAttribute('transform', `rotate(${m * 6} 50 50)`);
    svg.querySelector('[data-s]').setAttribute('transform', `rotate(${s * 6} 50 50)`);
  });
  document.querySelectorAll('[data-digital]').forEach((el) => {
    const p = parts(now, el.dataset.digital);
    const t = `${pad(p.h)}:${pad(p.mi)}`;
    if (el.textContent !== t) el.textContent = t;
  });
}
