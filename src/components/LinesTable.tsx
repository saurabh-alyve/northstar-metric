import { useState } from 'react';
import { Change } from './ui';
import { fmt, inr, num, type Measure } from '../format';
import { pick, type DimRow } from '../analysis';

interface Line { name: string; color: string; members: string[] }

/** Business lines, each expandable into its categories: value, share, orders,
 *  average order, the comparison period and the change. */
export function LinesTable({ lines, rows, measure, total, moneyLabel, colorOf }: {
  lines: Line[]; rows: DimRow[]; measure: Measure; total: number; moneyLabel: string; colorOf: (name: string) => string;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const sum = (rs: DimRow[]) => ({
    now: rs.reduce((a, r) => a + pick(r.cur, measure), 0),
    before: rs.reduce((a, r) => a + pick(r.cmp, measure), 0),
    orders: rs.reduce((a, r) => a + r.cur.o, 0),
    gwp: rs.reduce((a, r) => a + r.cur.g, 0),
  });
  const cells = (name: string, s: ReturnType<typeof sum>, color: string, child: boolean, caret?: boolean, onClick?: () => void, isOpen?: boolean) => (
    <tr key={name} className={child ? 'lt-child' : 'lt-line'} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <td><span className="lt-name" style={{ paddingLeft: child ? 22 : 0 }}>{caret && <span className="lt-caret">{isOpen ? '▾' : '▸'}</span>}<i style={{ background: color }} />{name}</span></td>
      <td className="num">{fmt(s.now, measure)}</td>
      <td className="num">{total ? `${((s.now / total) * 100).toFixed(1)}%` : '–'}</td>
      <td className="num">{num(s.orders)}</td>
      <td className="num">{inr(s.orders ? s.gwp / s.orders : 0, 1)}</td>
      <td className="num">{fmt(s.before, measure)}</td>
      <td className="num"><Change now={s.now} before={s.before} /></td>
    </tr>
  );
  const all = sum(rows.filter((r) => lines.some((l) => l.members.includes(r.name))));
  return (
    <div className="tablewrap">
      <table className="lt">
        <thead><tr><th>Business line / category</th><th className="num">{measure === 'money' ? moneyLabel : 'Orders'}</th><th className="num">Share</th><th className="num">Orders</th><th className="num">Avg order</th><th className="num">Comparison</th><th className="num">Change</th></tr></thead>
        <tbody>
          {lines.flatMap((l) => {
            const members = rows.filter((r) => l.members.includes(r.name)).sort((a, b) => pick(b.cur, measure) - pick(a.cur, measure));
            return [
              cells(l.name, sum(members), l.color, false, true, () => setOpen((o) => ({ ...o, [l.name]: !o[l.name] })), !!open[l.name]),
              ...(open[l.name] ? members.map((r) => cells(r.name, sum([r]), colorOf(r.name), true)) : []),
            ];
          })}
          {cells('Total', all, 'transparent', false)}
        </tbody>
      </table>
    </div>
  );
}
