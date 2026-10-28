/* Alliances: policies sold through partner channels.

   The base relation is the nine-source union in alliance-union.ts (Neo dealer
   proposals, ID Careflex / SSP, Muthoot, Alyve-user Neo, Chola, LIC HFL, MRIBS,
   Bajaj Electronics, Vastu), narrowed to the scanned window. A policy is a row of
   that union; premium is its `price`. Channel names missing from the mapping show
   as "(unmapped)". */

import type { ParamSpec, QueryDef } from './types';
import { GRAN_PARAM, SCAN_PARAMS, WINDOW_PARAMS, filterParam, inList, win } from './common';
import { ALLIANCE_UNION } from './alliance-union';

const BASE = `(SELECT u.purchase_date AS purchase_date,
                 coalesce(nullIf(u.channel, ''), '(unmapped)') AS channel,
                 u.price AS price,
                 u.floor_date AS floor_date
          FROM ${ALLIANCE_UNION} AS u
          WHERE ${win('u.purchase_date', 'scan_from', 'scan_to')}
            AND greaterOrEquals(u.floor_date, {scan_from:Date})) AS v`;

const filters: Record<string, ParamSpec> = { channels: filterParam('channels') };
const where = inList('channels', 'v.channel');

const money = (expr: string) => `round(toFloat64(${expr}), 2)`;
/* A window reproduces the BI query's floor for its own start date: a policy
   counts if it is dated inside the window and its floor_date is not before the
   window's first day. The scan is widened to cover every window, so the floor
   has to be applied per window, not once. */
const inWindow = (a: string, b: string) =>
  `${win('v.purchase_date', a, b)} AND greaterOrEquals(v.floor_date, {${a}:Date})`;
const windowed = (prefix: string, a: string, b: string) =>
  `countIf(${inWindow(a, b)}) AS ${prefix}_orders,
       ${money(`sumIf(v.price, ${inWindow(a, b)})`)} AS ${prefix}_gwp`;

export const ALLIANCE_QUERIES: Record<string, QueryDef> = {
  northstar_alliances_by_channel: {
    description: 'Alliance policies (orders) and premium (gwp) per channel over six windows at once: selected period, the period before it, this month so far, the same days last month, and the selected period and this month so far a year earlier. KPIs, the channel ranking, the month comparison, the volume-vs-ticket map, the summary table and the takeaways all derive from it.',
    sql: `SELECT v.channel AS name,
       ${windowed('cur', 'from', 'to')},
       ${windowed('prev', 'prev_from', 'prev_to')},
       ${windowed('mtd', 'mtd_from', 'mtd_to')},
       ${windowed('lmtd', 'lm_from', 'lm_to')},
       ${windowed('ly', 'ly_from', 'ly_to')},
       ${windowed('lymtd', 'lymtd_from', 'lymtd_to')}
FROM ${BASE}
WHERE ${where}
GROUP BY name
ORDER BY cur_gwp DESC
LIMIT 1000`,
    params: { ...WINDOW_PARAMS, ...filters },
  },

  northstar_alliances_trend: {
    description: 'Alliance policies and premium over time, bucketed by day, week (Monday start) or month. Called once for the selected period and once for the period before it.',
    sql: `SELECT multiIf({gran:String} = 'day', toString(v.purchase_date),
               {gran:String} = 'week', toString(toStartOfWeek(v.purchase_date, 1)),
               toString(toStartOfMonth(v.purchase_date))) AS bucket,
       count() AS orders,
       ${money('sum(v.price)')} AS gwp
FROM ${BASE}
WHERE ${where}
GROUP BY bucket
ORDER BY bucket`,
    params: { ...SCAN_PARAMS, gran: GRAN_PARAM, ...filters },
  },

  northstar_alliances_monthly: {
    description: 'Alliance policies and premium per month and channel over the trailing twelve months, for the month-by-month chart, the channel-by-month heatmap and the active-channels chart.',
    sql: `SELECT toString(toStartOfMonth(v.purchase_date)) AS month,
       v.channel AS name,
       count() AS orders,
       ${money('sum(v.price)')} AS gwp
FROM ${BASE}
WHERE ${where}
GROUP BY month, name
ORDER BY month, name
LIMIT 1000`,
    params: { ...SCAN_PARAMS, ...filters },
  },

  northstar_alliances_dow: {
    description: 'Alliance policies and premium per weekday (1 = Monday) over the scanned window.',
    sql: `SELECT toDayOfWeek(v.purchase_date, 1) AS dow,
       count() AS orders,
       ${money('sum(v.price)')} AS gwp
FROM ${BASE}
WHERE ${where}
GROUP BY dow
ORDER BY dow`,
    params: { ...SCAN_PARAMS, ...filters },
  },

  northstar_alliances_options_channels: {
    description: 'Every alliance channel with premium over the scanned window, to populate and rank the Channel filter.',
    sql: `SELECT v.channel AS name, ${money('sum(v.price)')} AS gwp
FROM ${BASE}
GROUP BY name
ORDER BY gwp DESC
LIMIT 1000`,
    params: { ...SCAN_PARAMS },
  },
};
