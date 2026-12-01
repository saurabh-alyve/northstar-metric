/* The date windows a dashboard asks the warehouse about, derived from the
   selected range, the chosen comparison and "today". The range can be any dates
   the user picks: nothing here assumes the warehouse holds data for it. */

import { addDays, addMonths, monthStart } from './dates';

export interface Range { from: string; to: string }

/** How the selected period is compared: day, week, month or year over. */
export type CompareId = 'dod' | 'wow' | 'mom' | 'yoy';

export interface Compare {
  id: CompareId;
  short: string;
  name: string;
  /** The selected dates, moved back: "a month earlier". */
  phrase: string;
}

export const COMPARES: Compare[] = [
  { id: 'dod', short: 'DoD', name: 'Day over day', phrase: 'a day earlier' },
  { id: 'wow', short: 'WoW', name: 'Week over week', phrase: 'a week earlier' },
  { id: 'mom', short: 'MoM', name: 'Month over month', phrase: 'a month earlier' },
  { id: 'yoy', short: 'YoY', name: 'Year over year', phrase: 'a year earlier' },
];

export const compareOf = (id: CompareId): Compare => COMPARES.find((c) => c.id === id) ?? COMPARES[2]!;

/** The period the selection is compared with: the same start date, with the end
 *  date moved back a day, a week, a month or a year (a month-end clamps to the
 *  shorter month, 29 Feb to 28 Feb). So "this FY" on 27 Nov against a month
 *  earlier is 1 Apr to 27 Oct. When that would end before the start (a short
 *  range such as one day, or month to date), both ends move back instead, so the
 *  window keeps its length. */
export function shiftRange(range: Range, id: CompareId): Range {
  const back = (d: string): string =>
    id === 'dod' ? addDays(d, -1) : id === 'wow' ? addDays(d, -7) : addMonths(d, id === 'mom' ? -1 : -12);
  const to = back(range.to);
  return to >= range.from ? { from: range.from, to } : { from: back(range.from), to };
}

export interface Windows extends Range {
  /** The selected period, shifted back by the comparison step. */
  cmp_from: string;
  cmp_to: string;
}

export function windowsFor(range: Range, compare: CompareId = 'mom'): Windows {
  const cmp = shiftRange(range, compare);
  return {
    from: range.from,
    to: range.to,
    cmp_from: cmp.from,
    cmp_to: cmp.to,
  };
}

const min = (...d: string[]): string => d.reduce((a, b) => (b < a ? b : a));
const max = (...d: string[]): string => d.reduce((a, b) => (b > a ? b : a));

/** The span the two-window query has to scan: the selection and its comparison. */
export function scanAll(w: Windows): { scan_from: string; scan_to: string } {
  return {
    scan_from: min(w.from, w.cmp_from),
    scan_to: max(w.to, w.cmp_to),
  };
}

/** The trailing twelve months ending today, for the month-based charts. */
export function trailingYear(asOf: string): { scan_from: string; scan_to: string } {
  return { scan_from: addMonths(monthStart(asOf), -11), scan_to: asOf };
}
