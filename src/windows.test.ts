import { describe, expect, it } from 'vitest';
import { COMPARES, compareOf, scanAll, shiftRange, windowsFor } from './windows';

describe('comparison periods', () => {
  const range = { from: '2026-10-01', to: '2026-10-28' };

  it('moves the selected dates back by the chosen step', () => {
    expect(shiftRange(range, 'dod')).toEqual({ from: '2026-09-30', to: '2026-10-27' });
    expect(shiftRange(range, 'wow')).toEqual({ from: '2026-09-24', to: '2026-10-21' });
    expect(shiftRange(range, 'mom')).toEqual({ from: '2026-09-01', to: '2026-09-28' });
    expect(shiftRange(range, 'yoy')).toEqual({ from: '2025-10-01', to: '2025-10-28' });
  });

  it('clamps a month end to the shorter month, and 29 February to 28 February', () => {
    expect(shiftRange({ from: '2026-10-01', to: '2026-10-31' }, 'mom')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(shiftRange({ from: '2024-02-29', to: '2024-03-10' }, 'yoy')).toEqual({ from: '2023-02-28', to: '2023-03-10' });
  });

  it('feeds the chosen comparison into the windows, month over month by default', () => {
    expect(windowsFor(range).cmp_from).toBe('2026-09-01');
    const w = windowsFor(range, 'yoy');
    expect([w.cmp_from, w.cmp_to]).toEqual(['2025-10-01', '2025-10-28']);
  });

  it('scans back only as far as the comparison reaches', () => {
    expect(scanAll(windowsFor(range, 'yoy'))).toEqual({ scan_from: '2025-10-01', scan_to: '2026-10-28' });
    expect(scanAll(windowsFor(range, 'dod'))).toEqual({ scan_from: '2026-09-30', scan_to: '2026-10-28' });
  });

  it('offers exactly DoD, WoW, MoM and YoY', () => {
    expect(COMPARES.map((c) => c.short)).toEqual(['DoD', 'WoW', 'MoM', 'YoY']);
    expect(compareOf('wow').phrase).toBe('a week earlier');
  });
});
