/* D2C: paid, invoiced customer orders by product category.

   One base relation backs every query so they all agree on what an order is. It
   is the "Sales Performance" BI query: the same status / payment / internal-
   community exclusions and the same category mapping, with the hardcoded
   created_at floor turned into the financial-year start of {scan_from} and the date window into
   {scan_from}/{scan_to}, so totals match the BI chart for the same dates. The community-attribute join filters its
   right side before joining; that is the same result as filtering in the ON
   clause and much cheaper on the 70M-row attribute table. Voluntary plans, which
   the shared query leaves in whatever category their product falls into (or in
   Others), are their own category here: any order whose product or program name
   contains "voluntary". */

import type { ParamSpec, QueryDef } from './types';
import { GRAN_PARAM, ORDER_PARAM, SCAN_PARAMS, WINDOW_PARAMS, filterParam, fyFloor, inList, win } from './common';

const CATEGORY = `CASE
    WHEN lower(p.product_name) LIKE '%voluntary%' OR lower(c.community_name) LIKE '%voluntary%' THEN 'Voluntary'
    WHEN pa.attribute_value IN ('diagnostic1', 'diagnostic') THEN (CASE WHEN (lower(o.invoice_description) LIKE '%centre%' OR lower(o.invoice_description) LIKE '%home%') THEN 'At Home / At Centre' ELSE 'AHC' END)
    WHEN pa.attribute_value = 'medicine' THEN 'Medicine'
    WHEN pa.attribute_value IN ('ondc', 'store') THEN 'Alyve Store'
    WHEN pa.attribute_value = 'medicine' OR p.product_name = 'Tata 1mg Pharmacy' THEN 'Medicine'
    WHEN p.product_name IN ('CultPass Elite') THEN 'Cult'
    WHEN p.product_name IN ('Cult Pro+OnePass') THEN 'Cult Pro+One Pass'
    WHEN p.product_name = 'Eye wear' THEN 'Lenskart'
    WHEN p.product_name = 'Gym Pass' THEN 'Fitpass'
    WHEN pa.attribute_value = 'wellness' AND p.product_name != 'Gym Pass' THEN 'Wellness'
    WHEN p.product_name = 'Cult Fit (52 sessions)' OR o.invoice_description = 'Silver Health Wallet' THEN 'KLI'
    ELSE 'Others'
  END`;

/* An order is one distinct combination of the original BI query's columns
   (order, date, category, prices, amount, wallet cover, community). The product
   name is not one of them, so it rides along as min(): the row count and every
   total stay exactly the BI query's, while product filters and rankings still
   have a product to work with. Putting product_name inside a DISTINCT instead
   would split orders the BI query counts once. */
const BASE = `(SELECT t.sale_order_id AS sale_order_id,
                 t.date AS date,
                 t.product_category AS product_category,
                 t.actual_price AS actual_price,
                 t.community_benefit_price AS community_benefit_price,
                 t.amount AS amount,
                 t.health_wallet_cover AS health_wallet_cover,
                 t.community_name AS community_name,
                 min(t.product_name) AS product_name,
                 max(t.created_at) AS created_at
          FROM (SELECT o.sale_order_id AS sale_order_id,
                       o.date AS date,
                       ${CATEGORY} AS product_category,
                       coalesce(nullIf(p.product_name, ''), '-') AS product_name,
                       o.actual_price AS actual_price,
                       o.community_benefit_price AS community_benefit_price,
                       o.amount AS amount,
                       o.health_wallet_cover AS health_wallet_cover,
                       coalesce(nullIf(c.community_name, ''), '-') AS community_name,
                       o.created_at AS created_at
                FROM replicadb_orders o
                LEFT JOIN replicadb_products p ON o.product_id = p.id
                LEFT JOIN replicadb_product_attributes pa ON o.product_id = pa.product_id AND pa.attribute_key = 'product_group'
                LEFT JOIN (SELECT order_id, attribute_value FROM replicadb_order_attributes WHERE attribute_key = 'order_community_id') cm ON o.sale_order_id = cm.order_id
                LEFT JOIN replicadb_communities c ON cm.attribute_value = CAST(c.id AS CHAR)
                WHERE o.status = '1'
                  AND o.customer_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (814, 62))
                  AND o.payment_status = '1'
                  AND o.invoice_id IS NOT NULL
                  AND o.payment_id IS NOT NULL
                  AND greaterOrEquals(o.created_at, ${fyFloor('scan_from')})
                  AND ${win('o.date', 'scan_from', 'scan_to')}) AS t
          GROUP BY t.sale_order_id, t.date, t.product_category, t.actual_price, t.community_benefit_price, t.amount, t.health_wallet_cover, t.community_name) AS v`;

type Dim = 'categories' | 'communities' | 'products';
const COLUMN: Record<Dim, string> = {
  categories: 'v.product_category',
  communities: 'v.community_name',
  products: 'v.product_name',
};
const NOUN: Record<Dim, string> = { categories: 'categories', communities: 'programs', products: 'products' };

/** The shared WHERE: "Others" is never shown, plus one list filter per dimension
 *  the query honours. A query that ranks a dimension leaves its own list out, so
 *  the ranking still offers alternatives to whatever is selected. */
const where = (dims: Dim[]): string =>
  ["v.product_category != 'Others'", ...dims.map((d) => inList(d, COLUMN[d]))].join('\n            AND ');

const filters = (dims: Dim[]): Record<string, ParamSpec> =>
  Object.fromEntries(dims.map((d) => [d, filterParam(NOUN[d])]));

const ALL: Dim[] = ['categories', 'communities', 'products'];

const money = (expr: string) => `round(toFloat64(${expr}), 2)`;
/* A window reproduces the BI query's created_at floor, which is 1 April of the
   current financial year. The scan is widened to cover every window, so the
   floor is applied per window, at 1 April of the year the window starts in: an
   order counts if it is dated inside the window and was created on or after that
   (the latest creation among rows collapsed into one order, since the BI query
   floors rows before it deduplicates). */
const inWindow = (a: string, b: string) =>
  `${win('v.date', a, b)} AND greaterOrEquals(v.created_at, ${fyFloor(a)})`;
const windowed = (prefix: string, a: string, b: string) =>
  `countIf(${inWindow(a, b)}) AS ${prefix}_orders,
       ${money(`sumIf(v.amount, ${inWindow(a, b)})`)} AS ${prefix}_gwp`;

/** Top rows of one dimension, with the category contributing most to each. */
const ranked = (col: string, nounDims: Dim[]): string => `SELECT name,
       sum(c_orders) AS orders,
       round(sum(c_gwp), 2) AS gwp,
       argMax(category, c_gwp) AS top_category
FROM (SELECT ${col} AS name, v.product_category AS category, count() AS c_orders, toFloat64(sum(v.amount)) AS c_gwp
      FROM ${BASE}
      WHERE ${where(nounDims)}
        AND ${win('v.date', 'from', 'to')}
      GROUP BY name, category)
GROUP BY name
ORDER BY if({order_by:String} = 'orders', toFloat64(orders), gwp) DESC
LIMIT 100`;

export const D2C_QUERIES: Record<string, QueryDef> = {
  northstar_d2c_by_category: {
    description: 'D2C orders and revenue per product category over four windows at once: the selected period, the comparison period (the same dates a day, week, month or year earlier), this month so far, and the same days last month. KPIs, the category split, the month comparison, the summary table and the takeaways all derive from this one query.',
    sql: `SELECT v.product_category AS name,
       ${windowed('cur', 'from', 'to')},
       ${windowed('cmp', 'cmp_from', 'cmp_to')},
       ${windowed('mtd', 'mtd_from', 'mtd_to')},
       ${windowed('lmtd', 'lm_from', 'lm_to')}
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
       count() AS orders,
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
       count() AS orders,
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
       count() AS orders,
       ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE ${where(ALL)}
GROUP BY dow
ORDER BY dow`,
    params: { ...SCAN_PARAMS, ...filters(ALL) },
  },

  northstar_d2c_top_programs: {
    description: 'Top D2C programs (customer communities) in the window, with the category contributing most to each. Honours the category and product filters but not the program filter, so the list still offers alternatives to whatever is selected.',
    sql: ranked('v.community_name', ['categories', 'products']).replace('{from:Date}', '{scan_from:Date}').replace('{to:Date}', '{scan_to:Date}'),
    params: { ...SCAN_PARAMS, order_by: ORDER_PARAM, ...filters(['categories', 'products']) },
  },

  northstar_d2c_top_products: {
    description: 'Top D2C products in the window, with the category each belongs to. Honours the category and program filters but not the product filter.',
    sql: ranked('v.product_name', ['categories', 'communities']).replace('{from:Date}', '{scan_from:Date}').replace('{to:Date}', '{scan_to:Date}'),
    params: { ...SCAN_PARAMS, order_by: ORDER_PARAM, ...filters(['categories', 'communities']) },
  },

  northstar_d2c_options_programs: {
    description: 'Every D2C program with revenue over the scanned window, to populate and rank the Program filter.',
    sql: `SELECT v.community_name AS name, ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE v.product_category != 'Others'
GROUP BY name
ORDER BY gwp DESC
LIMIT 1000`,
    params: { ...SCAN_PARAMS },
  },

  northstar_d2c_options_products: {
    description: 'Every D2C product with revenue over the scanned window, to populate and rank the Product filter.',
    sql: `SELECT v.product_name AS name, ${money('sum(v.amount)')} AS gwp
FROM ${BASE}
WHERE v.product_category != 'Others'
GROUP BY name
ORDER BY gwp DESC
LIMIT 1000`,
    params: { ...SCAN_PARAMS },
  },
};
