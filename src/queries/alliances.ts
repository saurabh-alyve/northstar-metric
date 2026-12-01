/* Alliances: policies sold through partner channels.

   The base relation is bi_layers.alliances_sales (alliance-union.ts), narrowed to
   the scanned window. A policy is a row of it; premium is its `price`. Channel
   names that are missing show as "(unmapped)". */

import type { ParamSpec, QueryDef } from './types';
import { GRAN_PARAM, SCAN_PARAMS, WINDOW_PARAMS, filterParam, inList, win } from './common';
import { ALLIANCE_UNION, policiesIn } from './alliance-union';

const BASE = `(SELECT u.purchase_date AS purchase_date,
                 coalesce(nullIf(u.channel, ''), '(unmapped)') AS channel,
                 u.price AS price
          FROM ${policiesIn('scan_from', 'scan_to')} AS u) AS v`;

const filters: Record<string, ParamSpec> = { channels: filterParam('channels') };
const where = inList('channels', 'v.channel');

const money = (expr: string) => `round(toFloat64(${expr}), 2)`;
/* A window is the dates it covers; the scan is widened to cover every window. */
const inWindow = (a: string, b: string) => win('v.purchase_date', a, b);
const windowed = (prefix: string, a: string, b: string) =>
  `countIf(${inWindow(a, b)}) AS ${prefix}_orders,
       ${money(`sumIf(v.price, ${inWindow(a, b)})`)} AS ${prefix}_gwp`;

/* "For the day" and freshness read the last 31 days only, so they stay cheap. */
const FTD_BASE = `(SELECT u.purchase_date AS purchase_date,
                 coalesce(nullIf(u.channel, ''), '(unmapped)') AS channel,
                 u.price AS price
          FROM ${policiesIn('window_from', 'day')} AS u) AS v`;
const ftdCols = (prefix: string, day: string): string =>
  `countIf(v.purchase_date = ${day} AND ${where}) AS ${prefix}_orders,
       ${money(`sumIf(v.price, v.purchase_date = ${day} AND ${where})`)} AS ${prefix}_gwp`;

export const ALLIANCE_QUERIES: Record<string, QueryDef> = {
  northstar_alliances_quality: {
    description: 'Data notes for the selected window, ignoring filters: policies with no channel, policies with no policy id, extra rows the policy count leaves out, and rows anywhere in the table with a placeholder (1970) or future date, and the latest date with any sale (freshness).',
    sql: `SELECT countIf(s.channel IS NULL OR s.channel = '') AS unmapped_rows,
       round(toFloat64(sumIf(s.price, s.channel IS NULL OR s.channel = '')), 2) AS unmapped_gwp,
       countIf(s.policy_id IS NULL) AS no_id_rows,
       round(toFloat64(sumIf(s.price, s.policy_id IS NULL)), 2) AS no_id_gwp,
       groupUniqArrayIf(5)(coalesce(s.channel, ''), s.policy_id IS NULL) AS no_id_channels,
       countIf(s.policy_id IS NOT NULL) - uniqExactIf(tuple(coalesce(s.channel, ''), s.policy_id), s.policy_id IS NOT NULL) AS extra_rows,
       (SELECT count() FROM ${ALLIANCE_UNION} WHERE purchase_date = toDate(0) OR purchase_date > today()) AS bad_date_rows,
       (SELECT toString(max(purchase_date)) FROM ${ALLIANCE_UNION} WHERE NOT (purchase_date > today())) AS last_date
FROM ${ALLIANCE_UNION} AS s
WHERE s.purchase_date BETWEEN {from:Date} AND {to:Date}`,
    params: { from: WINDOW_PARAMS.from!, to: WINDOW_PARAMS.to! },
  },

  northstar_alliances_ftd: {
    description: 'Alliance policies and premium for one day (today, so far), the day before it (the last complete day, shown as for the day, FTD) and the same weekday a week before that, honouring the channel filter, plus the latest purchase date in the data (freshness). Reads only the 31 days up to the day.',
    sql: `SELECT ${ftdCols('day', '{day:Date}')},
       ${ftdCols('prev', 'subtractDays({day:Date}, 1)')},
       ${ftdCols('wk', 'subtractDays({day:Date}, 8)')},
       toString(max(v.purchase_date)) AS last_date
FROM ${FTD_BASE}`,
    params: { day: { type: 'Date', required: true, description: 'The day to report (today).' }, window_from: { type: 'Date', required: true, description: 'Start of the 31-day window: the day minus 30 days.' }, ...filters },
  },

  northstar_alliances_by_channel: {
    description: 'Alliance policies (orders) and premium (gwp) per channel over two windows at once: the selected period and the comparison period (the same dates a day, week, month or year earlier). KPIs, the channel ranking, the month comparison, the volume-vs-ticket map, the summary table and the takeaways all derive from it.',
    sql: `SELECT v.channel AS name,
       ${windowed('cur', 'from', 'to')},
       ${windowed('cmp', 'cmp_from', 'cmp_to')}
FROM ${BASE}
WHERE ${where}
GROUP BY name
ORDER BY cur_gwp DESC
LIMIT 1000`,
    params: { ...WINDOW_PARAMS, ...filters },
  },

  northstar_alliances_trend: {
    description: 'Alliance policies and premium over time, bucketed by day, week (Monday start) or month. Called once for the selected period and once for the comparison period.',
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
