/* Live check of the whole catalogue against the real warehouse.

     NS_TOKEN=<bearer token> npm run check:queries

   Runs every query with a representative window and filters, and fails loudly on
   an error or an unexpected column. It is the only place the SQL meets ClickHouse,
   so run it after any change to src/queries. In `sql` mode it needs a token whose
   user may run raw queries; in `named` mode the keys must be registered upstream.
   Set VITE_API_SERVER (and optionally VITE_QUERY_MODE) as for the app. */

import { addMonths, monthStart, today } from '../src/dates';
import { CATALOG } from '../src/queries/catalog';
import { pickParams, runQuery } from '../src/warehouse';
import { scanAll, trailingYear, windowsFor } from '../src/windows';

const token = process.env.NS_TOKEN;
if (!token) { console.error('Set NS_TOKEN to a bearer token.'); process.exit(2); }

/* warehouse.ts reads the session from localStorage; give it one. */
const store: Record<string, string> = {
  ns_session: JSON.stringify({ token, user: { id: 1, name: 'check', email: '', phone: '', userType: '', profileImg: '', roles: [], empId: '' }, loginAt: new Date().toISOString() }),
};
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } } });

const asOf = today();
const year = trailingYear(asOf);

/* Two passes: the recent months everyone looks at, and a window years back, where
   legacy rows (no price attribute, retired plans) have broken a query before. */
const SCENARIOS = [
  { name: 'recent', range: { from: addMonths(monthStart(asOf), -2), to: asOf } },
  { name: 'legacy', range: { from: '2024-01-01', to: '2024-12-31' } },
];
const bagFor = (range: { from: string; to: string }) => {
  const w = windowsFor(range, asOf);
  return { ...w, ...scanAll(w), gran: 'week', order_by: 'gwp', categories: [], communities: [], products: [], channels: [] };
};
/* These queries take only a scan window, not the four-window bag. */
const windowFor = (key: string, range: { from: string; to: string }) => {
  const bag = bagFor(range);
  return /monthly|options/.test(key) ? { ...bag, ...year } : /by_(category|channel)/.test(key) ? bag : { ...bag, scan_from: range.from, scan_to: range.to };
};

const EXPECT: Record<string, string[]> = {
  by_category: ['name', 'cur_orders', 'cur_gwp', 'prev_orders', 'prev_gwp', 'mtd_orders', 'mtd_gwp', 'lmtd_orders', 'lmtd_gwp', 'ly_orders', 'ly_gwp', 'lymtd_orders', 'lymtd_gwp'],
  by_channel: ['name', 'cur_orders', 'cur_gwp', 'prev_orders', 'prev_gwp', 'mtd_orders', 'mtd_gwp', 'lmtd_orders', 'lmtd_gwp', 'ly_orders', 'ly_gwp', 'lymtd_orders', 'lymtd_gwp'],
  trend: ['bucket', 'orders', 'gwp'],
  monthly: ['month', 'name', 'orders', 'gwp'],
  dow: ['dow', 'orders', 'gwp'],
  top_programs: ['name', 'orders', 'gwp', 'top_category'],
  top_products: ['name', 'orders', 'gwp', 'top_category'],
  options_programs: ['name', 'gwp'],
  options_products: ['name', 'gwp'],
  options_channels: ['name', 'gwp'],
};

let failed = 0;
for (const sc of SCENARIOS) {
  for (const key of Object.keys(CATALOG)) {
    const started = Date.now();
    try {
      const params = windowFor(key, sc.range);
      const rows = await runQuery(key, params);
      const want = EXPECT[Object.keys(EXPECT).find((s) => key.endsWith(s)) ?? ''] ?? [];
      const have = Object.keys(rows[0] ?? {});
      const missing = rows.length ? want.filter((c) => !have.includes(c)) : [];
      if (missing.length) throw new Error(`missing columns: ${missing.join(', ')}`);
      console.log(`ok   ${sc.name.padEnd(6)} ${key.padEnd(40)} ${String(rows.length).padStart(4)} rows  ${((Date.now() - started) / 1000).toFixed(1)}s  params: ${Object.keys(pickParams(key, params)).length}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${sc.name.padEnd(6)} ${key.padEnd(40)} ${e instanceof Error ? e.message : e}`);
    }
  }
}
const total = Object.keys(CATALOG).length * SCENARIOS.length;
if (failed) { console.error(`${failed} of ${total} runs failed`); process.exit(1); }
console.log(`All ${total} runs passed.`);
