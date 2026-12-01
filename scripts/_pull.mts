import { writeFileSync } from 'node:fs';
import { CATALOG } from '../src/queries/catalog';
import { bindQuery } from '../src/queries/bind';
const ranges: [string, string][] = [];
for (let y = 2024, m = 4; y * 12 + m <= 2026 * 12 + 11; m += 2) { if (m > 12) { m -= 12; y++; } const a = `${y}-${String(m).padStart(2, '0')}-01`; const e = new Date(Date.UTC(y, m + 1, 0)); let b = e.toISOString().slice(0, 10); if (b > '2026-11-16') b = '2026-11-16'; ranges.push([a, b]); }
const all: any[] = [];
for (const [a, b] of ranges) {
  const sql = bindQuery(CATALOG.northstar_d2c_dow!, { scan_from: a, scan_to: b, categories: [], communities: [], products: [] });
  const from = sql.slice(sql.indexOf('FROM ('), sql.lastIndexOf(') AS v') + 6);
  const q = `SELECT toString(v.date) AS d, groupArray(tuple(v.product_category, v.community_name, v.product_name, toUInt32(c), round(g, 2))) AS r FROM (SELECT v.date, v.product_category, v.community_name, v.product_name, count() AS c, toFloat64(sum(ifNull(v.amount, 0))) AS g ${from} WHERE v.product_category != 'Others' GROUP BY v.date, v.product_category, v.community_name, v.product_name) AS v GROUP BY d ORDER BY d`;
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    const t = Date.now();
    const r = await fetch('https://protect.immunityhealth.me/api/mcp_data_tools', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${process.env.NS_TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'click-house-query-tool', arguments: { query: q } } }) });
    const bd: any = await r.json(); const txt = bd.result?.content?.[0]?.text ?? JSON.stringify(bd);
    try { const j = JSON.parse(txt); if (!j.data) throw new Error(txt.slice(0, 160)); all.push(...j.data); ok = true; console.log(a, b, j.data.length, 'days', ((Date.now() - t) / 1000).toFixed(1) + 's'); } catch (e) { console.log(a, b, 'retry', String(e).slice(0, 140)); }
  }
  if (!ok) { console.log('FAILED', a, b); process.exit(1); }
}
writeFileSync(process.argv[2]!, JSON.stringify(all.map((r) => [r.d, r.r])));
