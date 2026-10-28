import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { fmt, num } from '../format';
import { GREY, PALETTE } from '../config/dashboards';
import type { ChatChart } from '../types';

const printer = (format: ChatChart['format']) => (v: number): string => (format === 'inr' ? fmt(v, 'money', 1) : num(v));

/** A chart artifact from a reply. Bars are plain ranked rows, like the
 *  dashboard's own ranking lists; a donut is a part-of-whole ring with a legend. */
export function ChatChartView({ chart }: { chart: ChatChart }) {
  const print = printer(chart.format);
  const colours = chart.data.map((p, i) => p.color ?? PALETTE[i] ?? GREY);

  if (chart.type === 'donut') {
    const total = chart.data.reduce((s, p) => s + p.value, 0) || 1;
    return (
      <div className="cc-donut">
        <div className="cc-ring">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={chart.data} dataKey="value" nameKey="label" innerRadius="58%" outerRadius="92%" paddingAngle={2} isAnimationActive={false} stroke="none">
                {chart.data.map((p, i) => <Cell key={p.label} fill={colours[i] ?? GREY} />)}
              </Pie>
              <Tooltip formatter={(v) => print(Number(v))} contentStyle={{ borderRadius: 10, border: 'none', background: '#2b2f4a', color: '#fff', fontSize: 12 }} itemStyle={{ color: '#fff' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <ul className="cc-legend">
          {chart.data.map((p, i) => (
            <li key={p.label}>
              <i style={{ background: colours[i] }} />
              <span title={p.label}>{p.label}</span>
              <b>{Math.round((p.value / total) * 100)}%</b>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const max = Math.max(...chart.data.map((p) => Math.abs(p.value)), 0) || 1;
  return (
    <div className="cc-bars">
      {chart.data.map((p, i) => (
        <div key={p.label} className="cc-bar">
          <div className="cc-t">
            <span title={p.label}>{p.label}</span>
            <b>{p.text ?? print(p.value)}</b>
          </div>
          <div className="cc-track"><i style={{ width: `${(Math.abs(p.value) / max) * 100}%`, background: colours[i] }} /></div>
        </div>
      ))}
    </div>
  );
}
