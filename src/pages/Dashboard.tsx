/* One dashboard, driven by a DashboardConfig. D2C and Alliances are two configs of
   this page: same filters, same widgets, different queries and wording. Every
   number is a catalogue query run through the warehouse transport; nothing is
   computed from bundled data. */

import { useMemo, useState } from 'react';
import { Card, Seg, Skeleton } from '../components/ui';
import { FilterBar, type FilterField } from '../components/FilterBar';
import { presetRange, type PresetId } from '../presets';
import { HeatTable, Kpis, RankBars, SummaryTable, Takeaways, type Kpi, type RankItem } from '../components/blocks';
import { ActiveChart, BubbleMap, DowBars, MonthBars, PairedBars, TrendChart, type Bubble } from '../components/charts';
import type { Option } from '../components/MultiSelect';
import { GREY, PALETTE, type DashboardConfig } from '../config/dashboards';
import {
  activeByMonth, activeCount, alignTrend, autoGran, dowAverages, effectiveGran, heatRows, monthTotals,
  parseDim, parseMonthly, pick, ranked, sumWin, takeaways, topWithOthers, type Gran,
} from '../analysis';
import { addMonths, daysBetween, fmtDate, fyStart, monthsBetween, today } from '../dates';
import { fmt, inr, n, num, type Measure } from '../format';
import { scanAll, trailingYear, windowsFor, yearAgo, type Range } from '../windows';
import { useRows } from '../useRows';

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
  const [trendCompare, setTrendCompare] = useState<'prev' | 'ly'>('prev');
  const [monthCompare, setMonthCompare] = useState<'lm' | 'ly'>('lm');

  const days = daysBetween(range.from, range.to);
  const gran = effectiveGran(granChoice ?? autoGran(days), days);
  const w = useMemo(() => windowsFor(range, asOf), [range, asOf]);
  const year = useMemo(() => trailingYear(asOf), [asOf]);
  const prevRange: Range = { from: w.prev_from, to: w.prev_to };
  const dimFilter = config.filters[0];

  const filterParams = Object.fromEntries(config.filters.map((f) => [f.param, selected[f.id] ?? []]));
  const base = { ...filterParams };
  const mainParams = { ...base, ...w, ...scanAll(w) };
  const curScan = { scan_from: range.from, scan_to: range.to };

  const byDim = useRows(config.keys.byDim, mainParams);
  const trendCur = useRows(config.keys.trend, { ...base, ...curScan, gran });
  const compareRange: Range = trendCompare === 'ly' ? yearAgo(range) : prevRange;
  const trendPrev = useRows(config.keys.trend, { ...base, scan_from: compareRange.from, scan_to: compareRange.to, gran });
  const monthly = useRows(config.keys.monthly, { ...base, ...year });
  const lastYear = { scan_from: addMonths(year.scan_from, -12), scan_to: addMonths(year.scan_to, -12) };
  const monthlyLy = useRows(config.keys.monthly, { ...base, ...lastYear });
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
  const prev = sumWin(dim, 'prev');
  const ly = sumWin(dim, 'ly');
  const lyDays = daysBetween(w.ly_from, w.ly_to);

  const errors = [byDim, trendCur, trendPrev, monthly, monthlyLy, dow, ...listResults].map((r) => r.error).filter((e): e is string => !!e);
  const blocked = errors.some((e) => e === 'NOT_AUTHORIZED');

  const pickRange = (r: Range, p: PresetId | null) => { setRange(r); setPreset(p); setGranChoice(null); };
  const toggle = (id: string, name: string) =>
    setSelected((s) => {
      const cur = s[id] ?? [];
      return { ...s, [id]: cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name] };
    });

  const kpis: Kpi[] = [
    { label: config.words.moneyChip, value: inr(cur.g), tip: config.words.moneyTip, now: cur.g, before: prev.g, yoy: ly.g },
    { label: config.words.count, value: num(cur.o), tip: config.words.countTip, now: cur.o, before: prev.o, yoy: ly.o },
    { label: config.words.ticket, value: inr(cur.o ? cur.g / cur.o : 0, 1), tip: `${config.words.money} divided by number of ${plural(config.words.unit)}: the typical amount per ${config.words.unit}.`, now: cur.o ? cur.g / cur.o : 0, before: prev.o ? prev.g / prev.o : 0, yoy: ly.o ? ly.g / ly.o : 0 },
    { label: config.words.perDay, value: fmt(pick(cur, measure) / days, measure, 1), tip: `${measure === 'money' ? config.words.money : config.words.count} divided by the number of days in the period.`, now: pick(cur, measure) / days, before: pick(prev, measure) / days, yoy: pick(ly, measure) / lyDays },
    ...(config.extras.activeChannels ? [{ label: `Active ${config.dim.plural}`, value: num(activeCount(dim, 'cur')), tip: `${config.dim.plural[0]?.toUpperCase()}${config.dim.plural.slice(1)} that sold at least one ${config.words.unit} in the selected period.`, now: activeCount(dim, 'cur'), before: activeCount(dim, 'prev'), yoy: activeCount(dim, 'ly') }] : []),
  ];

  const trend = useMemo(
    () => alignTrend(trendCur.rows ?? [], trendPrev.rows, range, compareRange, gran, measure),
    // compareRange is derived from range and trendCompare
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trendCur.rows, trendPrev.rows, range, trendCompare, gran, measure],
  );

  const totalMeasure = pick(cur, measure);
  const split = topWithOthers(dim, measure, config.topN);
  const dimSelected = selected[dimFilter?.id ?? ''] ?? [];
  const splitItems: RankItem[] = [
    ...split.shown.map((r) => ({ name: r.name, value: pick(r.cur, measure), share: totalMeasure ? pick(r.cur, measure) / totalMeasure : 0, color: colorOf(r.name), selected: dimSelected.includes(r.name) })),
    ...(split.rest.length ? [{ name: `All other (${split.rest.length} ${config.dim.plural})`, value: split.restValue, share: totalMeasure ? split.restValue / totalMeasure : 0, color: GREY, plain: true }] : []),
  ];

  const against = monthCompare === 'ly' ? 'lymtd' : 'lmtd';
  const paired = ranked(dim.filter((r) => r.mtd.g > 0 || r[against].g > 0 || r.mtd.o > 0 || r[against].o > 0), 'mtd', measure)
    .concat(dim.filter((r) => pick(r.mtd, measure) <= 0 && pick(r[against], measure) > 0))
    .sort((a, b) => pick(b.mtd, measure) + pick(b[against], measure) - pick(a.mtd, measure) - pick(a[against], measure))
    .slice(0, 10)
    .map((r) => ({ name: r.name, now: pick(r.mtd, measure), before: pick(r[against], measure) }));

  const monthRows = useMemo(() => parseMonthly(monthly.rows ?? []), [monthly.rows]);
  const months = monthsBetween(year.scan_from, year.scan_to);
  const lyMonthRows = useMemo(() => parseMonthly(monthlyLy.rows ?? []), [monthlyLy.rows]);
  const lyTotals = monthTotals(lyMonthRows, lastYear.scan_from, lastYear.scan_to, measure).map((m) => m.value);
  const heat = heatRows(monthRows, months, measure, config.heatRows);
  const averages = dowAverages(dow.rows ?? [], range.from, range.to, measure);

  const bubbles: Bubble[] = config.extras.bubble
    ? dim.filter((r) => r.cur.o > 0 && r.cur.g > 0).sort((a, b) => b.cur.g - a.cur.g).slice(0, 25)
      .map((r) => ({ name: r.name, x: r.cur.o, y: r.cur.g / r.cur.o, z: r.cur.g, color: colorOf(r.name) }))
    : [];

  const ready = byDim.rows !== null;
  const takeawayWords = { noun: config.dim.singular, money: config.words.money.toLowerCase(), unit: config.words.unit, concentration: config.extras.concentration, minForTicket: config.minForTicket };
  const caption = `vs previous ${days} day${days === 1 ? '' : 's'}`;
  const yoyCaption = 'vs same dates last year';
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
        measure={measure} onMeasure={setMeasure} moneyLabel={config.words.money} countLabel={config.words.count}
        fields={fields} onField={(id, next) => setSelected((s) => ({ ...s, [id]: next }))}
        onReset={() => { setSelected({}); setMeasure('money'); pickRange(presetRange('fy', asOf), 'fy'); }}
      />

      {blocked && <div className="err">Your account is not authorised to run these queries. Ask an admin for the BI access permission, or sign out and use another account.</div>}
      {!blocked && errors.length > 0 && <div className="err">Some data could not be loaded: {errors[0]}</div>}

      {ready ? <Kpis items={kpis} caption={caption} yoyCaption={yoyCaption} /> : <div style={{ margin: '8px 0 16px' }}><Skeleton height={110} failed={errors.length > 0} /></div>}

      <Card title="Key takeaways" tip="Plain-language highlights worked out from the filters you have chosen." note="Updates automatically with your filters" className="mb">
        {ready ? <Takeaways items={takeaways(dim, takeawayWords)} /> : <Skeleton height={90} failed={errors.length > 0} />}
      </Card>

      <div className="row r21" style={{ marginTop: 16 }}>
        <Card title={`${measure === 'money' ? config.words.money : config.words.count} over time`}
          tip="How sales moved over time for your selected filters. The dotted line shows the period just before, or the same dates last year, so you can compare."
          note={`${fmtDate(range.from)} – ${fmtDate(range.to)} · dotted line = ${trendCompare === 'ly' ? 'same dates last year' : 'previous period'}`}
          actions={<div className="acts">
            <Seg value={trendCompare} onChange={setTrendCompare} label="Compare with" options={[{ id: 'prev', label: 'Previous period' }, { id: 'ly', label: 'Last year' }]} />
            <Seg value={gran} onChange={setGranChoice} label="Granularity" options={[{ id: 'day', label: 'Daily' }, { id: 'week', label: 'Weekly' }, { id: 'month', label: 'Monthly' }]} />
          </div>}>
          <div className="chart tall">{trendCur.rows ? <TrendChart points={trend} measure={measure} gran={gran} name="Selected period" compareName={trendCompare === 'ly' ? 'Same dates last year' : 'Previous period'} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
        </Card>
        <Card title={config.dim.singular === 'channel' ? 'Top channels' : `${noun} split`}
          tip={config.dim.singular === 'channel' ? 'The biggest channels in your selected period. Click a bar to filter the whole dashboard to that channel.' : 'How the selected measure is split between categories. Click a bar to filter.'}
          note="Selected period · click a bar to filter">
          {ready ? <RankBars items={splitItems} measure={measure} empty="No sales for this selection."
            onPick={dimFilter ? (name) => toggle(dimFilter.id, name) : undefined} /> : <Skeleton height={300} failed={errors.length > 0} />}
        </Card>
      </div>

      <div className="row r11">
        <Card title="Month by month" tip="Total for each of the last twelve months, beside the same month a year earlier. The latest month is still in progress." note="The last, lighter bar is the current month so far; the paler bars are a year earlier">
          <div className="chart tall">{monthly.rows ? <MonthBars data={monthTotals(monthRows, year.scan_from, year.scan_to, measure)} measure={measure} before={monthlyLy.rows ? lyTotals : undefined} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
        </Card>
        <Card title={`This month vs same days last ${monthCompare === 'ly' ? 'year' : 'month'}`} tip="Compares this month so far with the same days a month or a year earlier, for the biggest rows. It is not affected by the date range filter." note={`A fair like-for-like comparison, by ${config.dim.singular}`}
          actions={<Seg value={monthCompare} onChange={setMonthCompare} label="Compare with" options={[{ id: 'lm', label: 'Last month' }, { id: 'ly', label: 'Last year' }]} />}>
          <div className="chart tall">{ready ? <PairedBars rows={paired} measure={measure} nowLabel="This month so far" beforeLabel={`Same days last ${monthCompare === 'ly' ? 'year' : 'month'}`} /> : <Skeleton height={300} failed={errors.length > 0} />}</div>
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

      <Card title={`${noun} summary`} tip={`One row per ${config.dim.singular} for the selected period. The last three columns always compare this month so far with the same days last month; the year-on-year columns compare the selected range with the same dates a year earlier.`} note="Click a column name to sort">
        {ready ? <SummaryTable rows={dim} nameLabel={noun} moneyLabel={config.words.money} countLabel={config.words.count} ticketLabel={config.words.ticket} colorOf={colorOf} /> : <Skeleton height={260} failed={errors.length > 0} />}
      </Card>

      <p className="foot">{config.words.money} is the total {config.dim.singular === 'channel' ? 'premium of policies sold' : 'money collected from paid orders'}. Figures in ₹. Live from the warehouse, as of {fmtDate(asOf)}. Ranges can be any dates; periods with no data show as zero.</p>
    </div>
  );
}
