import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, fyStart, monthStart, monthsBetween, weekStart } from './dates';
import { scanAll, trailingYear, windowsFor } from './windows';

describe('dates', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('clamps the day when adding months', () => {
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(addMonths('2026-10-23', -1)).toBe('2026-09-23');
  });

  it('counts days inclusively', () => {
    expect(daysBetween('2026-04-01', '2026-04-01')).toBe(1);
    expect(daysBetween('2026-04-01', '2026-04-30')).toBe(30);
  });

  it('finds the Monday of a week and the start of the Indian financial year', () => {
    expect(weekStart('2026-10-23')).toBe('2026-10-19');
    expect(weekStart('2026-10-19')).toBe('2026-10-19');
    expect(fyStart('2026-10-23')).toBe('2026-04-01');
    expect(fyStart('2027-02-10')).toBe('2026-04-01');
  });

  it('lists the months between two dates', () => {
    expect(monthsBetween('2025-11-15', '2026-02-02')).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01']);
    expect(monthStart('2026-10-23')).toBe('2026-10-01');
  });
});

describe('windows', () => {
  const w = windowsFor({ from: '2026-04-01', to: '2026-04-30' }, '2026-10-23');

  it('puts the previous period immediately before the selection, same length', () => {
    expect(w.prev_to).toBe('2026-03-31');
    expect(daysBetween(w.prev_from, w.prev_to)).toBe(30);
  });

  it('compares this month so far with the same days last month', () => {
    expect(w.mtd_from).toBe('2026-10-01');
    expect(w.mtd_to).toBe('2026-10-23');
    expect(w.lm_from).toBe('2026-09-01');
    expect(w.lm_to).toBe('2026-09-23');
  });

  it('scans the widest span the six windows need, back to the year-ago selection', () => {
    expect(scanAll(w)).toEqual({ scan_from: '2025-04-01', scan_to: '2026-10-23' });
  });

  it('accepts a range with no data anywhere near it', () => {
    const old = windowsFor({ from: '1999-01-01', to: '1999-12-31' }, '2026-10-23');
    expect(old.prev_from).toBe('1998-01-01');
    expect(scanAll(old).scan_to).toBe('2026-10-23');
  });

  it('covers twelve whole months for the month-based charts', () => {
    expect(trailingYear('2026-10-23')).toEqual({ scan_from: '2025-11-01', scan_to: '2026-10-23' });
  });
});
