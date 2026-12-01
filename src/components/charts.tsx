import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
import { fmtDay, MONTHS } from '../dates';
import { fmt, inr, num, type Measure } from '../format';
import type { ActiveMonth, Gran, TrendPoint } from '../analysis';

const ACC = '#7f8cf0';
const ACC_LIGHT = '#cfd5fb';
const GRID = '#eef0f8';
const TICK = { fill: '#7b8099', fontSize: 11.5 };
const TIP_STYLE = { borderRadius: 10, border: 'none', background: '#2b2f4a', color: '#fff', fontSize: 12, padding: '8px 12px' };
const TIP_LABEL = { color: '#fff', fontWeight: 600 };
const TIP_ITEM = { color: '#fff' };

const axis = (m: Measure) => (v: number) => fmt(v, m, 1);

/** Tick/tooltip label for a bucket key: a month for monthly, a day otherwise. */
const bucketLabel = (key: string, gran: Gran): string =>
  gran === 'month' ? `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}` : gran === 'week' ? `wk ${fmtDay(key)}` : fmtDay(key);

const monthName = (key: string): string => `${MONTHS[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(2, 4)}`;

export function TrendChart({ points, measure, gran, name, compareName }: { points: TrendPoint[]; measure: Measure; gran: Gran; name: string; compareName: string }) {
  const rows = points.map((p) => ({ label: bucketLabel(p.key, gran), cur: p.cur, cmp: p.cmp }));
  const hasCmp = points.some((p) => p.cmp !== null);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={ACC} stopOpacity={0.3} />
            <stop offset="100%" stopColor={ACC} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} minTickGap={28} />
        <YAxis tick={TICK} tickLine={false} axisLine={false} width={64} tickFormatter={axis(measure)} />
        <Tooltip contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v) => fmt(Number(v), measure, 1)} />
        <Area type="monotone" dataKey="cur" name={name} stroke={ACC} strokeWidth={2.5} fill="url(#trendFill)" dot={rows.length <= 40} activeDot={{ r: 5 }} isAnimationActive={false} />
        {hasCmp && <Line type="monotone" dataKey="cmp" name={compareName} stroke="#c3c8dd" strokeWidth={2} strokeDasharray="5 5" dot={false} isAnimationActive={false} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** One bar per month; the last (current, partial) month is drawn lighter. */
export function MonthBars({ data, measure }: { data: { month: string; value: number }[]; measure: Measure }) {
  const rows = data.map((d) => ({ label: monthName(d.month), value: d.value }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} />
        <YAxis tick={TICK} tickLine={false} axisLine={false} width={64} tickFormatter={axis(measure)} />
        <Tooltip cursor={{ fill: 'rgba(127,140,240,.08)' }} contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v) => fmt(Number(v), measure)} />
        <Bar dataKey="value" name="Total" radius={[8, 8, 0, 0]} maxBarSize={46} isAnimationActive={false}>
          {rows.map((_, i) => <Cell key={i} fill={i === rows.length - 1 ? ACC_LIGHT : ACC} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** The selected period against the comparison period, one pair per row. */
export function PairedBars({ rows, measure, nowLabel, beforeLabel }: {
  rows: { name: string; now: number; before: number }[]; measure: Measure; nowLabel: string; beforeLabel: string;
}) {
  const data = rows.map((r) => ({ ...r, label: r.name.length > 26 ? `${r.name.slice(0, 25)}…` : r.name }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 0 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" tick={TICK} tickLine={false} axisLine={false} tickFormatter={axis(measure)} />
        <YAxis type="category" dataKey="label" tick={{ ...TICK, fontSize: 11 }} tickLine={false} axisLine={false} width={150} interval={0} />
        <Tooltip cursor={{ fill: 'rgba(127,140,240,.08)' }} contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v) => fmt(Number(v), measure)} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="now" name={nowLabel} fill={ACC} radius={5} barSize={10} isAnimationActive={false} />
        <Bar dataKey="before" name={beforeLabel} fill={ACC_LIGHT} radius={5} barSize={10} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Average per day for each weekday; the strongest day is drawn darker. */
export function DowBars({ averages, measure }: { averages: number[]; measure: Measure }) {
  const top = Math.max(...averages);
  const rows = averages.map((value, i) => ({ label: WEEKDAYS[i] ?? '', value }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} />
        <YAxis tick={TICK} tickLine={false} axisLine={false} width={64} tickFormatter={axis(measure)} />
        <Tooltip cursor={{ fill: 'rgba(127,140,240,.08)' }} contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v) => `${fmt(Number(v), measure)} per day`} />
        <Bar dataKey="value" name="Average" radius={[8, 8, 0, 0]} maxBarSize={46} isAnimationActive={false}>
          {rows.map((r, i) => <Cell key={i} fill={r.value === top && top > 0 ? ACC : ACC_LIGHT} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Channels with sales each month (bars) and the average ticket (line). */
export function ActiveChart({ data, activeLabel, ticketLabel }: { data: ActiveMonth[]; activeLabel: string; ticketLabel: string }) {
  const rows = data.map((d) => ({ label: monthName(d.month), active: d.active, ticket: Math.round(d.ticket) }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} />
        <YAxis yAxisId="a" tick={TICK} tickLine={false} axisLine={false} width={40} allowDecimals={false} />
        <YAxis yAxisId="t" orientation="right" tick={TICK} tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => `₹${num(v)}`} />
        <Tooltip contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v, name) => (name === ticketLabel ? `₹${num(Number(v))}` : String(v))} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        <Bar yAxisId="a" dataKey="active" name={activeLabel} fill={ACC_LIGHT} radius={[8, 8, 0, 0]} maxBarSize={46} isAnimationActive={false} />
        <Line yAxisId="t" type="monotone" dataKey="ticket" name={ticketLabel} stroke="#e5337a" strokeWidth={2.5} dot={{ r: 4 }} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export interface Bubble { name: string; x: number; y: number; z: number; color: string }

/** Volume (x) against ticket size (y), sized by total; both axes logarithmic. */
/** Round numbers (1, 2, 5 x 10^n) spanning [lo, hi], one step beyond each end,
 *  so a logarithmic axis reads in values people recognise. */
function niceTicks(lo: number, hi: number, steps: number[]): number[] {
  if (!(lo > 0) || !(hi >= lo)) return [1, 10];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)) + 1; e++) {
    for (const s of steps) out.push(s * 10 ** e);
  }
  const below = out.filter((v) => v <= lo).at(-1) ?? out[0] ?? 1;
  const above = out.find((v) => v >= hi) ?? out.at(-1) ?? 10;
  return out.filter((v) => v >= below && v <= above);
}

export function BubbleMap({ points, xLabel, yLabel }: { points: Bubble[]; xLabel: string; yLabel: string }) {
  const sizeOf = (z: number) => z;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const xTicks = niceTicks(Math.min(...xs), Math.max(...xs), [1]);
  const yTicks = niceTicks(Math.min(...ys), Math.max(...ys), [1, 2, 5]);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 10, right: 16, bottom: 18, left: 8 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="x" name={xLabel} scale="log" domain={[xTicks[0] ?? 1, xTicks.at(-1) ?? 10]} ticks={xTicks} allowDataOverflow tick={TICK} tickLine={false} axisLine={false}
          tickFormatter={(v: number) => num(v)} label={{ value: xLabel, position: 'insideBottom', offset: -8, fill: '#7b8099', fontSize: 11.5 }} />
        <YAxis type="number" dataKey="y" name={yLabel} scale="log" domain={[yTicks[0] ?? 1, yTicks.at(-1) ?? 10]} ticks={yTicks} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} width={64}
          tickFormatter={(v: number) => `₹${num(v)}`} />
        <ZAxis type="number" dataKey="z" range={[70, 1100]} name="Total" />
        <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
          const p = payload?.[0]?.payload as Bubble | undefined;
          if (!p) return null;
          return (
            <div style={{ ...TIP_STYLE, lineHeight: 1.5 }}>
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              <div>{xLabel}: {num(p.x)}</div>
              <div>{yLabel}: ₹{num(p.y)}</div>
              <div>Total: {inr(sizeOf(p.z))}</div>
            </div>
          );
        }} />
        <Scatter data={points} isAnimationActive={false}>
          {points.map((p) => <Cell key={p.name} fill={p.color} fillOpacity={0.75} stroke={p.color} />)}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}

/** One stacked bar per month, one segment per business line. */
export function StackedMonthBars({ months, series, measure }: {
  months: { month: string; values: Record<string, number> }[];
  series: { name: string; color: string }[]; measure: Measure;
}) {
  const rows = months.map((m) => ({ label: monthName(m.month), ...m.values }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} />
        <YAxis tick={TICK} tickLine={false} axisLine={false} width={64} tickFormatter={axis(measure)} />
        <Tooltip cursor={{ fill: 'rgba(127,140,240,.08)' }} contentStyle={TIP_STYLE} labelStyle={TIP_LABEL} itemStyle={TIP_ITEM} formatter={(v) => fmt(Number(v), measure)} />
        <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
        {series.map((s) => <Bar key={s.name} dataKey={s.name} stackId="lines" fill={s.color} maxBarSize={46} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}
