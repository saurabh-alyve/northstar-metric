/* Turns warehouse rows into what the widgets draw. Pure functions, no React:
   everything the dashboards compute that could be wrong is testable here. */

import { addDays, addMonths, daysBetween, monthStart, monthsBetween, weekStart, weekday } from './dates';
import { inr, n, pct, type Measure } from './format';
import type { Row } from './types';

export interface Win { o: number; g: number }
export type WindowName = 'cur' | 'cmp';

/** One row of the dimension query: a category or channel across two windows. */
export interface DimRow { name: string; cur: Win; cmp: Win }

const win = (r: Row, p: WindowName): Win => ({ o: n(r[`${p}_orders`]), g: n(r[`${p}_gwp`]) });

export const parseDim = (rows: Row[]): DimRow[] =>
  rows.map((r) => ({
    name: String(r.name ?? ''),
    cur: win(r, 'cur'), cmp: win(r, 'cmp'),
  }));

export const sumWin = (rows: DimRow[], p: WindowName): Win =>
  rows.reduce((t, r) => ({ o: t.o + r[p].o, g: t.g + r[p].g }), { o: 0, g: 0 });

/** The selected measure out of a window. */
export const pick = (w: Win, m: Measure): number => (m === 'money' ? w.g : w.o);

/** Rows with any sales in the window, ranked by the measure. */
export const ranked = (rows: DimRow[], p: WindowName, m: Measure): DimRow[] =>
  rows.filter((r) => r[p].o > 0 || r[p].g > 0).sort((a, b) => pick(b[p], m) - pick(a[p], m));

export const activeCount = (rows: DimRow[], p: WindowName): number =>
  rows.filter((r) => r[p].o > 0).length;

/* ── Time series ─────────────────────────────────────────────────────────── */

export type Gran = 'day' | 'week' | 'month';

/** Day-granularity over a long range would draw thousands of bars. */
export const effectiveGran = (gran: Gran, days: number): Gran =>
  gran === 'day' && days > 1000 ? 'week' : gran;

export const autoGran = (days: number): Gran => (days <= 45 ? 'day' : days <= 120 ? 'week' : 'month');

/** Every bucket key in [from, to], so a quiet day shows as zero rather than vanishing. */
export function bucketKeys(from: string, to: string, gran: Gran): string[] {
  const keys: string[] = [];
  if (gran === 'day') {
    for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
  } else if (gran === 'week') {
    for (let d = weekStart(from); d <= to; d = addDays(d, 7)) keys.push(d);
  } else {
    for (let d = monthStart(from); d <= to; d = addMonths(d, 1)) keys.push(d);
  }
  return keys;
}

export interface TrendPoint { key: string; cur: number; cmp: number | null }

/** The selected period against the comparison period, aligned bucket by bucket. */
export function alignTrend(
  curRows: Row[], cmpRows: Row[] | null, range: { from: string; to: string },
  cmpRange: { from: string; to: string }, gran: Gran, m: Measure,
): TrendPoint[] {
  const col = m === 'money' ? 'gwp' : 'orders';
  const index = (rows: Row[]) => new Map(rows.map((r) => [String(r.bucket), n(r[col])]));
  const cur = index(curRows);
  const other = cmpRows ? index(cmpRows) : null;
  const cmpKeys = other ? bucketKeys(cmpRange.from, cmpRange.to, gran) : [];
  return bucketKeys(range.from, range.to, gran).map((key, i) => {
    const ck = cmpKeys[i];
    return { key, cur: cur.get(key) ?? 0, cmp: other && ck ? (other.get(ck) ?? 0) : null };
  });
}

/* ── Month-based views ───────────────────────────────────────────────────── */

export interface MonthRow { month: string; name: string; o: number; g: number }

export const parseMonthly = (rows: Row[]): MonthRow[] =>
  rows.map((r) => ({ month: String(r.month), name: String(r.name ?? ''), o: n(r.orders), g: n(r.gwp) }));

export function monthTotals(rows: MonthRow[], scanFrom: string, scanTo: string, m: Measure) {
  const months = monthsBetween(scanFrom, scanTo);
  const total = new Map(months.map((k) => [k, 0]));
  for (const r of rows) total.set(r.month, (total.get(r.month) ?? 0) + (m === 'money' ? r.g : r.o));
  return months.map((k) => ({ month: k, value: total.get(k) ?? 0 }));
}

export interface HeatRow { name: string; values: number[]; total: number; other?: boolean }

/** The `top` biggest names by the measure, the rest folded into one row. */
export function heatRows(rows: MonthRow[], months: string[], m: Measure, top: number): HeatRow[] {
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const cells = by.get(r.name) ?? new Map<string, number>();
    cells.set(r.month, (cells.get(r.month) ?? 0) + (m === 'money' ? r.g : r.o));
    by.set(r.name, cells);
  }
  const all = [...by.entries()].map(([name, cells]) => {
    const values = months.map((k) => cells.get(k) ?? 0);
    return { name, values, total: values.reduce((a, b) => a + b, 0) };
  }).sort((a, b) => b.total - a.total);
  const head: HeatRow[] = all.slice(0, top);
  const rest = all.slice(top);
  if (rest.length) {
    const values = months.map((_, i) => rest.reduce((s, r) => s + (r.values[i] ?? 0), 0));
    head.push({ name: `All other (${rest.length})`, values, total: values.reduce((a, b) => a + b, 0), other: true });
  }
  return head;
}

export interface ActiveMonth { month: string; active: number; ticket: number }

/** Channels with at least one sale each month, and that month's average ticket. */
export function activeByMonth(rows: MonthRow[], months: string[]): ActiveMonth[] {
  return months.map((month) => {
    const mine = rows.filter((r) => r.month === month);
    const orders = mine.reduce((s, r) => s + r.o, 0);
    const gwp = mine.reduce((s, r) => s + r.g, 0);
    return { month, active: new Set(mine.filter((r) => r.o > 0).map((r) => r.name)).size, ticket: orders ? gwp / orders : 0 };
  });
}

/* ── Weekdays ────────────────────────────────────────────────────────────── */

/** How many of each weekday (Monday = 0) fall in [from, to]. Arithmetic, not a loop. */
export function weekdayCounts(from: string, to: string): number[] {
  const len = daysBetween(from, to);
  if (len < 1) return Array(7).fill(0);
  const counts: number[] = Array(7).fill(Math.floor(len / 7));
  const w0 = weekday(from);
  for (let i = 0; i < len % 7; i++) {
    const w = (w0 + i) % 7;
    counts[w] = (counts[w] ?? 0) + 1;
  }
  return counts;
}

/** Average per calendar day for each weekday. */
export function dowAverages(rows: Row[], from: string, to: string, m: Measure): number[] {
  const col = m === 'money' ? 'gwp' : 'orders';
  const sums: number[] = Array(7).fill(0);
  for (const r of rows) {
    const i = n(r.dow) - 1;
    if (i >= 0 && i < 7) sums[i] = (sums[i] ?? 0) + n(r[col]);
  }
  const counts = weekdayCounts(from, to);
  return sums.map((s, i) => ((counts[i] ?? 0) ? s / (counts[i] ?? 1) : 0));
}

/* ── Key takeaways ───────────────────────────────────────────────────────── */

export type Tone = 'neutral' | 'amber' | 'good' | 'bad';
/** `**bold**` marks the words to emphasise. */
export interface Takeaway { tone: Tone; text: string }

export interface TakeawayWords {
  /** Singular noun for a row: "category", "channel". */
  noun: string;
  /** What the money measure is called in sentences: "revenue", "premium". */
  money: string;
  /** A unit of one: "order", "policy". */
  unit: string;
  /** Add a top-three concentration line. */
  concentration: boolean;
  /** Smallest volume that counts when naming the highest average ticket. */
  minForTicket: number;
  /** The comparison step in words: "a month earlier". */
  compare: string;
}

const plural = (unit: string): string => (unit.endsWith('y') ? `${unit.slice(0, -1)}ies` : `${unit}s`);

export function takeaways(rows: DimRow[], w: TakeawayWords): Takeaway[] {
  const out: Takeaway[] = [];
  const cur = ranked(rows, 'cur', 'money');
  const total = sumWin(rows, 'cur').g;

  if (total > 0 && cur[0]) {
    const first = cur[0];
    const next = cur[1];
    out.push({
      tone: 'neutral',
      text: `**${first.name}** brings in ${Math.round((first.cur.g / total) * 100)}% of ${w.money} (${inr(first.cur.g)})`
        + (next && next.cur.g > 0 ? `; next is **${next.name}** at ${Math.round((next.cur.g / total) * 100)}%.` : '.'),
    });
    if (w.concentration) {
      const top3 = cur.slice(0, 3).reduce((s, r) => s + r.cur.g, 0);
      out.push({
        tone: 'amber',
        text: `The top 3 ${w.noun}s make up **${Math.round((top3 / total) * 100)}%** of ${w.money}, out of ${cur.length} active.`,
      });
    }
    const spender = cur.filter((r) => r.cur.o >= w.minForTicket)
      .sort((a, b) => b.cur.g / b.cur.o - a.cur.g / a.cur.o)[0];
    if (spender) {
      out.push({
        tone: 'amber',
        text: `Highest ${w.money} per ${w.unit}: **${spender.name}** at about ${inr(spender.cur.g / spender.cur.o, 1)}`
          + (w.minForTicket > 1 ? ` (${plural(w.noun)} with ${w.minForTicket}+ ${plural(w.unit)}).` : '.'),
      });
    }
  } else {
    out.push({ tone: 'neutral', text: 'No sales for this selection.' });
  }

  const moves = rows.map((r) => ({ name: r.name, d: r.cur.g - r.cmp.g })).sort((a, b) => b.d - a.d);
  const up = moves[0];
  const down = moves[moves.length - 1];
  if (up && up.d > 0) {
    out.push({ tone: 'good', text: `**${up.name}** is the fastest grower: up ${inr(up.d)} on the same dates ${w.compare}.` });
  }
  if (down && down.d < 0) {
    out.push({ tone: 'bad', text: `**${down.name}** needs attention: down ${inr(Math.abs(down.d))} on the same dates ${w.compare}.` });
  }
  const selected = sumWin(rows, 'cur').g;
  const before = sumWin(rows, 'cmp').g;
  const against = pct(selected, before);
  if (against !== null) {
    out.push({
      tone: against >= 0 ? 'good' : 'bad',
      text: `Against the same dates ${w.compare}, the selected period is ${against >= 0 ? 'up' : 'down'} **${Math.abs(against).toFixed(1)}%** (${inr(selected)} vs ${inr(before)}).`,
    });
  }
  return out;
}

/** The rows a ranking list shows: the top `limit`, then everything else folded in. */
export function topWithOthers(rows: DimRow[], m: Measure, limit: number): { shown: DimRow[]; rest: DimRow[]; restValue: number } {
  const all = ranked(rows, 'cur', m);
  const rest = all.slice(limit);
  return { shown: all.slice(0, limit), rest, restValue: rest.reduce((s, r) => s + pick(r.cur, m), 0) };
}


/* ── Decline alerts ────────────────────────────────────────────────────────── */

export interface DeclineAlert {
  name: string;
  /** The last complete month (first day). */
  month: string;
  last: number;
  /** Average of the three complete months before it. */
  baseline: number;
  /** last / baseline - 1; -1 when it has gone dark. */
  change: number;
  dark: boolean;
}

/** Rows whose last complete month fell well below the average of the three months
 *  before it, or that sold before and sold nothing in it ("gone dark"). Only
 *  rows that mattered are reported: a baseline of at least `minShare` of the
 *  all-rows baseline. Largest loss first. Uses complete months only, so the
 *  in-progress month never raises an alarm. */
export function declineAlerts(rows: MonthRow[], asOf: string, m: Measure, drop = 0.4, minShare = 0.005): DeclineAlert[] {
  const last = addMonths(monthStart(asOf), -1);
  const before = [addMonths(last, -3), addMonths(last, -2), addMonths(last, -1)];
  const value = (r: MonthRow) => (m === 'money' ? r.g : r.o);
  const byName = new Map<string, { last: number; base: number }>();
  for (const r of rows) {
    const e = byName.get(r.name) ?? { last: 0, base: 0 };
    if (r.month === last) e.last += value(r);
    else if (before.includes(r.month)) e.base += value(r);
    byName.set(r.name, e);
  }
  const totalBase = [...byName.values()].reduce((a, e) => a + e.base / 3, 0);
  const out: DeclineAlert[] = [];
  for (const [name, e] of byName) {
    const baseline = e.base / 3;
    if (baseline <= 0 || baseline < totalBase * minShare) continue;
    const change = e.last / baseline - 1;
    if (change > -drop) continue;
    out.push({ name, month: last, last: e.last, baseline, change, dark: e.last === 0 });
  }
  return out.sort((a, b) => (b.baseline - b.last) - (a.baseline - a.last));
}
