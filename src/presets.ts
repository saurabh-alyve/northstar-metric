import { addDays, addMonths, fyStart, monthStart } from './dates';
import type { Range } from './windows';

export const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'mtd', label: 'This month' },
  { id: 'lm', label: 'Last month' },
  { id: 'fy', label: 'This FY' },
  { id: 'lfy', label: 'Last FY' },
] as const;

export type PresetId = (typeof PRESETS)[number]['id'];

/** A preset's dates, counted back from `asOf` (today). */
export function presetRange(id: PresetId, asOf: string): Range {
  switch (id) {
    case 'today': return { from: asOf, to: asOf };
    case '7d': return { from: addDays(asOf, -6), to: asOf };
    case '30d': return { from: addDays(asOf, -29), to: asOf };
    case 'mtd': return { from: monthStart(asOf), to: asOf };
    case 'lm': return { from: addMonths(monthStart(asOf), -1), to: addDays(monthStart(asOf), -1) };
    case 'fy': return { from: fyStart(asOf), to: asOf };
    case 'lfy': return { from: addMonths(fyStart(asOf), -12), to: addDays(fyStart(asOf), -1) };
  }
}
