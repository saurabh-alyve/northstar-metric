/* Number formatting: Indian digit grouping, and Cr / L / K money. */

export function inr(v: number, dp = 2): string {
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(dp)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(dp)} L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)}K`;
  return `${s}₹${Math.round(a)}`;
}

export const num = (v: number): string => Math.round(v).toLocaleString('en-IN');

export type Measure = 'money' | 'count';

export const fmt = (v: number, m: Measure, dp?: number): string => (m === 'money' ? inr(v, dp) : num(v));

/** Percentage change, or null when there is nothing to compare against. */
export const pct = (now: number, before: number): number | null =>
  before ? ((now - before) / before) * 100 : null;

/** Coerce a ClickHouse cell (number, numeric string, null) to a number. */
export const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};
