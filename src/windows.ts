/* The date windows a dashboard asks the warehouse about, derived from the
   selected range, the chosen comparison and "today". The range can be any dates
   the user picks: nothing here assumes the warehouse holds data for it. */

import { addDays, addMonths, monthStart } from './dates';

export interface Range { from: string; to: string }

/** How the selected period is compared: day, week, month or year over. */
export type CompareId = 'dod' | 'wow' | 'mom' | 'yoy';

export const COMPARES: { id: CompareId; short: string; name: string; phrase: string }[] = [
  { id: 'dod', short: 'DoD', name: 'Day over day', phrase: 'a day earlier' },
  { id: 'wow', short: 'WoW', name: 'Week over week', phrase: 'a week earlier' },
  { id: 'mom', short: 'MoM', name: 'Month over month', phrase: 'a month earlier' },
  { id: 'yoy', short: 'YoY', name: 'Year over year', phrase: 'a year earlier' },
];

export const compareOf = (id: CompareId) => COMPARES.find((c) => c.id === id) ?? COMPARES[2]!;

/** The selected period moved back by the comparison step: the same calendar dates
 *  a day, a week, a month or a year earlier. A month-end clamps to the shorter
 *  month, and 29 Feb to 28 Feb. */
export function shiftRange(range: Range, id: CompareId): Range {
  const back = (d: string): string =>
    id === 'dod' ? addDays(d, -1) : id === 'wow' ? addDays(d, -7) : addMonths(d, id === 'mom' ? -1 : -12);
  return { from: back(range.from), to: back(range.to) };
}

export interface Windows extends Range {
  /** The selected period, shifted back by the comparison step. */
  cmp_from: string;
  cmp_to: string;
  mtd_from: string;
  mtd_to: string;
  lm_from: string;
  lm_to: string;
}

export function windowsFor(range: Range, asOf: string, compare: CompareId = 'mom'): Windows {
  const mtdFrom = monthStart(asOf);
  const cmp = shiftRange(range, compare);
  return {
    from: range.from,
    to: range.to,
    cmp_from: cmp.from,
    cmp_to: cmp.to,
    mtd_from: mtdFrom,
    mtd_to: asOf,
    /* "Same days last month": 1st of last month to today's day-of-month. */
    lm_from: addMonths(mtdFrom, -1),
    lm_to: addMonths(asOf, -1),
  };
}

const min = (...d: string[]): string => d.reduce((a, b) => (b < a ? b : a));
const max = (...d: string[]): string => d.reduce((a, b) => (b > a ? b : a));

/** The widest span the four-window query has to scan. */
export function scanAll(w: Windows): { scan_from: string; scan_to: string } {
  return {
    scan_from: min(w.from, w.cmp_from, w.lm_from),
    scan_to: max(w.to, w.mtd_to),
  };
}

/** The trailing twelve months ending today, for the month-based charts. */
export function trailingYear(asOf: string): { scan_from: string; scan_to: string } {
  return { scan_from: addMonths(monthStart(asOf), -11), scan_to: asOf };
}
