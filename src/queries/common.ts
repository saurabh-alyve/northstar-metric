/* Parameter specs and SQL fragments shared by every Northstar query.

   SQL rules, because the backend's validator rejects some forms (found live and
   recorded in Lighthouse's docs/vpr3-named-queries.md): never write `<=`, give
   every `<` and `>` spaces around it, and keep angle brackets out of comments.
   Windows use BETWEEN, which has none. `queries.test.ts` enforces all of it. */

import type { ParamSpec } from './types';

const date = (description: string): ParamSpec => ({ type: 'Date', required: true, description });
const list = (description: string): ParamSpec => ({ type: 'Array(String)', default: [], description });

/** The inclusive range a query scans. Narrower windows are applied with countIf. */
export const SCAN_PARAMS: Record<string, ParamSpec> = {
  scan_from: date('First day scanned (inclusive).'),
  scan_to: date('Last day scanned (inclusive).'),
};

/** The comparison windows the dimension query reports side by side: the selected
 *  period, the comparison period (the same dates a day, week, month or year
 *  earlier), this month so far, and the same days last month. */
export const WINDOW_PARAMS: Record<string, ParamSpec> = {
  ...SCAN_PARAMS,
  from: date('Selected period start.'),
  to: date('Selected period end.'),
  cmp_from: date('Comparison period start: the selected period moved back a day, week, month or year.'),
  cmp_to: date('Comparison period end.'),
  mtd_from: date('First day of the current month.'),
  mtd_to: date('Today.'),
  lm_from: date('First day of last month.'),
  lm_to: date('Same day-of-month last month as today.'),
};

export const GRAN_PARAM: ParamSpec = {
  type: 'String', default: 'week', enum: ['day', 'week', 'month'],
  description: 'Bucket size of the time series.',
};

export const ORDER_PARAM: ParamSpec = {
  type: 'String', default: 'gwp', enum: ['gwp', 'orders'],
  description: 'Which measure ranks the rows.',
};

export const filterParam = (what: string): ParamSpec =>
  list(`Only these ${what}. An empty list means all of them.`);

/** The first day of the Indian financial year (1 April) that contains date
 *  parameter `p`. The BI queries floor `created_at` at the current year's 1 April;
 *  a window floors at the 1 April of the year it starts in, which is the same
 *  floor for anything inside the current year. */
export const fyFloor = (p: string): string =>
  `if(toMonth({${p}:Date}) > 3, makeDate(toYear({${p}:Date}), 4, 1), makeDate(toYear({${p}:Date}) - 1, 4, 1))`;

/** `col` is inside the inclusive [a, b] window. */
export const win = (col: string, a: string, b: string): string =>
  `${col} BETWEEN {${a}:Date} AND {${b}:Date}`;

/** "this list is empty, or the column is in it". */
export const inList = (param: string, col: string): string =>
  `(length({${param}:Array(String)}) = 0 OR has({${param}:Array(String)}, ${col}))`;
