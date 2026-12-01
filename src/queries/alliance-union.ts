/* The alliance policy relation: bi_layers.alliances_sales (policy_id,
   purchase_date, price, channel), one row per policy. Every Alliances query reads
   it through policiesIn, so they all agree on what a policy is.

   The table can hold a policy more than once: Vastu Finserv policies each carry
   an extra row at price 0. policiesIn keeps one row per channel and policy id,
   at its highest price. Rows without a policy id (BG CFH) are kept as they are,
   since nothing identifies their duplicates. */

export const ALLIANCE_UNION = 'bi_layers.alliances_sales';

/** One row per policy dated in the inclusive [{a}, {b}] window. */
export const policiesIn = (a: string, b: string): string => {
  const inWindow = `s.purchase_date BETWEEN {${a}:Date} AND {${b}:Date}`;
  return `(SELECT any(s.purchase_date) AS purchase_date, s.channel AS channel, max(s.price) AS price
           FROM ${ALLIANCE_UNION} AS s
           WHERE ${inWindow} AND s.policy_id IS NOT NULL
           GROUP BY s.channel, s.policy_id
           UNION ALL
           SELECT s.purchase_date AS purchase_date, s.channel AS channel, s.price AS price
           FROM ${ALLIANCE_UNION} AS s
           WHERE ${inWindow} AND s.policy_id IS NULL)`;
};
