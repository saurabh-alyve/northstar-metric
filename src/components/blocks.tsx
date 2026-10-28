import { useState } from 'react';
import { Change, Rich } from './ui';
import { fmt, inr, num, pct, type Measure } from '../format';
import { MONTHS } from '../dates';
import { GREY } from '../config/dashboards';
import type { DimRow, HeatRow, Takeaway } from '../analysis';

export interface Kpi { label: string; value: string; tip: string; now: number; before: number }

export function Kpis({ items, caption }: { items: Kpi[]; caption: string }) {
  return (
    <section className="kpis">
      {items.map((k) => (
        <div className="card kc" key={k.label}>
          <div className="kl" data-tip={k.tip}>{k.label}</div>
          <div className="kv">{k.value}</div>
          <Change now={k.now} before={k.before} caption={caption} />
        </div>
      ))}
    </section>
  );
}

export function Takeaways({ items }: { items: Takeaway[] }) {
  return (
    <ul className="take">
      {items.map((t, i) => <li key={i} className={t.tone === 'neutral' ? '' : t.tone}><Rich text={t.text} /></li>)}
    </ul>
  );
}

/** A ranking as bars. Clicking one toggles it in the matching filter. */
export interface RankItem { name: string; value: number; share?: number; color: string; selected?: boolean; plain?: boolean }

export function RankBars({ items, measure, onPick, empty }: {
  items: RankItem[]; measure: Measure; onPick?: (name: string) => void; empty: string;
}) {
  if (!items.length) return <div className="empty">{empty}</div>;
  const max = Math.max(...items.map((i) => i.value)) || 1;
  return (
    <div className="bars">
      {items.map((i) => (
        <div key={i.name} title={i.name}
          className={`bi ${onPick && !i.plain ? 'click' : ''} ${i.selected ? 'sel' : ''}`}
          onClick={() => { if (onPick && !i.plain) onPick(i.name); }}>
          <div className="t">
            <span><i className="sw" style={{ background: i.color }} />{i.selected ? '✓ ' : ''}{i.name}</span>
            <span><b>{fmt(i.value, measure, 1)}</b>{i.share !== undefined && ` · ${Math.round(i.share * 100)}%`}</span>
          </div>
          <div className="bar"><i style={{ width: `${(i.value / max) * 100}%`, background: i.color }} /></div>
        </div>
      ))}
    </div>
  );
}

/** A grid of rows against months, shaded per row so each row's best months stand out. */
export function HeatTable({ rows, months, measure, colorOf }: {
  rows: HeatRow[]; months: string[]; measure: Measure; colorOf: (name: string) => string;
}) {
  if (!rows.length) return <div className="empty">No sales in this window.</div>;
  return (
    <div className="scroll">
      <table className="heat">
        <thead>
          <tr><th />{months.map((m) => <th key={m}>{MONTHS[Number(m.slice(5, 7)) - 1]}</th>)}<th>Total</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const top = Math.max(...r.values) || 1;
            return (
              <tr key={r.name}>
                <td title={r.name}>
                  <span className="sw" style={{ background: r.other ? GREY : colorOf(r.name), marginRight: 8 }} />
                  {r.name.length > 19 ? `${r.name.slice(0, 18)}…` : r.name}
                </td>
                {r.values.map((v, i) => (
                  <td key={i} style={{ background: `rgba(127,140,240,${v ? (0.1 + (v / top) * 0.62).toFixed(2) : 0.04})`, color: v / top > 0.62 ? '#fff' : '#2b2f4a' }}>
                    {v ? fmt(v, measure, 1) : '–'}
                  </td>
                ))}
                <td style={{ fontWeight: 650 }}>{fmt(r.total, measure, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type SortKey = 'name' | 'cur' | 'share' | 'orders' | 'ticket' | 'cmp' | 'cmpChange' | 'mtd' | 'lmtd' | 'change';

/** The per-row summary: the selected period against the comparison period, then
 *  this month against the same days last month. Top 15 by the sort, with the rest folded into one row. */
export function SummaryTable({ rows, nameLabel, moneyLabel, countLabel, ticketLabel, compare, colorOf, limit = 15 }: {
  rows: DimRow[]; nameLabel: string; moneyLabel: string; countLabel: string; ticketLabel: string;
  compare: { short: string; phrase: string }; colorOf: (name: string) => string; limit?: number;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'cur', dir: -1 });
  const total = rows.reduce((s, r) => s + r.cur.g, 0);
  const view = rows.filter((r) => r.cur.o > 0 || r.cur.g > 0 || r.mtd.g > 0 || r.lmtd.g > 0 || r.cmp.g > 0).map((r) => ({
    name: r.name, cur: r.cur.g, share: total ? r.cur.g / total : 0, orders: r.cur.o,
    ticket: r.cur.o ? r.cur.g / r.cur.o : 0, cmp: r.cmp.g, cmpChange: pct(r.cur.g, r.cmp.g), mtd: r.mtd.g, lmtd: r.lmtd.g, change: pct(r.mtd.g, r.lmtd.g),
  }));
  const valueOf = (r: (typeof view)[number], k: SortKey): number | string => (k === 'name' ? r.name : (r[k] ?? Number.NEGATIVE_INFINITY));
  view.sort((a, b) => {
    const x = valueOf(a, sort.key);
    const y = valueOf(b, sort.key);
    return (typeof x === 'string' ? x.localeCompare(String(y)) * -1 : Number(x) - Number(y)) * sort.dir;
  });
  const shown = view.slice(0, limit);
  const rest = view.slice(limit);
  const sum = (list: typeof view, k: 'cur' | 'orders' | 'cmp' | 'mtd' | 'lmtd') => list.reduce((s, r) => s + r[k], 0);
  const folded = rest.length ? {
    name: `All other (${rest.length})`, cur: sum(rest, 'cur'), share: total ? sum(rest, 'cur') / total : 0, orders: sum(rest, 'orders'),
    ticket: sum(rest, 'orders') ? sum(rest, 'cur') / sum(rest, 'orders') : 0, cmp: sum(rest, 'cmp'), cmpChange: pct(sum(rest, 'cur'), sum(rest, 'cmp')),
    mtd: sum(rest, 'mtd'), lmtd: sum(rest, 'lmtd'),
    change: pct(sum(rest, 'mtd'), sum(rest, 'lmtd')),
  } : null;
  const tMtd = sum(view, 'mtd');
  const tLm = sum(view, 'lmtd');
  const tOrders = sum(view, 'orders');
  const tCur = sum(view, 'cur');
  const tCmp = sum(view, 'cmp');

  const cols: { key: SortKey; label: string; tip?: string }[] = [
    { key: 'name', label: nameLabel },
    { key: 'cur', label: moneyLabel, tip: `${moneyLabel} in your selected date range.` },
    { key: 'share', label: 'Share', tip: `This ${nameLabel.toLowerCase()}'s part of the total in the selected range.` },
    { key: 'orders', label: countLabel, tip: `${countLabel} in the selected range.` },
    { key: 'ticket', label: ticketLabel, tip: `${moneyLabel} divided by ${countLabel.toLowerCase()}, in the selected range.` },
    { key: 'cmp', label: `Same dates ${compare.phrase}`, tip: `The selected range moved back to the same dates ${compare.phrase}. This is what the ${compare.short} comparison measures against.` },
    { key: 'cmpChange', label: `${compare.short} change`, tip: `How the selected range compares with the same dates ${compare.phrase}.` },
    { key: 'mtd', label: 'This month so far', tip: 'From the 1st of this month till today. Not affected by the date filter.' },
    { key: 'lmtd', label: 'Same days last month', tip: 'The same number of days last month. A fair comparison with this month so far.' },
    { key: 'change', label: 'Month change', tip: 'How this month so far compares with the same days last month.' },
  ];
  const cell = (r: NonNullable<typeof folded>, key: SortKey, other: boolean) => {
    switch (key) {
      case 'name': return (<><span className="sw" style={{ background: other ? GREY : colorOf(r.name), marginRight: 8 }} /><span title={r.name}>{r.name.length > 34 ? `${r.name.slice(0, 33)}…` : r.name}</span></>);
      case 'share': return `${(r.share * 100).toFixed(1)}%`;
      case 'orders': return num(r.orders);
      case 'cmpChange': return <Change now={r.cur} before={r.cmp} />;
      case 'change': return <Change now={r.mtd} before={r.lmtd} />;
      default: return inr(r[key] ?? 0, key === 'ticket' ? 1 : 2);
    }
  };

  return (
    <div className="scroll">
      <table className="data">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} data-tip={c.tip} onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
                {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...shown, ...(folded ? [folded] : [])].map((r, i, all) => (
            <tr key={r.name}>
              {cols.map((c) => <td key={c.key}>{cell(r, c.key, folded !== null && i === all.length - 1)}</td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total ({view.length})</td>
            <td>{inr(tCur)}</td><td>100%</td><td>{num(tOrders)}</td><td>{tOrders ? inr(tCur / tOrders, 1) : '–'}</td>
            <td>{inr(tCmp)}</td><td><Change now={tCur} before={tCmp} /></td>
            <td>{inr(tMtd)}</td><td>{inr(tLm)}</td><td><Change now={tMtd} before={tLm} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

