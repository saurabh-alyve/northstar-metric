/* D2C: paid, invoiced customer orders by product category.

   Every query reads bi_layers.d2c_sales (nop = order number, date, category,
   revenue), narrowed to the scanned window. An order is a distinct nop: an order
   can span several rows (for example Alumni fee lines), so orders are counted with
   uniqExact and revenue is the sum of the rows. "Others" is never shown. */

import type { ParamSpec, QueryDef } from './types';
import { GRAN_PARAM, SCAN_PARAMS, WINDOW_PARAMS, filterParam, inList, win } from './common';

const BASE = `(SELECT s.nop AS nop,
                 s.date AS date,
                 s.category AS product_category,
                 s.revenue AS amount
          FROM bi_layers.d2c_sales AS s
          WHERE ${win('s.date', 'scan_from', 'scan_to')}) AS v`;

type Dim = 'categories';
const COLUMN: Record<Dim, string> = { categories: 'v.product_category' };
const NOUN: Record<Dim, string> = { categories: 'categories' };

/** The shared WHERE: "Others" is never shown, plus one list filter per dimension
 *  the query honours. A query that ranks a dimension leaves its own list out, so
 *  the ranking still offers alternatives to whatever is selected. */
const where = (dims: Dim[]): string =>
  ["v.product_category != 'Others'", ...dims.map((d) => inList(d, COLUMN[d]))].join('\n            AND ');

const filters = (dims: Dim[]): Record<string, ParamSpec> =>
  Object.fromEntries(dims.map((d) => [d, filterParam(NOUN[d])]));

const ALL: Dim[] = ['categories'];

const money = (expr: string) => `round(toFloat64(${expr}), 2)`;
/* A window is the dates it covers; the scan is widened to cover every window. */
const inWindow = (a: string, b: string) => win('v.date', a, b);
const windowed = (prefix: string, a: string, b: string) =>
  `uniqExactIf(v.nop, ${inWindow(a, b)}) AS ${prefix}_orders,
       ${money(`sumIf(v.amount, ${inWindow(a, b)})`)} AS ${prefix}_gwp`;

export const D2C_QUERIES: Record<string, QueryDef> = {
  northstar_d2c_quality: {
    description: 'Data notes for the selected window, ignoring filters: rows with no revenue and the categories they are in, and rows anywhere in the table with a placeholder (1970) or future date, and the latest date with any sale (freshness).',
    sql: `SELECT countIf(s.revenue IS NULL) AS no_revenue_rows,
       groupUniqArrayIf(5)(s.category, s.revenue IS NULL) AS no_revenue_categories,
       (SELECT count() FROM bi_layers.d2c_sales WHERE date = toDate(0) OR date > today()) AS bad_date_rows,
       (SELECT toString(max(date)) FROM bi_layers.d2c_sales WHERE NOT (date > today())) AS last_date
FROM bi_layers.d2c_sales AS s
WHERE s.date BETWEEN {from:Date} AND {to:Date}`,
    params: { from: WINDOW_PARAMS.from!, to: WINDOW_PARAMS.to! },
  },

  northstar_d2c_by_category: {
    description: 'D2C orders and revenue per product category over two windows at once: the selected period and the comparison period (the same dates a day, week, month or year earlier). KPIs, the category split, the comparison chart, the summary table and the takeaways all derive from this one query.',
    sql: `SELECT v.product_category AS name,
       ${windowed('cur', 'from', 'to')},
       ${windowed('cmp', 'cmp_from', 'cmp_to')}
FROM ${BASE}
WHERE ${where(ALL)}
GROUP BY name
ORDER BY cur_gwp DESC`,
    params: { ...WINDOW_PARAMS, ...filters(ALL) },
  },

  northstar_d2c_trend: {
    description: 'D2C orders and revenue over time, bucketed by day, week (Monday start) or month. Called once for the selected period and once for the comparison period to draw the comparison line.',
    sql: `SELECT multiIf({gran:String} = 'day', toString(v.date),
               {gran:String} = 'week', toString(toStartOfWeek(v.date, 1)),
               toString(toStartOfMonth(v.date))) AS bucket,
       uniqExact(v.nop) AS orders,
       ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE ${where(ALL)}
GROUP BY bucket
ORDER BY bucket`,
    params: { ...SCAN_PARAMS, gran: GRAN_PARAM, ...filters(ALL) },
  },

  northstar_d2c_monthly: {
    description: 'D2C orders and revenue per month and category, for the month-by-month chart and the category-by-month heatmap. Scan the trailing twelve months.',
    sql: `SELECT toString(toStartOfMonth(v.date)) AS month,
       v.product_category AS name,
       uniqExact(v.nop) AS orders,
       ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE ${where(ALL)}
GROUP BY month, name
ORDER BY month, name`,
    params: { ...SCAN_PARAMS, ...filters(ALL) },
  },

  northstar_d2c_dow: {
    description: 'D2C orders and revenue per weekday (1 = Monday) over the scanned window; the caller divides by the number of such weekdays to get a per-day average.',
    sql: `SELECT toDayOfWeek(v.date, 1) AS dow,
       uniqExact(v.nop) AS orders,
       ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE ${where(ALL)}
GROUP BY dow
ORDER BY dow`,
    params: { ...SCAN_PARAMS, ...filters(ALL) },
  },
};
