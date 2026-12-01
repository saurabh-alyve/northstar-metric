/* Financial-year targets, read from public/config/targets.json, and how the year
   to date is pacing against them. Pacing is linear: by a given day the year is
   expected to have reached the share of its target that the elapsed days are of
   the whole year. */

import { useEffect, useState } from 'react';
import { addDays, daysBetween, fyStart } from './dates';

export interface DashboardTargets { total: number | null; rows: Record<string, number | null> }
type TargetsFile = Record<string, Record<string, DashboardTargets> | string>;

/** "2026-27" for any date in the year that starts 1 April 2026. */
export const fyLabel = (asOf: string): string => {
  const y = Number(fyStart(asOf).slice(0, 4));
  return `${y}-${String(y + 1).slice(2)}`;
};

let cache: Promise<TargetsFile> | null = null;
const load = (): Promise<TargetsFile> => {
  cache ??= fetch('/config/targets.json').then((r) => (r.ok ? (r.json() as Promise<TargetsFile>) : {})).catch(() => ({}));
  return cache;
};

/** This year's targets for one dashboard, or null when none are configured. */
export function useTargets(dashboard: string, asOf: string): DashboardTargets | null {
  const [state, setState] = useState<DashboardTargets | null>(null);
  useEffect(() => {
    let cancelled = false;
    void load().then((file) => {
      const year = file[fyLabel(asOf)];
      const t = typeof year === 'object' ? year[dashboard] : undefined;
      if (!cancelled) setState(t ?? null);
    });
    return () => { cancelled = true; };
  }, [dashboard, asOf]);
  return state;
}

export interface Pacing {
  target: number;
  actual: number;
  /** actual / target. */
  achieved: number;
  /** Where a straight line to the target would be by today. */
  expected: number;
  /** actual / expected: above 1 is ahead of pace. */
  pace: number;
  daysLeft: number;
  /** What each remaining day must bring to reach the target. */
  requiredPerDay: number;
  /** What each day has brought so far this year. */
  actualPerDay: number;
}

export function pacing(target: number, actual: number, asOf: string): Pacing {
  const start = fyStart(asOf);
  const end = addDays(`${Number(start.slice(0, 4)) + 1}-04-01`, -1);
  const total = daysBetween(start, end);
  const elapsed = daysBetween(start, asOf);
  const daysLeft = total - elapsed;
  const expected = (target * elapsed) / total;
  return {
    target, actual,
    achieved: target ? actual / target : 0,
    expected,
    pace: expected ? actual / expected : 0,
    daysLeft,
    requiredPerDay: daysLeft > 0 ? Math.max(0, target - actual) / daysLeft : 0,
    actualPerDay: elapsed ? actual / elapsed : 0,
  };
}
