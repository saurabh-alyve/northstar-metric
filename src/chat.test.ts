import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatScope } from './chatScope';

const runQuery = vi.fn();
vi.mock('./warehouse', () => ({ runQuery: (...args: unknown[]) => runQuery(...args) }));

const { askChat, compareFrom, entityIn, measureFrom } = await import('./chat');
const { DASHBOARDS } = await import('./config/dashboards');

const scope: ChatScope = {
  dashboard: 'd2c', range: { from: '2026-04-01', to: '2026-10-28' }, compare: 'mom', measure: 'money', selected: {}, asOf: '2026-10-28',
};

const dimRow = (name: string, cur: [number, number], cmp: [number, number]) => ({
  name, cur_orders: cur[0], cur_gwp: cur[1], cmp_orders: cmp[0], cmp_gwp: cmp[1],
});
const BY_CATEGORY = [
  dimRow('Cult', [100, 1000], [80, 800]),
  dimRow('Cult Pro + OnePass', [2, 20], [0, 0]),
  dimRow('Voluntary', [40, 400], [60, 900]),
  dimRow('KLI', [10, 100], [10, 100]),
];

beforeEach(() => {
  runQuery.mockReset();
  runQuery.mockImplementation(async (key: string) => {
    if (key === 'northstar_d2c_by_category') return BY_CATEGORY;
    if (key === 'northstar_d2c_monthly') return [{ month: '2026-10-01', name: 'Cult', orders: 5, gwp: 50 }, { month: '2026-09-01', name: 'Cult', orders: 9, gwp: 90 }];
    if (key === 'northstar_d2c_dow') return [{ dow: 2, orders: 14, gwp: 140 }];
    if (key === 'northstar_d2c_top_programs') return [{ name: 'IBM Wellness', orders: 3, gwp: 300, top_category: 'Cult' }];
    return [];
  });
});

describe('reading the question', () => {
  it('lets the question pick the comparison, else keeps the page choice', () => {
    expect(compareFrom('revenue year on year', 'mom')).toBe('yoy');
    expect(compareFrom('orders vs last week', 'mom')).toBe('wow');
    expect(compareFrom('how did we do yesterday', 'mom')).toBe('dod');
    expect(compareFrom('top categories', 'wow')).toBe('wow');
  });

  it('reads orders versus money, else keeps the page choice', () => {
    const cfg = DASHBOARDS.d2c!;
    expect(measureFrom('how many orders', cfg, 'money')).toBe('count');
    expect(measureFrom('total revenue', cfg, 'count')).toBe('money');
    expect(measureFrom('orders and revenue', cfg, 'count')).toBe('count');
    expect(measureFrom('top categories', cfg, 'money')).toBe('money');
  });

  it('names the longest matching category, so Cult Pro + OnePass is not read as Cult', () => {
    const names = ['Cult', 'Cult Pro + OnePass', 'KLI'];
    expect(entityIn('how is cult pro + onepass doing', names)).toBe('Cult Pro + OnePass');
    expect(entityIn('how is cult doing', names)).toBe('Cult');
    expect(entityIn('top categories', names)).toBeNull();
  });
});

describe('askChat', () => {
  it('greets with what it can answer, and runs no query', async () => {
    const r = await askChat(scope, 'hi');
    expect(r.answer).toContain('Sales Performance');
    expect(r.suggestions?.length).toBeGreaterThan(3);
    expect(runQuery).not.toHaveBeenCalled();
  });

  it('asks the dashboard\'s own query with the dashboard\'s own parameters', async () => {
    await askChat({ ...scope, selected: { categories: ['Cult'] } }, 'revenue');
    const [key, params] = runQuery.mock.calls[0] as [string, Record<string, unknown>];
    expect(key).toBe('northstar_d2c_by_category');
    expect(params).toMatchObject({ from: '2026-04-01', to: '2026-10-28', cmp_from: '2026-03-01', cmp_to: '2026-09-28', categories: ['Cult'], communities: [], products: [] });
  });

  it('answers a total with its change against the comparison period', async () => {
    const r = await askChat(scope, 'total revenue');
    expect(r.answer).toContain('**₹1.5K**');
    expect(r.answer).toContain('down **15.6%** on the same dates a month earlier');
  });

  it('moves the comparison when the question names one', async () => {
    const r = await askChat(scope, 'revenue year on year');
    const [, params] = runQuery.mock.calls[0] as [string, Record<string, unknown>];
    expect(params).toMatchObject({ cmp_from: '2025-04-01', cmp_to: '2025-10-28' });
    expect(r.answer).toContain('YoY');
    expect(r.answer).toContain('a year earlier');
  });

  it('answers about a category by name', async () => {
    const r = await askChat(scope, 'how is Cult doing');
    expect(r.answer).toContain('**Cult**');
    expect(r.rows?.map((x) => x.label)).toContain('Orders');
  });

  it('ranks the categories, with a bar chart', async () => {
    const r = await askChat(scope, 'top categories');
    expect(r.rows?.[0]?.label).toBe('Cult');
    expect(r.charts?.[0]).toMatchObject({ type: 'bar', format: 'inr' });
  });

  it('names who grew most and who fell most', async () => {
    const r = await askChat(scope, 'fastest growing category');
    expect(r.answer).toContain('**Cult** grew most');
    expect(r.answer).toContain('**Voluntary** fell most');
    expect(r.charts?.[0]?.data.find((p) => p.label === 'Voluntary')?.text).toContain('−');
  });

  it('reports a share split as a donut', async () => {
    const r = await askChat(scope, 'category share');
    expect(r.answer).toContain('top 3');
    expect(r.charts?.[0]?.type).toBe('donut');
  });

  it('reads the monthly trend and the weekday pattern from their own queries', async () => {
    const t = await askChat(scope, 'monthly trend');
    expect(runQuery.mock.calls.some((c) => c[0] === 'northstar_d2c_monthly')).toBe(true);
    expect(t.charts?.[0]?.data.length).toBe(12);
    const d = await askChat(scope, 'busiest day of the week');
    expect(d.answer).toContain('**Tuesday**');
  });

  it('lists top programs through the dashboard\'s program query, ordered by the measure', async () => {
    const r = await askChat(scope, 'top programs');
    const call = runQuery.mock.calls.find((c) => c[0] === 'northstar_d2c_top_programs') as [string, Record<string, unknown>];
    expect(call[1]).toMatchObject({ scan_from: '2026-04-01', scan_to: '2026-10-28', order_by: 'gwp' });
    expect(r.rows?.[0]?.label).toBe('IBM Wellness');
  });

  it('gives a snapshot with the KPIs and takeaways', async () => {
    const r = await askChat(scope, 'give me a snapshot');
    expect(r.rows?.map((x) => x.label)).toEqual(['Revenue', 'Orders', 'Average order value', 'Average per day']);
    expect(r.blocks?.length).toBeGreaterThan(0);
  });

  it('says what it can do, rather than guess, when it cannot map a question', async () => {
    const r = await askChat(scope, 'what is the weather');
    expect(r.answer).toContain("couldn't map");
    expect(r.suggestions?.length).toBeGreaterThan(3);
  });

  it('refuses a dashboard it does not know, and passes a warehouse failure through', async () => {
    await expect(askChat({ ...scope, dashboard: 'nope' }, 'revenue')).rejects.toThrow('Unknown dashboard');
    runQuery.mockRejectedValueOnce(new Error('NOT_AUTHORIZED'));
    await expect(askChat(scope, 'revenue')).rejects.toThrow('NOT_AUTHORIZED');
  });

  it('answers the Alliances dashboard in its own words', async () => {
    runQuery.mockImplementation(async () => [dimRow('Muthoot', [50, 5000], [40, 4000])]);
    const r = await askChat({ ...scope, dashboard: 'alliances' }, 'total premium');
    expect(r.answer).toContain('Premium');
    expect((runQuery.mock.calls[0] as [string])[0]).toBe('northstar_alliances_by_channel');
  });
});
