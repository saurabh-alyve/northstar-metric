import { describe, expect, it } from 'vitest';
import {
  alignTrend, autoGran, bucketKeys, dowAverages, effectiveGran, heatRows, parseDim, parseMonthly, ranked, sumWin,
  takeaways, topWithOthers, weekdayCounts, activeByMonth, monthTotals, declineAlerts,
} from './analysis';
import { addDays, weekday } from './dates';
import type { Row } from './types';

const dimRow = (name: string, c: [number, number], p: [number, number]): Row => ({
  name, cur_orders: c[0], cur_gwp: c[1], cmp_orders: p[0], cmp_gwp: p[1],
});

const rows = parseDim([
  dimRow('A', [10, 1000], [8, 800]),
  dimRow('B', [30, 600], [20, 300]),
  dimRow('C', [0, 0], [2, 20]),
  dimRow('D', [2, 400], [0, 0]),
]);
const words = { noun: 'channel', money: 'premium', unit: 'policy', concentration: true, minForTicket: 5, compare: 'a month earlier' };

describe('dimension rows', () => {
  it('coerces numeric strings, as ClickHouse sends 64-bit integers', () => {
    const [r] = parseDim([{ name: 'X', cur_orders: '12', cur_gwp: '3.5', cmp_orders: null }]);
    expect(r?.cur).toEqual({ o: 12, g: 3.5 });
    expect(r?.cmp).toEqual({ o: 0, g: 0 });
  });

  it('sums a window and ranks only rows that sold something', () => {
    expect(sumWin(rows, 'cur')).toEqual({ o: 42, g: 2000 });
    expect(ranked(rows, 'cur', 'money').map((r) => r.name)).toEqual(['A', 'B', 'D']);
    expect(ranked(rows, 'cur', 'count').map((r) => r.name)).toEqual(['B', 'A', 'D']);
  });

  it('folds everything beyond the limit into one remainder', () => {
    const t = topWithOthers(rows, 'money', 2);
    expect(t.shown.map((r) => r.name)).toEqual(['A', 'B']);
    expect(t.rest.map((r) => r.name)).toEqual(['D']);
    expect(t.restValue).toBe(400);
  });
});

describe('takeaways', () => {
  const lines = takeaways(rows, words);
  const text = lines.map((l) => l.text).join('\n');

  it('names the biggest contributor and the concentration', () => {
    expect(text).toContain('**A** brings in 50% of premium');
    expect(text).toContain('top 3 channels make up **100%**');
  });

  it('only names a highest ticket among rows with enough volume', () => {
    expect(text).toContain('**A** at about');
    expect(text).toContain('5+ policies');
    expect(text).not.toContain('**D** at about');
  });

  it('finds the fastest grower and the biggest decline against the comparison period', () => {
    expect(text).toContain('**D** is the fastest grower: up ₹400 on the same dates a month earlier.');
    expect(text).toContain('**C** needs attention: down ₹20 on the same dates a month earlier.');
  });

  it('summarises the selected period overall, tone following the direction', () => {
    const overall = lines.find((l) => l.text.startsWith('Against the same dates'));
    expect(overall?.text).toContain('the selected period is up **78.6%**');
    expect(overall?.tone).toBe('good');
  });

  it('says so, rather than inventing numbers, when nothing sold', () => {
    expect(takeaways([], words)[0]?.text).toBe('No sales for this selection.');
  });

  it('leaves out the concentration line when the dashboard does not want it', () => {
    expect(takeaways(rows, { ...words, concentration: false }).map((l) => l.text).join()).not.toContain('top 3');
  });
});

describe('comparison takeaway', () => {
  it('measures the selected period against the comparison period', () => {
    const text = takeaways(rows, words).map((l) => l.text).join('\n');
    expect(text).toContain('Against the same dates a month earlier, the selected period is up **78.6%** (₹2.0K vs ₹1.1K).');
  });

  it('names the step it was asked to use', () => {
    const text = takeaways(rows, { ...words, compare: 'a year earlier' }).map((l) => l.text).join('\n');
    expect(text).toContain('Against the same dates a year earlier');
  });

  it('says nothing when there was no business in the comparison period', () => {
    const none = parseDim([dimRow('A', [10, 1000], [0, 0])]);
    expect(takeaways(none, words).map((l) => l.text).join('\n')).not.toContain('Against the same dates');
  });
});

describe('time series', () => {
  it('picks a sensible granularity for the length of the range', () => {
    expect([autoGran(30), autoGran(100), autoGran(300)]).toEqual(['day', 'week', 'month']);
    expect(effectiveGran('day', 2000)).toBe('week');
    expect(effectiveGran('day', 30)).toBe('day');
  });

  it('lists every bucket so quiet days show as zero', () => {
    expect(bucketKeys('2026-10-01', '2026-10-03', 'day')).toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);
    expect(bucketKeys('2026-10-21', '2026-11-03', 'week')).toEqual(['2026-10-19', '2026-10-26', '2026-11-02']);
    expect(bucketKeys('2026-09-15', '2026-11-03', 'month')).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
  });

  it('aligns the comparison period bucket by bucket and zero-fills gaps', () => {
    const cur: Row[] = [{ bucket: '2026-10-02', orders: 5, gwp: 50 }];
    const prev: Row[] = [{ bucket: '2026-09-30', orders: 2, gwp: 20 }];
    const pts = alignTrend(cur, prev, { from: '2026-10-01', to: '2026-10-03' }, { from: '2026-09-28', to: '2026-09-30' }, 'day', 'money');
    expect(pts).toEqual([
      { key: '2026-10-01', cur: 0, cmp: 0 },
      { key: '2026-10-02', cur: 50, cmp: 0 },
      { key: '2026-10-03', cur: 0, cmp: 20 },
    ]);
  });

  it('reports no comparison series at all when none was fetched', () => {
    const pts = alignTrend([], null, { from: '2026-10-01', to: '2026-10-02' }, { from: '2026-09-29', to: '2026-09-30' }, 'day', 'count');
    expect(pts.every((p) => p.cmp === null)).toBe(true);
  });
});

describe('weekdays', () => {
  it('counts weekdays by arithmetic, matching a day-by-day count', () => {
    expect(weekdayCounts('2026-10-19', '2026-10-25')).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(weekdayCounts('2026-10-19', '2026-10-21')).toEqual([1, 1, 1, 0, 0, 0, 0]);
    expect(weekdayCounts('2026-10-03', '2026-10-01')).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('agrees with counting day by day, for every start day and length', () => {
    for (let startOffset = 0; startOffset < 7; startOffset++) {
      for (let len = 1; len <= 40; len++) {
        const from = addDays('2026-10-19', startOffset);
        const to = addDays(from, len - 1);
        const brute: number[] = Array(7).fill(0);
        for (let d = from; d <= to; d = addDays(d, 1)) brute[weekday(d)] = (brute[weekday(d)] ?? 0) + 1;
        expect(weekdayCounts(from, to)).toEqual(brute);
      }
    }
  });

  it('averages per calendar day, not per day that had sales', () => {
    const avg = dowAverages([{ dow: 1, orders: 4, gwp: 400 }], '2026-10-19', '2026-11-01', 'money');
    expect(avg[0]).toBe(200);
    expect(avg[1]).toBe(0);
  });
});

describe('month views', () => {
  const monthly = parseMonthly([
    { month: '2026-09-01', name: 'A', orders: 2, gwp: 20 }, { month: '2026-09-01', name: 'B', orders: 1, gwp: 5 },
    { month: '2026-10-01', name: 'A', orders: 3, gwp: 30 }, { month: '2026-10-01', name: 'C', orders: 0, gwp: 0 },
  ]);
  const months = ['2026-08-01', '2026-09-01', '2026-10-01'];

  it('totals each month, including months with no rows', () => {
    expect(monthTotals(monthly, '2026-08-15', '2026-10-20', 'money').map((m) => m.value)).toEqual([0, 25, 30]);
  });

  it('folds the tail of the heatmap into an "other" row', () => {
    const h = heatRows(monthly, months, 'money', 1);
    expect(h[0]?.name).toBe('A');
    expect(h[1]).toMatchObject({ other: true, total: 5 });
  });

  it('counts channels that actually sold, and the ticket size', () => {
    const a = activeByMonth(monthly, months);
    expect(a.map((m) => m.active)).toEqual([0, 2, 1]);
    expect(a[2]?.ticket).toBe(10);
  });
});

describe('declineAlerts', () => {
  const mk = (name: string, vals: [string, number][]) => vals.map(([month, g]) => ({ month, name, o: g / 100, g }));
  const data = [
    ...mk('Steady', [['2026-08-01', 100], ['2026-09-01', 100], ['2026-10-01', 100], ['2026-11-01', 95], ['2026-12-01', 1]]),
    ...mk('Falling', [['2026-08-01', 170], ['2026-09-01', 220], ['2026-10-01', 80], ['2026-11-01', 85]]),
    ...mk('Dark', [['2026-08-01', 50], ['2026-09-01', 10], ['2026-10-01', 5]]),
    ...mk('Tiny', [['2026-08-01', 1], ['2026-09-01', 1], ['2026-10-01', 1]]),
  ];

  it('flags drops of 40% or more against the three months before, largest loss first', () => {
    const alerts = declineAlerts(data, '2026-12-01', 'money');
    expect(alerts.map((a) => a.name)).toEqual(['Falling', 'Dark']);
    expect(alerts[0]?.month).toBe('2026-11-01');
    expect(alerts[0]?.change).toBeCloseTo(85 / (470 / 3) - 1);
  });

  it('marks a row that sold nothing in the last month as gone dark', () => {
    expect(declineAlerts(data, '2026-12-01', 'money').find((a) => a.name === 'Dark')?.dark).toBe(true);
  });

  it('ignores immaterial rows and the in-progress month', () => {
    const alerts = declineAlerts(data, '2026-12-15', 'money');
    expect(alerts.some((a) => a.name === 'Tiny' || a.name === 'Steady')).toBe(false);
  });
});
