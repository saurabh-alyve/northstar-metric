/* The date windows a dashboard asks the warehouse about, derived from the
   selected range and "today". The range can be any dates the user picks: nothing
   here assumes the warehouse holds data for it. */

import { addDays, addMonths, daysBetween, monthStart } from './dates';

export interface Range { from: string; to: string }

export interface Windows extends Range {
  prev_from: string;
  prev_to: string;
  mtd_from: string;
  mtd_to: string;
  lm_from: string;
  lm_to: string;
  /** The selected period, a year earlier (same calendar dates). */
  ly_from: string;
  ly_to: string;
  /** This month so far, a year earlier. */
  lymtd_from: string;
  lymtd_to: string;
}

/** The same calendar dates a year earlier. 29 Feb clamps to 28 Feb. */
export const yearAgo = (range: { from: string; to: string }): { from: string; to: string } => ({
  from: addMonths(range.from, -12),
  to: addMonths(range.to, -12),
});

export function windowsFor(range: Range, asOf: string): Windows {
  const n = daysBetween(range.from, range.to);
  const mtdFrom = monthStart(asOf);
  return {
    from: range.from,
    to: range.to,
    /* The period of equal length immediately before the selection. */
    prev_from: addDays(range.from, -n),
    prev_to: addDays(range.from, -1),
    mtd_from: mtdFrom,
    mtd_to: asOf,
    /* "Same days last month": 1st of last month to today's day-of-month. */
    lm_from: addMonths(mtdFrom, -1),
    lm_to: addMonths(asOf, -1),
    ly_from: yearAgo(range).from,
    ly_to: yearAgo(range).to,
    lymtd_from: addMonths(mtdFrom, -12),
    lymtd_to: addMonths(asOf, -12),
  };
}

const min = (...d: string[]): string => d.reduce((a, b) => (b < a ? b : a));
const max = (...d: string[]): string => d.reduce((a, b) => (b > a ? b : a));

/** The widest span the six-window query has to scan. */
export function scanAll(w: Windows): { scan_from: string; scan_to: string } {
  return {
    scan_from: min(w.from, w.prev_from, w.lm_from, w.ly_from, w.lymtd_from),
    scan_to: max(w.to, w.mtd_to),
  };
}

/** The trailing twelve months ending today, for the month-based charts. */
export function trailingYear(asOf: string): { scan_from: string; scan_to: string } {
  return { scan_from: addMonths(monthStart(asOf), -11), scan_to: asOf };
}
