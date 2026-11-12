/* The ten-source alliance policy union, from the "Alliances" BI query (nine
   sources plus BG CFH). Chola policies are dated by their creation date.
   Generated from the original SQL with every hardcoded 2026-04-01 floor replaced
   by the {scan_from}/{scan_to} window, so any date range can be asked for.
   Every source also reports `floor_date`: the column the original BI query applied
   its 2026-04-01 floor to (the order date for some sources, the creation date for
   others), so each window can reproduce that floor for its own start date.
   Price casts are Nullable: the BI query's 2026-04-01 floor never reached policies
   without a price attribute, but earlier periods do, and a plain CAST of NULL to
   FLOAT fails the whole query. Valid prices are unchanged.
   Kept as one fragment so every Alliances query agrees on what a policy is. */

export const ALLIANCE_UNION = `(WITH neo AS
     (SELECT DISTINCT dp.id AS policy_id,
                      o.date AS purchase_date,
                      CAST(dp.price AS Nullable(Float64)) AS price,
                      dm.buisness_channel_name as channel,
                      o.date AS floor_date
      FROM replicadb_dealer_proposals AS dp final
      LEFT JOIN replicadb_orders AS o final ON dp.sale_order_id = o.sale_order_id
      LEFT JOIN replicadb_dealer_masters AS dm final ON dp.dealer_user_id = dm.user_id
      WHERE (dp.status = '1')
        AND (dp.payment_status = 'paid')
        AND (dp.proposer_user_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814)))
        AND (dp.dealer_user_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814)))
        AND (dp.agent_user_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814)))
        AND (o.date BETWEEN {scan_from:Date} AND {scan_to:Date})
        AND LOWER(dp.plan_type) NOT LIKE '%test%'
        AND dp._ab_cdc_deleted_at IS NULL
        AND o._ab_cdc_deleted_at IS NULL
        AND dm._ab_cdc_deleted_at IS NULL
        AND dp.plan_instance_id != 2979
        AND dp.dealer_user_id != 2530487 ),
        id_old_structure AS
     (SELECT po.id AS policy_id,
             DATE(po.created_at) AS purchase_date,
             ROUND((CAST(COALESCE(pia_ssp.attribute_value, pia_careflex.attribute_value) AS Nullable(Float32)) / 1.18),2) AS price,
             CASE WHEN po.plan_instance_id in (116,125,126,127,128,148,149,150,151) THEN 'ID Careflex' ELSE 'ID-SSP-NEO' END AS channel,
             DATE(po.created_at) AS floor_date
      FROM replicadb_plan_order_attributes AS poa final
      JOIN replicadb_plan_orders AS po final ON poa.plan_order_id = po.plan_order_id
      LEFT JOIN replicadb_plan_instances AS pi final ON pi.id = po.plan_instance_id
      LEFT JOIN replicadb_plan_instance_attributes AS pia_ssp final ON pia_ssp.plan_instance_id = po.plan_instance_id AND pia_ssp.attribute_key = 'plan_price'
      LEFT JOIN replicadb_plan_instance_attributes AS pia_careflex final ON pia_careflex.plan_instance_id = po.plan_instance_id AND pia_careflex.attribute_key = 'premium_amount'
      WHERE po.status = '1'
        AND DATE(po.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND poa.attribute_key = 'client_id'
        AND poa.attribute_value = '22'
        AND poa._ab_cdc_deleted_at IS NULL
        AND po._ab_cdc_deleted_at IS NULL
        AND pi._ab_cdc_deleted_at IS NULL
        AND pia_ssp._ab_cdc_deleted_at IS NULL
        AND pia_careflex._ab_cdc_deleted_at IS NULL ),
        muthoot AS
     (SELECT o.id AS policy_id, o.date AS purchase_date, ROUND((o.amount / 1.18),2) AS price, 'Muthoot Securities' AS channel, DATE(o.created_at) AS floor_date
      FROM replicadb_orders o final
      WHERE o.product_id = 1567 AND o.status = '1' AND o.invoice_id IS NOT NULL AND o.payment_status = '1'
        AND o.customer_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814))
        AND o.date BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND o._ab_cdc_deleted_at IS NULL ),
        bajaj_electronics AS
     (SELECT ucm.id AS policy_id, DATE(ucm.created_at) AS purchase_date, (dpm.price / 1.18) AS price, 'BAJAJ Electronics' AS channel, DATE(ucm.created_at) AS floor_date
      FROM replicadb_user_community_maps ucm final
      LEFT JOIN replicadb_plan_instances pi final ON ucm.community_id = pi.type_id
      LEFT JOIN (SELECT * FROM replicadb_dealer_plan_mappings final WHERE id = (SELECT MAX(id) FROM replicadb_dealer_plan_mappings WHERE plan_instance_id = 1264) ) dpm ON pi.id = dpm.plan_instance_id
      WHERE pi.id = 1264 AND ucm.member_status = '1'
        AND ucm.user_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814))
        AND DATE(ucm.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND ucm._ab_cdc_deleted_at IS NULL ),
        mribs AS
     (SELECT o.id AS policy_id, DATE(o.created_at) AS purchase_date, (o.amount / 1.18) AS price, 'MRIBS-Direct-FLEX' AS channel, DATE(o.created_at) AS floor_date
      FROM replicadb_orders o final
      WHERE o.product_id = 2631 AND o.status = '1' AND o.invoice_id IS NOT NULL AND o.payment_status = '1'
        AND o.customer_id NOT IN (SELECT user_id FROM replicadb_user_community_maps WHERE community_id IN (814,62))
        AND DATE(o.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND o._ab_cdc_deleted_at IS NULL ),
        lic_hfl AS
     (SELECT po.id AS policy_id, DATE(po.created_at) AS purchase_date, CAST(p.premium_without_gst AS Nullable(Float32)) AS price, 'LIC HFL Financial Services Limited' AS channel, DATE(po.created_at) AS floor_date
      FROM replicadb_plan_orders po final
      LEFT JOIN replicadb_premiums p ON po.plan_order_id = p.plan_order_id
      WHERE po.plan_instance_id IN (select id from replicadb_plan_instances where type_id = 7157)
        AND p.premium_type = 'member_plan' AND p.status = '1' AND po.status = '1'
        AND po._ab_cdc_deleted_at IS NULL AND p._ab_cdc_deleted_at IS NULL
        AND DATE(po.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND po.type_id NOT IN (SELECT DISTINCT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814) ) ),
        chola AS
     (SELECT po.id AS policy_id, DATE(po.created_at) AS purchase_date, p.price, 'Chola Finance' AS channel, DATE(po.created_at) AS floor_date
      FROM replicadb_plan_orders po final
      LEFT JOIN (SELECT plan_order_id, CAST(p.premium_without_gst AS Nullable(Float32)) AS price, row_number() OVER (PARTITION BY plan_order_id ORDER BY id DESC)rn
         FROM replicadb_premiums p final
         WHERE plan_instance_id IN (1668,1669,1670,1671,1672,1663,1664,1665,1651,1652,1595,1596,1597)
           AND status = '1' AND p._ab_cdc_deleted_at IS NULL AND premium_type = 'member_plan') p ON po.plan_order_id = p.plan_order_id
      WHERE po.plan_instance_id IN (1668,1669,1670,1671,1672,1663,1664,1665,1651,1652,1595,1596,1597)
        AND po.status = '1' AND po._ab_cdc_deleted_at IS NULL AND p.rn = 1
        AND po.type_id NOT IN (SELECT DISTINCT user_id FROM replicadb_user_community_maps WHERE community_id IN (62,814))
        AND greaterOrEquals(DATE(po.created_at), {scan_from:Date}) ),
        neo_alyve_user AS
     (SELECT dp.id AS policy_id, o.date AS purchase_date, CAST(dp.price AS Nullable(Float64)) AS price, dm.buisness_channel_name AS channel, o.date AS floor_date
      FROM replicadb_dealer_proposals AS dp final
      LEFT JOIN replicadb_orders AS o final ON dp.sale_order_id = o.sale_order_id
      LEFT JOIN replicadb_dealer_masters AS dm final ON dp.dealer_user_id = dm.user_id
      WHERE dp.status = '1' AND dp.payment_status = 'paid'
        AND dp._ab_cdc_deleted_at IS NULL AND o._ab_cdc_deleted_at IS NULL
        AND dp.proposer_user_id IN (1142921,685088,907162,1733967,1265622,1556302,2587006)
        AND o.date BETWEEN {scan_from:Date} AND {scan_to:Date}
        AND LOWER(dp.plan_type) NOT LIKE '%test%'),
        vastu AS
     (SELECT po.id AS policy_id, DATE(po.created_at) AS purchase_date, CAST(p.premium_without_gst AS Nullable(Float32)) AS price, 'Vastu Finserv' AS channel, DATE(po.created_at) AS floor_date
      FROM replicadb_plan_orders AS po final
      LEFT JOIN (SELECT DISTINCT plan_instance_id, premium_without_gst FROM replicadb_premiums FINAL WHERE _ab_cdc_deleted_at IS NULL) p ON po.plan_instance_id = p.plan_instance_id
      WHERE po.status = '1' AND po._ab_cdc_deleted_at IS NULL AND po.plan_instance_id IN (3069,3070,3071)
        AND DATE(po.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date} ),
        cfh AS
     (SELECT toInt64OrNull(p.plan_order_id) AS policy_id, DATE(p.created_at) AS purchase_date, CAST(p.premium_without_gst AS Nullable(Float32)) AS price, 'BG CFH' AS channel, DATE(p.created_at) AS floor_date
      FROM replicadb_premiums p FINAL
      WHERE p.status = '1' AND p.plan_instance_id IN (3280,3281,3282,3283,3284)
        AND p.premium_type = 'member_plan' AND p._ab_cdc_deleted_at IS NULL
        AND DATE(p.created_at) BETWEEN {scan_from:Date} AND {scan_to:Date} )
   SELECT * FROM neo
   UNION ALL SELECT * FROM id_old_structure
   UNION ALL SELECT * FROM muthoot
   UNION ALL SELECT * FROM neo_alyve_user
   UNION ALL SELECT * FROM chola
   UNION ALL SELECT * FROM lic_hfl
   UNION ALL SELECT * FROM mribs
   UNION ALL SELECT * FROM bajaj_electronics
   UNION ALL SELECT * FROM vastu
   UNION ALL SELECT * FROM cfh)`;
