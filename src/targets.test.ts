import { describe, expect, it } from 'vitest';
import { fyLabel, pacing } from './targets';

describe('fyLabel', () => {
  it('names the financial year a date falls in', () => {
    expect(fyLabel('2026-12-01')).toBe('2026-27');
    expect(fyLabel('2027-03-31')).toBe('2026-27');
    expect(fyLabel('2026-03-31')).toBe('2025-26');
  });
});

describe('pacing', () => {
  it('compares the year to date with a straight line to the target', () => {
    const p = pacing(365, 100, '2026-06-30');
    expect(p.daysLeft).toBe(365 - 91);
    expect(p.expected).toBeCloseTo(91);
    expect(p.pace).toBeCloseTo(100 / 91);
    expect(p.achieved).toBeCloseTo(100 / 365);
    expect(p.requiredPerDay).toBeCloseTo(265 / 274);
    expect(p.actualPerDay).toBeCloseTo(100 / 91);
  });

  it('needs nothing more once the target is met', () => {
    expect(pacing(100, 150, '2026-12-01').requiredPerDay).toBe(0);
  });
});
