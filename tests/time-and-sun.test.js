import { describe, it, expect } from 'vitest';
import { offsetMinutes, zonedToUtc, fmtTime, dayKey } from '../public/lib/time.js';
import { resolveAppearance, isDaylight } from '../public/lib/sun.js';
import { COLORS, ON_COLOR } from '../public/config/colors.js';
import { L, B } from './helpers.js';

describe('time zones', () => {
  it('UK clocks go forward on 28 Mar 2027', () => {
    expect(offsetMinutes(L(2027, 3, 28, 0, 30), 'Europe/London')).toBe(0);
    expect(offsetMinutes(new Date('2027-03-28T02:00:00Z'), 'Europe/London')).toBe(60);
    // 01:30 does not exist in London that day; it lands on 02:30 BST.
    expect(fmtTime(zonedToUtc(2027, 3, 28, 1, 30, 'Europe/London'), 'Europe/London')).toBe('02:30');
  });
  it('Brisbane has no daylight saving', () => {
    expect(offsetMinutes(B(2026, 12, 21, 12), 'Australia/Brisbane')).toBe(600);
    expect(offsetMinutes(B(2027, 6, 21, 12), 'Australia/Brisbane')).toBe(600);
  });
  it('the gap between London and Brisbane changes with UK time only', () => {
    const gap = (d) => (offsetMinutes(d, 'Australia/Brisbane') - offsetMinutes(d, 'Europe/London')) / 60;
    expect(gap(new Date('2027-01-15T12:00:00Z'))).toBe(10);
    expect(gap(new Date('2027-04-15T12:00:00Z'))).toBe(9);
  });
  it('day keys follow the local date', () => {
    expect(dayKey(new Date('2026-12-21T15:00:00Z'), 'Australia/Brisbane')).toBe('2026-12-22');
    expect(dayKey(new Date('2026-12-21T15:00:00Z'), 'Europe/London')).toBe('2026-12-21');
  });
});

describe('appearance Auto', () => {
  const lon = 'Europe/London', bne = 'Australia/Brisbane';
  it('London on 21 Dec 2026', () => {
    expect(resolveAppearance('auto', L(2026, 12, 21, 7), lon)).toBe('dark');
    expect(resolveAppearance('auto', L(2026, 12, 21, 12), lon)).toBe('light');
    expect(resolveAppearance('auto', L(2026, 12, 21, 16, 30), lon)).toBe('dark');
  });
  it('Brisbane on 21 Dec 2026', () => {
    expect(resolveAppearance('auto', B(2026, 12, 21, 4), bne)).toBe('dark');
    expect(resolveAppearance('auto', B(2026, 12, 21, 5, 30), bne)).toBe('light');
    expect(resolveAppearance('auto', B(2026, 12, 21, 18), bne)).toBe('light');
    expect(resolveAppearance('auto', B(2026, 12, 21, 19, 30), bne)).toBe('dark');
  });
  it('uses the phone location when given', () => {
    // Location in Brisbane while the phone is still on London time: Brisbane daylight decides.
    const t = new Date('2026-12-21T02:00:00Z'); // 12:00 in Brisbane, 02:00 in London
    expect(isDaylight(t, lon)).toBe(false);
    expect(isDaylight(t, lon, { lat: -27.47, lon: 153.03 })).toBe(true);
  });
  it('unknown zone: light from 06:00 to 18:00', () => {
    const tz = 'America/Chicago';
    expect(isDaylight(zonedToUtc(2026, 12, 21, 7, 0, tz), tz)).toBe(true);
    expect(isDaylight(zonedToUtc(2026, 12, 21, 19, 0, tz), tz)).toBe(false);
  });
  it('Light and Dark override Auto', () => {
    expect(resolveAppearance('light', L(2026, 12, 21, 23), lon)).toBe('light');
    expect(resolveAppearance('dark', L(2026, 12, 21, 12), lon)).toBe('dark');
  });
});

describe('colours', () => {
  it('are exactly right', () => {
    expect(COLORS).toEqual({ naim: '#34C759', annaliese: '#007AFF', joint: '#FF3B30' });
    expect(ON_COLOR).toEqual({ naim: '#000000', annaliese: '#FFFFFF', joint: '#FFFFFF' });
  });
});
