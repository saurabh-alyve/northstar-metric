/* One dashboard, driven by a DashboardConfig. D2C and Alliances are two configs of
   this page: same filters, same widgets, different queries and wording. Every
   number is a catalogue query run through the warehouse transport; nothing is
   computed from bundled data. */

import { useEffect, useMemo, useState } from 'react';
import { Card, Seg, Skeleton } from '../components/ui';
import { FilterBar, type FilterField } from '../components/FilterBar';
import { presetRange, type PresetId } from '../presets';
import { HeatTable, Kpis, RankBars, SummaryTable, Takeaways, type Kpi, type RankItem } from '../components/blocks';
import { ActiveChart, BubbleMap, DowBars, MonthBars, PairedBars, TrendChart, type Bubble } from '../components/charts';
import type { Option } from '../components/MultiSelect';
import { GREY, PALETTE, type DashboardConfig } from '../config/dashboards';
import {
  activeByMonth, activeCount, alignTrend, autoGran, dowAverages, effectiveGran, heatRows, monthTotals,
  parseDim, parseMonthly, pick, sumWin, takeaways, topWithOthers, type Gran,
} from '../analysis';
import { daysBetween, fmtDate, fyStart, monthsBetween, today } from '../dates';
import { fmt, inr, n, num, type Measure } from '../format';
import { compareOf, scanAll, trailingYear, windowsFor, type CompareId, type Range } from '../windows';
import { useRows } from '../useRows';
import { setChatScope } from '../chatScope';

const plural = (word: string): string => {
  const w = word.toLowerCase();
  return w.endsWith('y') ? `${w.slice(0, -1)}ies` : `${w}s`;
};

export function Dashboard({ config }: { config: DashboardConfig }) {
  const asOf = useMemo(() => today(), []);
  const [range, setRange] = useState<Range>(() => presetRange('fy', asOf));
  const [preset, setPreset] = useState<PresetId | null>('fy');
  const [measure, setMeasure] = useState<Measure>('money');
  const [granChoice, setGranChoice] = useState<Gran | null>(null);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [compare, setCompare] = useState<CompareId>('mom');

  /* Tell the chat what is on screen, so its answers match this page. */
  useEffect(() => {
    setChatScope({ dashboard: config.id, range, compare, measure, selected, asOf });
  }, [config.id, range, compare, measure, selected, asOf]);
  useEffect(() => () => setChatScope(null), []);

  const days = daysBetween(range.from, range.to);
  const gran = effectiveGran(granChoice ?? autoGran(days), days);
  const w = useMemo(() => windowsFor(range, compare), [range, compare]);
  const year = useMemo(() => trailingYear(asOf), [asOf]);
  const cmpRange: Range = { from: w.cmp_from, to: w.cmp_to };
  const cmp = compareOf(compare);
  const dimFilter = config.filters[0];

  const filterParams = Object.fromEntries(config.filters.map((f) => [f.param, selected[f.id] ?? []]));
  const base = { ...filterParams };
  const mainParams = { ...base, ...w, ...scanAll(w) };
  const curScan = { scan_from: range.from, scan_to: range.to };

  const byDim = useRows(config.keys.byDim, mainParams);
  const trendCur = useRows(config.keys.trend, { ...base, ...curScan, gran });
  const trendCmp = useRows(config.keys.trend, { ...base, scan_from: cmpRange.from, scan_to: cmpRange.to, gran });
  const monthly = useRows(config.keys.monthly, { ...base, ...year });
  const dow = useRows(config.keys.dow, { ...base, ...curScan });
  const orderBy = measure === 'money' ? 'gwp' : 'orders';
  const listA = useRows(config.lists[0]?.key ?? null, { ...base, ...curScan, order_by: orderBy });
  const listB = useRows(config.lists[1]?.key ?? null, { ...base, ...curScan, order_by: orderBy });
  const listResults = [listA, listB];
  const optionA = useRows(config.filters[0]?.options.kind === 'query' ? config.filters[0].options.key : null, { ...year });
  const optionB = useRows(config.filters[1]?.options.kind === 'query' ? config.filters[1].options.key : null, { ...year });
  const optionC = useRows(config.filters[2]?.options.kind === 'query' ? config.filters[2].options.key : null, { ...year });
  const optionResults = [optionA, optionB, optionC];

  /* Filter options: fixed lists as given, query-backed ones ranked by revenue. */
  const fields: FilterField[] = config.filters.map((f, i) => {
    const rows = optionResults[i]?.rows;
    const options: Option[] = f.options.kind === 'static'
      ? f.options.values.map((name) => ({ name, color: config.colors?.[name] }))
      : (rows ?? []).map((r, rank) => ({ name: String(r.name), weight: n(r.gwp), color: config.colors ? undefined : rank < PALETTE.length ? PALETTE[rank] : GREY }));
    return { id: f.id, label: f.label, searchable: f.searchable, allLabel: `All ${plural(f.label)}`, options, selected: selected[f.id] ?? [] };
  });

  /* A name's colour: fixed for categories, by revenue rank for channels. */
  const rankColors = useMemo(() => {
    const m = new Map<string, string>();
    const rows = optionA.rows;
    if (!config.colors && rows) rows.forEach((r, i) => m.set(String(r.name), i < PALETTE.length ? (PALETTE[i] ?? GREY) : GREY));
    return m;
  }, [config.colors, optionA.rows]);
  const colorOf = (name: string): string => (config.colors ? config.colors[name] ?? GREY : rankColors.get(name) ?? GREY);

  const dim = useMemo(() => (byDim.rows ? parseDim(byDim.rows) : []), [byDim.rows]);
  const cur = sumWin(dim, 'cur');
  const before = sumWin(dim, 'cmp');
  const cmpDays = daysBetween(w.cmp_from, w.cmp_to);

  const errors = [byDim, trendCur, trendCmp, monthly, dow, ...listResults].map((r) => r.error).filter((e): e is string => !!e);
  const blocked = errors.some((e) => e === 'NOT_AUTHORIZED');

  const pickRange = (r: Range, p: PresetId | null) => { setRange(r); setPreset(p); setGranChoice(null); };
  const toggle = (id: string, name: string) =>
    setSelected((s) => {
      const cur = s[id] ?? [];
      return { ...s, [id]: cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name] };
    });

  const kpis: Kpi[] = [
    { label: config.words.moneyChip, value: inr(cur.g), tip: config.words.moneyTip, now: cur.g, before: before.g },
    { label: config.words.count, value: num(cur.o), tip: config.words.countTip, now: cur.o, before: before.o },
    { label: config.words.ticket, value: inr(cur.o ? cur.g / cur.o : 0, 1), tip: `${config.words.money} divided by number of ${plural(config.words.unit)}: the typical amount per ${config.words.unit}.`, now: cur.o ? cur.g / cur.o : 0, before: before.o ? before.g / before.o : 0 },
    { label: config.words.perDay, value: fmt(pick(cur, measure) / days, measure, 1), tip: `${measure === 'money' ? config.words.money : config.words.count} divided by the number of days in the period.`, now: pick(cur, measure) / days, before: pick(before, measure) / cmpDays },
    ...(config.extras.activeChannels ? [{ label: `Active ${config.dim.plural}`, value: num(activeCount(dim, 'cur')), tip: `${config.dim.plural[0]?.toUpperCase()}${config.dim.plural.slice(1)} that sold at least one ${config.words.unit} in the selected period.`, now: activeCount(dim, 'cur'), before: activeCount(dim, 'cmp') }] : []),
  ];

  const trend = useMemo(
    () => alignTrend(trendCur.rows ?? [], trendCmp.rows, range, cmpRange, gran, measure),
    // cmpRange is derived from range and compare
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trendCur.rows, trendCmp.rows, range, compare, gran, measure],
  );

  const totalMeasure = pick(cur, measure);
  const split = topWithOthers(dim, measure, config.topN);
  const dimSelected = selected[dimFilter?.id ?? ''] ?? [];
  const splitItems: RankItem[] = [
    ...split.shown.map((r) => ({ name: r.name, value: pick(r.cur, measure), share: totalMeasure ? pick(r.cur, measure) / totalMeasure : 0, color: colorOf(r.name), selected: dimSelected.includes(r.name) })),
    ...(split.rest.length ? [{ name: `All other (${split.rest.length} ${config.dim.plural})`, value: split.restValue, share: totalMeasure ? split.restValue / totalMeasure : 0, color: GREY, plain: true }] : []),
  ];

  const paired = dim.filter((r) => r.cur.g > 0 || r.cmp.g > 0 || r.cur.o > 0 || r.cmp.o > 0)
    .sort((a, b) => pick(b.cur, measure) + pick(b.cmp, measure) - pick(a.cur, measure) - pick(a.cmp, measure))
    .slice(0, 10)
    .map((r) => ({ name: r.name, now: pick(r.cur, measure), before: pick(r.cmp, measure) }));

  const monthRows = useMemo(() => parseMonthly(monthly.rows ?? []), [monthly.rows]);
  const months = monthsBetween(year.scan_from, year.scan_to);
  const heat = heatRows(monthRows, months, measure, config.heatRows);
  const averages = dowAverages(dow.rows ?? [], range.from, range.to, measure);

  const bubbles: Bubble[] = config.extras.bubble
    ? dim.filter((r) => r.cur.o > 0 && r.cur.g > 0).sort((a, b) => b.cur.g - a.cur.g).slice(0, 25)
      .map((r) => ({ name: r.name, x: r.cur.o, y: r.cur.g / r.cur.o, z: r.cur.g, color: colorOf(r.name) }))
    : [];

  const ready = byDim.rows !== null;
  const takeawayWords = { noun: config.dim.singular, money: config.words.money.toLowerCase(), unit: config.words.unit, concentration: config.extras.concentration, minForTicket: config.minForTicket, compare: cmp.phrase };
  const caption = `vs ${cmp.phrase}`;
  const noun = config.dim.title;

  return (
    <div className="dash">
      <div className="title">
        <div>
          <h1>{config.title}</h1>
          <div className="sub">{config.subtitle} · as of {fmtDate(asOf)}</div>
        </div>
        <span className="pill">FY {fyStart(asOf).slice(0, 4)}–{String(Number(fyStart(asOf).slice(0, 4)) + 1).slice(2)}</span>
      </div>

      <FilterBar
        range={range} preset={preset} onPreset={(p) => pickRange(presetRange(p, asOf), p)} onRange={(r) => pickRange(r, null)}
        measure={measure} onMeasure={setMeasure} compare={compare} onCompare={setCompare} moneyLabel={config.words.money} countLabel={config.words.count}
        fields={fields} onField={(id, next) => setSelected((s) => ({ ...s, [id]: next }))}
        onReset={() => { setSelected({}); setMeasure('money'); setCompare('mom'); pickRange(presetRange('fy', asOf), 'fy'); }}
      />

      {blocked && <div className="err">Your account is not authorised to run these queries. Ask an admin for the BI access permission, or sign out and use another account.</div>}
      {!blocked && errors.length > 0 && <div className="err">Some data could not be loaded: {errors[0]}</div>}

      {ready ? <Kpis items={kpis} caption={caption} /> : <div style={{ margin: '8px 0 16px' }}><Skeleton height={110} failed={errors.length > 0} /></div>}

      <Card title="Key takeaways" tip="Plain-language highlights worked out from the filters you have chosen." note="Updates automatically with your filters" className="mb">
        {ready ? <Takeaways items={takeaways(dim, takeawayWords)} /> : <Skeleton height={90} failed={errors.length > 0} />}
      </Card>

      <div className="row r21" style={{ marginTop: 16 }}>
        <Card title={`${measure === 'money' ? config.words.money : config.words.count} over time`}
          tip="How sales moved over time for your selected filters. The dotted line is the same dates a day, week, month or year earlier, as chosen in Compare with."
          note={`${fmtDate(range.from)} – ${fmtDate(range.to)} · dotted line = same dates ${cmp.phrase}`}
          actions={<Seg value={gran} onChange={setGranChoice} label="Granularity" options={[{ id: 'day', label: 'Daily' }, { id: 'week', label: 'Weekly' }, { id: 'month', label: 'Monthly' }]} />}>
          <div className="chart tall">{trendCur.rows ? <TrendChart points={trend} measure={measure} gran={gran} name="Selected period" compareName={`Same dates ${cmp.phrase}`} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
        </Card>
        <Card title={config.dim.singular === 'channel' ? 'Top channels' : `${noun} split`}
          tip={config.dim.singular === 'channel' ? 'The biggest channels in your selected period. Click a bar to filter the whole dashboard to that channel.' : 'How the selected measure is split between categories. Click a bar to filter.'}
          note="Selected period · click a bar to filter">
          {ready ? <RankBars items={splitItems} measure={measure} empty="No sales for this selection."
            onPick={dimFilter ? (name) => toggle(dimFilter.id, name) : undefined} /> : <Skeleton height={300} failed={errors.length > 0} />}
        </Card>
      </div>

      <div className="row r11">
        <Card title="Month by month" tip="Total for each of the last twelve months. The latest month is still in progress." note="The last, lighter bar is the current month so far">
          <div className="chart tall">{monthly.rows ? <MonthBars data={monthTotals(monthRows, year.scan_from, year.scan_to, measure)} measure={measure} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
        </Card>
        <Card title={`Selected period vs same dates ${cmp.phrase}`} tip="Compares the selected date range with the same dates a day, week, month or year earlier, as chosen in Compare with, for the biggest rows." note={`A fair like-for-like comparison, by ${config.dim.singular}`}>
          <div className="chart tall">{ready ? <PairedBars rows={paired} measure={measure} nowLabel="Selected period" beforeLabel={`Same dates ${cmp.phrase}`} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
        </Card>
      </div>

      <div className="row r12">
        <Card title="Busiest days of the week" tip="Average per day, for each weekday, in the selected period. It shows which days are busiest." note="Average per day in the selected period">
          <div className="chart">{dow.rows ? <DowBars averages={averages} measure={measure} /> : <Skeleton height={280} failed={errors.length > 0} />}</div>
        </Card>
        <Card title={`${noun} by month`} tip="The selected measure for the biggest rows in each of the last twelve months. Darker means that month was the row's best. Not affected by the date range filter." note={`Darker = that ${config.dim.singular}'s strongest months`}>
          {monthly.rows ? <HeatTable rows={heat} months={months} measure={measure} colorOf={colorOf} /> : <Skeleton height={280} failed={errors.length > 0} />}
        </Card>
      </div>

      {config.extras.bubble && (
        <div className="row r11">
          <Card title="Volume vs ticket size" tip={`Each bubble is a ${config.dim.singular}. Further right means more ${plural(config.words.unit)}, higher up means a bigger average ${config.words.unit}, and a larger bubble means more total ${config.words.money.toLowerCase()}. Both axes are on a log scale.`}
            note={`Right = more ${plural(config.words.unit)} · Up = bigger ${config.words.unit} · Bubble = total ${config.words.money.toLowerCase()}`}>
            <div className="chart tall">{ready ? <BubbleMap points={bubbles} xLabel={`${config.words.count} sold`} yLabel={`${config.words.money} per ${config.words.unit}`} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
          </Card>
          <Card title={`Active ${config.dim.plural} and ticket size`} tip={`Bars: how many ${config.dim.plural} sold at least one ${config.words.unit} in the month. Line: average ${config.words.unit} size that month.`}
            note={`Bars = ${config.dim.plural} with sales · Line = average ${config.words.unit} size`}>
            <div className="chart tall">{monthly.rows ? <ActiveChart data={activeByMonth(monthRows, months)} activeLabel={`Active ${config.dim.plural}`} ticketLabel={`${config.words.money} per ${config.words.unit}`} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
          </Card>
        </div>
      )}

      {config.lists.length > 0 && (
        <div className="row r11">
          {config.lists.map((list, i) => {
            const rows = listResults[i]?.rows ?? null;
            const picked = selected[list.filterId] ?? [];
            const all = (rows ?? []).map((r) => ({ name: String(r.name), value: measure === 'money' ? n(r.gwp) : n(r.orders), top: String(r.top_category ?? '') }));
            const head = all.slice(0, 8);
            for (const p of picked) { const f = all.find((x) => x.name === p); if (f && !head.includes(f)) head.push(f); }
            const items: RankItem[] = head.map((x) => ({ name: x.name, value: x.value, color: colorOf(x.top), selected: picked.includes(x.name) }));
            return (
              <Card key={list.id} title={list.title} tip={list.tip} note="Selected period · click a bar to filter">
                {rows ? <RankBars items={items} measure={measure} empty="No data for this selection." onPick={(name) => toggle(list.filterId, name)} /> : <Skeleton height={300} failed={errors.length > 0} />}
              </Card>
            );
          })}
        </div>
      )}

      <Card title={`${noun} summary`} tip={`One row per ${config.dim.singular} for the selected period, set against the same dates ${cmp.phrase}.`} note="Click a column name to sort">
        {ready ? <SummaryTable rows={dim} nameLabel={noun} moneyLabel={config.words.money} countLabel={config.words.count} ticketLabel={config.words.ticket} compare={cmp} colorOf={colorOf} /> : <Skeleton height={260} failed={errors.length > 0} />}
      </Card>

      <p className="foot">{config.words.money} is the total {config.dim.singular === 'channel' ? 'premium of policies sold' : 'money collected from paid orders'}. Figures in ₹. Live from the warehouse, as of {fmtDate(asOf)}. Ranges can be any dates; periods with no data show as zero.</p>
    </div>
  );
}
