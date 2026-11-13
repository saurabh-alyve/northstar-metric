/* D2C: paid, invoiced customer orders by product category.

   One base relation backs every query so they all agree on what an order is. It
   is the "Sales Performance" BI query: four sources unioned into one row per
   order or policy (Bajaj HPR / MHCP policies, Voluntary Flex, Alumni Program and
   the D2C product categories, with "Others" left out), each with the BI query's
   own status / payment / internal-community exclusions. The BI query's date
   arithmetic (today, this month, last month, YTD) is replaced by the
   {scan_from}/{scan_to} window, so any date range can be asked for and the same
   dates return the BI query's counts and sums. The BI query has no created_at floor.

   The BI query carries no program or product, so each source also reports them
   for the Program and Product filters: the program is the order's community, the
   product the product name (the plan instance name for Bajaj policies). They are
   looked up through de-duplicated lists (the program once, on the combined rows) and ride along as min(), so neither can
   split or multiply a row the BI query counts once. The Bajaj attribute pivot only
   reads the attributes of Bajaj orders and the Alumni item prices only those of
   orders in the window; that is the same result, much cheaper. */

import type { ParamSpec, QueryDef } from './types';
import { GRAN_PARAM, ORDER_PARAM, SCAN_PARAMS, WINDOW_PARAMS, filterParam, inList, win } from './common';

const BAJAJ_HPR = '656,671,933,934,935,936,937,1408,1406,1448,1373,1366,1360,655,1421';
const BAJAJ_MHCP = '2162,2158,2174,2173,2161,2172,2160,2159,2175,2157,2176,2177,2149';

/* Products the BI query treats as Alumni Program orders: kept out of D2C, and out of Voluntary Flex. */
const ALUMNI_PRODUCTS = [2319, 2728, 3035, 6076, 6441, 7712, 2310, 2311, 5170, 5824, 2667, 3007, 3008, 3009, 3010, 7572, 5968,
  1034, 1035, 1036, 1037, 1038, 1039, 1040, 1041, 1042, 1043, 1870, 1871, 1872, 1873, 1874, 1875, 1876, 1877, 1878, 1880,
  4859, 4860, 4861, 4862, 4863, 4864, 4865, 4865, 4866, 4867, 4868, 9851, 2728,
  ...Array.from({ length: 30 }, (_, i) => 1658 + i), 1655, 1656, 1657, ...Array.from({ length: 33 }, (_, i) => 3077 + i)].join(',');
const VOLUNTARY_EXCLUDED = '2319,2728,3035,5170,5824,6076,6441,7712,9851';

const INTERNAL = `SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (814, 62)`;

const CATEGORY = `CASE
          WHEN pa.attribute_value IN ('diagnostic1', 'diagnostic') THEN (CASE WHEN (lower(o.invoice_description) LIKE '%centre%' OR lower(o.invoice_description) LIKE '%home%') THEN 'At Home / At Centre' ELSE 'AHC' END)
          WHEN pa.attribute_value = 'medicine' THEN 'Medicine'
          WHEN pa.attribute_value IN ('ondc', 'store') THEN 'Alyve Store'
          WHEN pa.attribute_value = 'medicine' OR p.product_name = 'Tata 1mg Pharmacy' THEN 'Medicine'
          WHEN pa.attribute_value = 'cult_fit_custom_payment' AND p.product_name IN ('CultPass Elite') THEN 'Cult'
          WHEN pa.attribute_value = 'cult_fit_custom_payment' AND p.product_name IN ('Cult Pro+OnePass') THEN 'Cult Pro + OnePass'
          WHEN p.product_name = 'Eye wear' THEN 'Lenskart'
          WHEN p.product_name = 'Gym Pass' THEN 'Fitpass'
          WHEN pa.attribute_value = 'wellness' AND p.product_name != 'Gym Pass' THEN 'Wellness'
          WHEN p.product_name = 'Cult Fit (52 sessions)' OR o.invoice_description = 'Silver Health Wallet' THEN 'KLI'
          WHEN p.id IN (2525, 5120) THEN 'Lenskart'
          WHEN p.id = 2672 THEN 'Finance Buddha'
          ELSE 'Others'
        END`;

const WINDOW = (col: string) => win(col, 'scan_from', 'scan_to');

const BASE = `(SELECT u.nop AS nop,
                 u.date AS date,
                 u.category AS product_category,
                 u.revenue AS amount,
                 u.community_name AS community_name,
                 u.product_name AS product_name
          FROM (WITH lu_product AS
                  (SELECT id, any(product_name) AS product_name FROM replicadb_products WHERE _ab_cdc_deleted_at IS NULL GROUP BY id),
                lu_community AS
                  (SELECT cm.order_id AS order_id, any(c.community_name) AS community_name
                   FROM (SELECT order_id, attribute_value FROM replicadb_order_attributes
                         WHERE attribute_key = 'order_community_id'
                           AND order_id IN (SELECT sale_order_id FROM replicadb_orders WHERE ${WINDOW('date')})) cm
                   LEFT JOIN replicadb_communities c ON cm.attribute_value = CAST(c.id AS CHAR)
                   GROUP BY cm.order_id),
                bajaj_hpr_mhcp AS
                  (SELECT toString(po.external_policy_number) AS nop,
                          toDate32OrNull(policy_details.creation_date) AS date,
                          CASE WHEN pi.id IN (${BAJAJ_HPR}) THEN 'BAJAJ HPR'
                               WHEN pi.id IN (${BAJAJ_MHCP}) THEN 'BAJAJ MHCP' END AS category,
                          toFloat64OrNull(policy_details.premium) AS revenue,
                          toInt64(0) AS sale_order_id,
                          min(coalesce(nullIf(pi.short_desc, ''), '-')) AS product_name
                   FROM replicadb_plan_orders po FINAL
                   LEFT JOIN replicadb_plan_instances pi FINAL ON po.plan_instance_id = pi.id
                   LEFT JOIN (SELECT plan_order_id,
                                     MAX(CASE WHEN attribute_key = 'order_creation_date_time' THEN attribute_value END) AS creation_date,
                                     MAX(CASE WHEN attribute_key = 'premium_amount' THEN attribute_value END) AS premium
                              FROM replicadb_plan_order_attributes FINAL
                              WHERE attribute_key IN ('order_creation_date_time', 'premium_amount')
                                AND plan_order_id IN (SELECT plan_order_id FROM replicadb_plan_orders WHERE plan_instance_id IN (${BAJAJ_HPR},${BAJAJ_MHCP}))
                              GROUP BY plan_order_id) policy_details ON po.plan_order_id = policy_details.plan_order_id
                   WHERE po.plan_instance_id IN (${BAJAJ_HPR},${BAJAJ_MHCP})
                     AND po.type_id NOT IN (${INTERNAL})
                     AND po._ab_cdc_deleted_at IS NULL
                   GROUP BY nop, date, category, revenue),
                voluntary_flex AS
                  (SELECT toString(o.id) AS nop,
                          toDate32OrNull(toString(o.date)) AS date,
                          'Voluntary Flex' AS category,
                          toFloat64OrNull(toString(o.amount)) AS revenue,
                          toInt64(o.sale_order_id) AS sale_order_id,
                          coalesce(nullIf(lp.product_name, ''), '-') AS product_name
                   FROM replicadb_orders o FINAL
                   LEFT JOIN lu_product lp ON o.product_id = lp.id
                   WHERE o.status = '1' AND o.invoice_id IS NOT NULL
                     AND o.customer_id NOT IN (${INTERNAL})
                     AND o.payment_status = '1' AND o._ab_cdc_deleted_at IS NULL
                     AND ${WINDOW('o.date')}
                     AND o.product_id IN (SELECT distinct product_id FROM replicadb_plan_builder_product_mappings WHERE product_id NOT IN (${VOLUNTARY_EXCLUDED}))),
                alumni_program AS
                  (SELECT toString(o.sale_order_id) AS nop,
                          toDate32OrNull(toString(o.date)) AS date,
                          'Alumni Program' AS category,
                          oi.item_price AS revenue,
                          toInt64(o.sale_order_id) AS sale_order_id,
                          coalesce(nullIf(lp.product_name, ''), '-') AS product_name
                   FROM replicadb_orders o FINAL
                   LEFT JOIN (SELECT oi.order_id, i.description, SUM(toFloat64OrNull(toString(oi.actual_price))) AS item_price
                              FROM replicadb_order_items oi
                              LEFT JOIN replicadb_items i ON oi.item_id = i.id
                              WHERE oi._ab_cdc_deleted_at IS NULL AND i._ab_cdc_deleted_at IS NULL
                                AND oi.order_id IN (SELECT sale_order_id FROM replicadb_orders WHERE ${WINDOW('date')})
                                AND (i.description IN ('Platform Facilitation Fee', 'Platform Fee', 'Payment gateway and transfer charges', 'Platform fees') OR i.description LIKE '%OPD%')
                              GROUP BY 1, 2) oi ON o.sale_order_id = oi.order_id
                   LEFT JOIN lu_product lp ON o.product_id = lp.id
                   WHERE o.status = '1' AND o.invoice_id IS NOT NULL
                     AND o.customer_id NOT IN (${INTERNAL})
                     AND o._ab_cdc_deleted_at IS NULL
                     AND ${WINDOW('o.date')}
                     AND o.product_id IN (${ALUMNI_PRODUCTS})),
                d2c AS
                  (SELECT toString(o.sale_order_id) AS nop,
                          toDate32OrNull(toString(o.date)) AS date,
                          ${CATEGORY} AS category,
                          toFloat64OrNull(toString(o.amount)) AS revenue,
                          min(toInt64(o.sale_order_id)) AS sale_order_id,
                          min(coalesce(nullIf(p.product_name, ''), '-')) AS product_name
                   FROM replicadb_orders o FINAL
                   LEFT JOIN replicadb_products p FINAL ON o.product_id = p.id
                   LEFT JOIN replicadb_product_attributes pa FINAL ON o.product_id = pa.product_id AND pa.attribute_key = 'product_group'
                   WHERE o.status = '1' AND o._ab_cdc_deleted_at IS NULL AND p._ab_cdc_deleted_at IS NULL AND pa._ab_cdc_deleted_at IS NULL
                     AND o.customer_id NOT IN (${INTERNAL})
                     AND o.payment_status = '1' AND o.invoice_id IS NOT NULL
                     AND ${WINDOW('o.date')}
                     AND o.product_id NOT IN (SELECT distinct product_id FROM replicadb_plan_builder_product_mappings)
                     AND o.product_id NOT IN (${ALUMNI_PRODUCTS})
                   GROUP BY nop, date, category, revenue)
                SELECT w.nop AS nop, w.date AS date, w.category AS category, w.revenue AS revenue,
                       coalesce(nullIf(lc.community_name, ''), '-') AS community_name, w.product_name AS product_name
                FROM (SELECT * FROM bajaj_hpr_mhcp
                      UNION ALL SELECT * FROM d2c WHERE category NOT IN ('Others')
                      UNION ALL SELECT * FROM voluntary_flex
                      UNION ALL SELECT * FROM alumni_program) AS w
                LEFT JOIN lu_community lc ON w.sale_order_id = toInt64(lc.order_id)) AS u
          WHERE ${WINDOW('u.date')}) AS v`;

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
/* A window is the dates it covers; the scan is widened to cover every window. */
const inWindow = (a: string, b: string) => win('v.date', a, b);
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
