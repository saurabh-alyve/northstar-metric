import { describe, expect, it } from 'vitest';
import { bindQuery, placeholdersIn } from './bind';
import { CATALOG } from './catalog';

/* The backend's SQL validator rejects some forms that are valid ClickHouse. These
   were found live against the real endpoint and recorded in Lighthouse's
   docs/vpr3-named-queries.md; a query that breaks one fails in production as a
   confusing "not authorised", so the catalogue is checked for them here. */
const rule = {
  noLessOrEqual: (sql: string) => !sql.includes('<='),
  spacedAngles: (sql: string) => !/[^ <>=!-]<|<[^ =]|[^ <>=!-]>|>[^ =]/.test(sql.replace(/->/g, '')),
  noComments: (sql: string) => !sql.includes('/*') && !sql.includes('--'),
};

const SAMPLE: Record<string, unknown> = {
  scan_from: '2026-01-01', scan_to: '2026-03-31', from: '2026-02-01', to: '2026-03-31',
  cmp_from: '2025-12-01', cmp_to: '2026-01-31', };

describe.each(Object.entries(CATALOG))('%s', (key, def) => {
  const used = placeholdersIn(def.sql);

  it('declares every placeholder it uses and uses every parameter it declares', () => {
    expect(used.filter((p) => !(p in def.params))).toEqual([]);
    expect(Object.keys(def.params).filter((p) => !used.includes(p))).toEqual([]);
  });

  it('is one read-only statement', () => {
    expect(def.sql.trimStart().toUpperCase().startsWith('SELECT')).toBe(true);
    expect(def.sql).not.toMatch(/;\s*\S/);
    expect(def.sql).not.toMatch(/\b(INSERT|ALTER|DROP|TRUNCATE|CREATE|DELETE|UPDATE)\b/i);
  });

  it('avoids what the backend validator rejects', () => {
    expect(rule.noLessOrEqual(def.sql)).toBe(true);
    expect(rule.spacedAngles(def.sql)).toBe(true);
    expect(rule.noComments(def.sql)).toBe(true);
  });

  it('binds completely, with no placeholder left behind', () => {
    const params = Object.fromEntries(Object.keys(def.params).filter((p) => p in SAMPLE).map((p) => [p, SAMPLE[p]]));
    expect(bindQuery(def, params)).not.toMatch(/\{\w+:[^{}]+\}/);
  });

  it('has a description', () => {
    expect(def.description.length).toBeGreaterThan(20);
    expect(key.startsWith('northstar_')).toBe(true);
  });
});

describe('D2C category mapping', () => {
  const sql = CATALOG.northstar_d2c_by_category?.sql ?? '';

  it('unions the four sources of the Sales Performance query', () => {
    for (const source of ['bajaj_hpr_mhcp AS', 'voluntary_flex AS', 'alumni_program AS', 'd2c AS']) {
      expect(sql).toContain(source);
    }
    for (const category of ["'BAJAJ HPR'", "'BAJAJ MHCP'", "'Voluntary Flex'", "'Alumni Program'"]) {
      expect(sql).toContain(category);
    }
  });

  it('puts CultPass Elite in Cult and Cult Pro+OnePass in its own category', () => {
    expect(sql).toContain("pa.attribute_value = 'cult_fit_custom_payment' AND p.product_name IN ('CultPass Elite') THEN 'Cult'");
    expect(sql).toContain("p.product_name IN ('Cult Pro+OnePass') THEN 'Cult Pro + OnePass'");
    expect(sql).toContain("WHEN p.id = 2672 THEN 'Finance Buddha'");
  });

  it('leaves Others out of D2C and applies no created_at floor', () => {
    expect(sql).toContain("category NOT IN ('Others')");
    expect(sql).not.toContain('created_at');
  });
});

describe('the catalogue', () => {
  it('uses the ten alliance sources, with only the ID source date floor', () => {
    const sql = CATALOG.northstar_alliances_by_channel?.sql ?? '';
    for (const source of ['neo AS', 'id_old_structure AS', 'muthoot AS', 'neo_alyve_user AS', 'chola AS', 'lic_hfl AS', 'mribs AS', 'bajaj_electronics AS', 'vastu AS', 'cfh AS']) {
      expect(sql).toContain(source);
    }
    expect(sql.match(/2026-04-01/g)).toHaveLength(1);
    expect(sql).toContain("greaterOrEquals(DATE(po.created_at), toDate('2026-04-01'))");
    expect(sql).not.toContain('floor_date');
    expect(sql).toContain("DATE(po.created_at) AS purchase_date, p.price, 'Chola Finance'");
    expect(sql).toContain("'BG CFH' AS channel");
  });

  it('keeps the D2C order exclusions of the original query', () => {
    const sql = CATALOG.northstar_d2c_by_category?.sql ?? '';
    expect(sql).toContain("o.status = '1'");
    expect(sql).toContain("o.payment_status = '1'");
    expect(sql).toContain('community_id IN (814, 62)');
    expect(sql).toContain("!= 'Others'");
  });

  it('counts an order once per distinct BI-query row, with product and program outside the grouping', () => {
    const sql = CATALOG.northstar_d2c_by_category?.sql ?? '';
    expect(sql).toContain('GROUP BY nop, date, category, revenue');
    expect(sql).toContain("min(coalesce(nullIf(p.product_name, ''), '-')) AS product_name");
    expect(sql).not.toMatch(/GROUP BY nop, date, category, revenue, [a-z_]*product/);
  });

  it('lets a ranked list ignore its own filter so alternatives stay visible', () => {
    expect(Object.keys(CATALOG.northstar_d2c_top_programs?.params ?? {})).not.toContain('communities');
    expect(Object.keys(CATALOG.northstar_d2c_top_products?.params ?? {})).not.toContain('products');
  });
});
