import { describe, expect, it } from 'vitest';
import { scanAll, windowsFor, yearAgo } from './windows';

describe('year-on-year windows', () => {
  it('moves the selected period back one calendar year', () => {
    expect(yearAgo({ from: '2026-04-01', to: '2026-10-28' })).toEqual({ from: '2025-04-01', to: '2025-10-28' });
  });

  it('clamps 29 February to 28 February in the year before a leap year', () => {
    expect(yearAgo({ from: '2024-02-29', to: '2024-03-10' })).toEqual({ from: '2023-02-28', to: '2023-03-10' });
  });

  it('adds the year-ago selection and the year-ago month so far', () => {
    const w = windowsFor({ from: '2026-04-01', to: '2026-10-28' }, '2026-10-28');
    expect([w.ly_from, w.ly_to]).toEqual(['2025-04-01', '2025-10-28']);
    expect([w.lymtd_from, w.lymtd_to]).toEqual(['2025-10-01', '2025-10-28']);
  });

  it('scans back far enough to reach the year-ago windows', () => {
    const w = windowsFor({ from: '2026-10-01', to: '2026-10-28' }, '2026-10-28');
    expect(scanAll(w)).toEqual({ scan_from: '2025-10-01', scan_to: '2026-10-28' });
  });
});
