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
  cmp_from: '2025-12-01', cmp_to: '2026-01-31', day: '2026-03-31', window_from: '2026-03-01',
};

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

describe('the bi_layers sources', () => {
  it('reads D2C only from bi_layers.d2c_sales, counting an order once per nop', () => {
    for (const [key, def] of Object.entries(CATALOG)) {
      if (!key.startsWith('northstar_d2c_')) continue;
      expect(def.sql).toContain('bi_layers.d2c_sales');
      expect(def.sql).not.toContain('replicadb_');
    }
    expect(CATALOG.northstar_d2c_by_category?.sql).toContain('uniqExactIf(v.nop');
    expect(CATALOG.northstar_d2c_by_category?.sql).toContain("v.product_category != 'Others'");
  });

  it('reads Alliances only from bi_layers.alliances_sales', () => {
    for (const [key, def] of Object.entries(CATALOG)) {
      if (!key.startsWith('northstar_alliances_')) continue;
      expect(def.sql).not.toContain('replicadb_');
    }
    expect(CATALOG.northstar_alliances_by_channel?.sql).toContain('bi_layers.alliances_sales');
  });

  it('counts an alliance policy once, keeping rows without a policy id', () => {
    for (const key of ['northstar_alliances_by_channel', 'northstar_alliances_trend', 'northstar_alliances_monthly', 'northstar_alliances_dow', 'northstar_alliances_ftd']) {
      const sql = CATALOG[key]?.sql ?? '';
      expect(sql).toContain('GROUP BY s.channel, s.policy_id');
      expect(sql).toContain('s.policy_id IS NULL');
    }
  });
});
