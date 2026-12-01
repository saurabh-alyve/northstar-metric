/* One dashboard, driven by a DashboardConfig. D2C and Alliances are two configs of
   this page: same filters, same widgets, different queries and wording. Every
   number is a catalogue query run through the warehouse transport; nothing is
   computed from bundled data. */

import { useEffect, useMemo, useState } from 'react';
import { LinesTable } from '../components/LinesTable';
import { Card, Change, Seg, Skeleton } from '../components/ui';
import { FilterBar, type FilterField } from '../components/FilterBar';
import { presetRange, type PresetId } from '../presets';
import { HeatTable, Kpis, RankBars, SummaryTable, Takeaways, type Kpi, type RankItem } from '../components/blocks';
import { ActiveChart, BubbleMap, DowBars, MonthBars, PairedBars, StackedMonthBars, TrendChart, type Bubble } from '../components/charts';
import type { Option } from '../components/MultiSelect';
import { GREY, PALETTE, type DashboardConfig } from '../config/dashboards';
import {
  activeByMonth, activeCount, declineAlerts, alignTrend, autoGran, dowAverages, effectiveGran, heatRows, monthTotals,
  parseDim, parseMonthly, pick, sumWin, takeaways, topWithOthers, type Gran,
} from '../analysis';
import { addDays, daysBetween, fmtDate, fyStart, monthsBetween, today } from '../dates';
import { fmt, inr, n, num, type Measure } from '../format';
import { compareOf, scanAll, trailingYear, windowsFor, type CompareId, type Range } from '../windows';
import { useRows } from '../useRows';
import { fyLabel, pacing, useTargets } from '../targets';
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
  const [compare, setCompare] = useState<CompareId>('yoy');
  const [splitView, setSplitView] = useState<'share' | 'cmp'>('share');
  const [monthView, setMonthView] = useState<'total' | 'lines' | 'lineheat' | 'dimheat'>(() => (config.lines ? 'lines' : 'total'));
  const [analystView, setAnalystView] = useState<'bubble' | 'active'>('bubble');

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

  const quality = useRows(config.keys.quality ?? null, { from: range.from, to: range.to });
  const ftd = useRows(config.extras.ftd ?? null, { ...base, day: asOf, window_from: addDays(asOf, -30) });
  const ftdRow = ftd.rows?.[0];
  const byDim = useRows(config.keys.byDim, mainParams);
  /* Year to date against the FY target, whatever date range is on screen. */
  const targets = useTargets(config.id, asOf);
  const fy = fyStart(asOf);
  const hasTargets = !!targets && (targets.total !== null || Object.values(targets.rows).some((v) => v !== null));
  const ytd = useRows(hasTargets ? config.keys.byDim : null, { ...base, from: fy, to: asOf, cmp_from: fy, cmp_to: fy, scan_from: fy, scan_to: asOf });
  /* Run rate: the last 30 days against the 30 before them. Always equal lengths,
     independent of the date range, so it shows whether sales are speeding up or slowing. */
  const rr = { from: addDays(asOf, -29), to: asOf, cmp_from: addDays(asOf, -59), cmp_to: addDays(asOf, -30) };
  const runRate = useRows(config.keys.byDim, { ...base, ...rr, scan_from: rr.cmp_from, scan_to: rr.to });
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
    ...(config.lines ? [] : [{ label: config.words.ticket, value: inr(cur.o ? cur.g / cur.o : 0, 1), tip: `${config.words.money} divided by number of ${plural(config.words.unit)}: the typical amount per ${config.words.unit}.`, now: cur.o ? cur.g / cur.o : 0, before: before.o ? before.g / before.o : 0 }]),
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
        {quality.rows?.[0]?.last_date ? <span className="fresh" title="The latest date with any sale in the source table. The data holds dates only, not times.">Data to {fmtDate(String(quality.rows[0].last_date))}</span> : null}
        <span className="pill">FY {fyStart(asOf).slice(0, 4)}–{String(Number(fyStart(asOf).slice(0, 4)) + 1).slice(2)}</span>
      </div>

      <FilterBar today={!!config.extras.today}
        range={range} preset={preset} onPreset={(p) => pickRange(presetRange(p, asOf), p)} onRange={(r) => pickRange(r, null)}
        measure={measure} onMeasure={setMeasure} compare={compare} onCompare={setCompare} moneyLabel={config.words.money} countLabel={config.words.count}
        fields={fields} onField={(id, next) => setSelected((s) => ({ ...s, [id]: next }))}
        onReset={() => { setSelected({}); setMeasure('money'); setCompare('yoy'); pickRange(presetRange('fy', asOf), 'fy'); }}
      />

      {blocked && <div className="err">Your account is not authorised to run these queries. Ask an admin for the BI access permission, or sign out and use another account.</div>}
      {!blocked && errors.length > 0 && <div className="err">Some data could not be loaded: {errors[0]}</div>}

      {ready && cmpDays !== days && (
        <div className="cmp-note">The comparison period ({fmtDate(w.cmp_from)} – {fmtDate(w.cmp_to)}) is {Math.abs(days - cmpDays)} days {cmpDays < days ? 'shorter' : 'longer'} than the selected one, so totals are not like for like. Average per day is; or choose YoY.</div>
      )}
      {ready ? <Kpis items={kpis} caption={caption} /> : <div style={{ margin: '8px 0 16px' }}><Skeleton height={110} failed={errors.length > 0} /></div>}

      {ready && config.lines && (
        <div className="lines">
          {config.lines.map((line) => {
            const rows = dim.filter((r) => line.members.includes(r.name));
            const now = rows.reduce((a, r) => a + pick(r.cur, measure), 0);
            const prev = rows.reduce((a, r) => a + pick(r.cmp, measure), 0);
            const on = line.members.length > 0 && line.members.every((m) => dimSelected.includes(m));
            return (
              <button key={line.name} type="button" className={`line${on ? ' on' : ''}`} style={{ borderTopColor: line.color }}
                title={`${line.members.join(', ')}. Click to filter the dashboard to this line.`}
                onClick={() => dimFilter && setSelected((s) => ({ ...s, [dimFilter.id]: on ? [] : line.members }))}>
                <span className="ln">{line.name}</span>
                <span className="lv">{fmt(now, measure)}</span>
                <span className="lc"><Change now={now} before={prev} caption={caption} /></span>
                <span className="ls">{totalMeasure ? Math.round((now / totalMeasure) * 100) : 0}% of total</span>
                <span className="ls">{num(rows.reduce((a, r) => a + r.cur.o, 0))} {plural(config.words.unit)} · avg {inr((() => { const o = rows.reduce((a, r) => a + r.cur.o, 0); return o ? rows.reduce((a, r) => a + r.cur.g, 0) / o : 0; })(), 1)}</span>
              </button>
            );
          })}
        </div>
      )}

      {hasTargets && ytd.rows && (() => {
        const ytdDim = parseDim(ytd.rows);
        const filtered = Object.values(selected).some((v) => v.length > 0);
        const actualOf = (name: string): number => {
          const line = config.lines?.find((l) => l.name === name);
          return ytdDim.filter((r) => (line ? line.members.includes(r.name) : r.name === name)).reduce((a, r) => a + r.cur.g, 0);
        };
        const total = targets.total !== null && !filtered ? pacing(targets.total, sumWin(ytdDim, 'cur').g, asOf) : null;
        const rows = Object.entries(targets.rows).filter((e): e is [string, number] => e[1] !== null).map(([name, t]) => ({ name, p: pacing(t, actualOf(name), asOf) }));
        const tone = (pace: number) => (pace >= 1 ? 'p' : pace >= 0.9 ? 'z' : 'n');
        const paceText = (pace: number) => (Math.abs(pace - 1) < 0.005 ? 'On pace' : `${pace >= 1 ? 'Ahead' : 'Behind'} ${Math.abs((pace - 1) * 100).toFixed(0)}%`);
        return (
          <Card title={`FY ${fyLabel(asOf)} target`} className="mb"
            tip={`${config.words.money} for the financial year so far against the year's target. Pace compares it with where a straight line to the target would be today. The date range does not change this panel.`}
            note={`1 Apr to ${fmtDate(asOf)} · ${total?.daysLeft ?? rows[0]?.p.daysLeft ?? 0} days left`}>
            {total && (
              <div className="tgt">
                <div><small>Achieved</small><b>{inr(total.actual)}</b><span>of {inr(total.target)} · {(total.achieved * 100).toFixed(1)}%</span></div>
                <div className="tgt-bar"><i style={{ width: `${Math.min(100, total.achieved * 100)}%` }} /><em style={{ left: `${Math.min(100, (total.expected / total.target) * 100)}%` }} title="Where a straight line to the target would be today" /></div>
                <div><small>Pace</small><b><span className={`chg ${tone(total.pace)}`}>{paceText(total.pace)}</span></b><span>expected {inr(total.expected)} by today</span></div>
                <div><small>Needed per day</small><b>{inr(total.requiredPerDay, 1)}</b><span>so far {inr(total.actualPerDay, 1)} a day</span></div>
              </div>
            )}
            {!total && targets.total !== null && filtered && <div className="alert-none">The total target is for the whole business; clear the filters to see it.</div>}
            {rows.length > 0 && (
              <table className="lt" style={{ marginTop: total ? 12 : 0 }}>
                <thead><tr><th>{config.lines ? 'Line or category' : config.dim.title}</th><th className="num">Target</th><th className="num">Achieved</th><th className="num">%</th><th className="num">Pace</th><th className="num">Needed per day</th></tr></thead>
                <tbody>{rows.map(({ name, p }) => (
                  <tr key={name}><td>{name}</td><td className="num">{inr(p.target)}</td><td className="num">{inr(p.actual)}</td><td className="num">{(p.achieved * 100).toFixed(1)}%</td>
                    <td className="num"><span className={`chg ${tone(p.pace)}`}>{paceText(p.pace)}</span></td><td className="num">{inr(p.requiredPerDay, 1)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Card>
        );
      })()}

      {runRate.rows && (() => {
        const rrDim = parseDim(runRate.rows);
        const now = sumWin(rrDim, 'cur');
        const prev = sumWin(rrDim, 'cmp');
        return (
          <div className="ftd">
            <span className="ftd-h" title="The last 30 days against the 30 days before them. Same length on both sides, and not affected by the date range, so it shows whether sales are speeding up or slowing down.">Run rate · last 30 days vs previous 30</span>
            {[
              { label: config.words.money, now: now.g, before: prev.g, text: inr(now.g) },
              { label: config.words.count, now: now.o, before: prev.o, text: num(now.o) },
              { label: 'Per day', now: now.g / 30, before: prev.g / 30, text: inr(now.g / 30, 1) },
            ].map((k) => (
              <span key={k.label} className="ftd-k"><small>{k.label}</small><b>{k.text}</b><Change now={k.now} before={k.before} caption={`vs ${fmtDate(rr.cmp_from)} – ${fmtDate(rr.cmp_to)}`} /></span>
            ))}
          </div>
        );
      })()}

      {ftdRow && (
        <div className="ftd">
          <span className="ftd-h" title="The last complete day, set against the same weekday a week earlier so weekday patterns do not distort it. Today is shown so far, without a change: the data has dates only, not times, so a partial day cannot be compared fairly. Follows the channel filter, not the date range.">For the day · {fmtDate(addDays(asOf, -1))}</span>
          {[
            { label: config.words.count, now: n(ftdRow.prev_orders), before: n(ftdRow.wk_orders), text: num(n(ftdRow.prev_orders)) },
            { label: config.words.money, now: n(ftdRow.prev_gwp), before: n(ftdRow.wk_gwp), text: inr(n(ftdRow.prev_gwp)) },
          ].map((k) => (
            <span key={k.label} className="ftd-k"><small>{k.label}</small><b>{k.text}</b><Change now={k.now} before={k.before} caption={`vs ${fmtDate(addDays(asOf, -8))}`} /></span>
          ))}
          <span className="ftd-k ftd-today" title="Today is still in progress, so it is not compared."><small>Today so far</small><b>{num(n(ftdRow.day_orders))}</b><small>{config.words.count.toLowerCase()} · {inr(n(ftdRow.day_gwp))}</small></span>
        </div>
      )}

      {monthly.rows && (() => {
        const allAlerts = declineAlerts(monthRows, asOf, measure);
        const alerts = allAlerts.slice(0, 6);
        const monthLabel = alerts[0] ? fmtDate(alerts[0].month).replace(/^\d+ /, '') : '';
        return (
          <Card title="Needs attention" className="mb"
            tip={`${config.dim.plural[0]?.toUpperCase()}${config.dim.plural.slice(1)} whose last complete month fell 40% or more below the average of the three months before it, or that stopped selling. Small ones are left out. Follows the filters, not the date range. Click one to filter the page to it.`}
            note="Last complete month vs the 3 months before">
            {alerts.length === 0 ? <div className="alert-none">No {config.dim.singular} fell 40% or more in the last complete month.</div> : (
              <ul className="alerts">
                {alerts.map((a) => (
                  <li key={a.name} onClick={dimFilter ? () => toggle(dimFilter.id, a.name) : undefined}>
                    <b>{a.name}</b>
                    <span className="alert-chg">{a.dark ? 'Stopped selling' : `▼ ${Math.round(-a.change * 100)}%`}</span>
                    <small>{fmt(a.last, measure)} in {monthLabel} vs a {fmt(a.baseline, measure)} monthly average over the 3 months before</small>
                  </li>
                ))}
                {allAlerts.length > alerts.length && <li className="alert-more">and {allAlerts.length - alerts.length} more: {allAlerts.slice(alerts.length).map((a) => a.name).join(', ')}</li>}
              </ul>
            )}
          </Card>
        );
      })()}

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
        <Card title={splitView === 'share' ? (config.dim.singular === 'channel' ? 'Top channels' : `${noun} split`) : `vs same dates ${cmp.phrase}`}
          tip={splitView === 'share' ? `How the selected measure is split between ${config.dim.plural} in the selected period. Click a bar to filter.` : `The biggest ${config.dim.plural}: the selected period beside the same dates ${cmp.phrase}.`}
          note={splitView === 'share' ? 'Selected period · click a bar to filter' : `Selected period vs same dates ${cmp.phrase}`}
          actions={<Seg value={splitView} onChange={setSplitView} label="View" options={[{ id: 'share', label: 'Share' }, { id: 'cmp', label: 'Compare' }]} />}>
          {!ready ? <Skeleton height={300} failed={errors.length > 0} /> : splitView === 'share'
            ? <RankBars items={splitItems} measure={measure} empty="No sales for this selection." onPick={dimFilter ? (name) => toggle(dimFilter.id, name) : undefined} />
            : <div className="chart tall"><PairedBars rows={paired} measure={measure} nowLabel="Selected period" beforeLabel={`Same dates ${cmp.phrase}`} /></div>}
        </Card>
      </div>

      <Card title="Month by month" className="mb"
        tip={`The last twelve months. Total: one bar per month.${config.lines ? ' By line: stacked by business line. Line heatmap: one row per line.' : ''} ${noun} heatmap: the biggest ${config.dim.plural}, darker = that row's strongest months. The latest month is still in progress.`}
        note="Last twelve months · not affected by the date range · the latest month is in progress"
        actions={<Seg value={monthView} onChange={setMonthView} label="View" options={[
          { id: 'total', label: 'Total' },
          ...(config.lines ? [{ id: 'lines' as const, label: 'By line' }, { id: 'lineheat' as const, label: 'Line heatmap' }] : []),
          { id: 'dimheat', label: `${noun} heatmap` },
        ]} />}>
        {!monthly.rows ? <Skeleton height={300} failed={errors.length > 0} />
          : monthView === 'total' ? <div className="chart tall"><MonthBars data={monthTotals(monthRows, year.scan_from, year.scan_to, measure)} measure={measure} /></div>
          : monthView === 'lines' && config.lines ? <div className="chart tall"><StackedMonthBars measure={measure}
              series={config.lines.map((l) => ({ name: l.name, color: l.color }))}
              months={months.map((m) => ({ month: m, values: Object.fromEntries(config.lines!.map((l) => [l.name, monthRows.filter((r) => r.month === m && l.members.includes(r.name)).reduce((a, r) => a + (measure === 'money' ? r.g : r.o), 0)])) }))} /></div>
          : monthView === 'lineheat' && config.lines ? <HeatTable measure={measure} months={months}
              colorOf={(name) => config.lines?.find((l) => l.name === name)?.color ?? GREY}
              rows={config.lines.map((l) => {
                const values = months.map((m) => monthRows.filter((r) => r.month === m && l.members.includes(r.name)).reduce((a, r) => a + (measure === 'money' ? r.g : r.o), 0));
                return { name: l.name, values, total: values.reduce((a, v) => a + v, 0) };
              })} />
          : <HeatTable rows={heat} months={months} measure={measure} colorOf={colorOf} />}
      </Card>

      <div className="row r12">
        <Card title="Busiest days of the week" tip="Average per day, for each weekday, in the selected period. It shows which days are busiest." note="Average per day in the selected period">
          <div className="chart">{dow.rows ? <DowBars averages={averages} measure={measure} /> : <Skeleton height={280} failed={errors.length > 0} />}</div>
        </Card>
        {config.lines ? (
          <Card title="By business line and category" tip="Each business line for the selected period, set against the comparison period. Click a line to see its categories." note="Click a line to expand">
            {ready ? <LinesTable lines={config.lines} rows={dim} measure={measure} total={totalMeasure} moneyLabel={config.words.money} colorOf={colorOf} /> : <Skeleton height={260} failed={errors.length > 0} />}
          </Card>
        ) : config.extras.bubble ? (
          <Card title={analystView === 'bubble' ? 'Volume vs ticket size' : `Active ${config.dim.plural} and ticket size`}
            tip={analystView === 'bubble'
              ? `Each bubble is a ${config.dim.singular}. Further right means more ${plural(config.words.unit)}, higher up means a bigger average ${config.words.unit}, and a larger bubble means more total ${config.words.money.toLowerCase()}. Both axes are on a log scale.`
              : `Bars: how many ${config.dim.plural} sold at least one ${config.words.unit} in the month. Line: average ${config.words.unit} size that month.`}
            note={analystView === 'bubble' ? `Right = more ${plural(config.words.unit)} · Up = bigger ${config.words.unit}` : `Bars = ${config.dim.plural} with sales · Line = average ${config.words.unit} size`}
            actions={<Seg value={analystView} onChange={setAnalystView} label="View" options={[{ id: 'bubble', label: 'Volume vs ticket' }, { id: 'active', label: `Active ${config.dim.plural}` }]} />}>
            <div className="chart tall">{analystView === 'bubble'
              ? (ready ? <BubbleMap points={bubbles} xLabel={`${config.words.count} sold`} yLabel={`${config.words.money} per ${config.words.unit}`} /> : <Skeleton height={300} failed={errors.length > 0} />)
              : (monthly.rows ? <ActiveChart data={activeByMonth(monthRows, months)} activeLabel={`Active ${config.dim.plural}`} ticketLabel={`${config.words.money} per ${config.words.unit}`} /> : <Skeleton height={300} failed={errors.length > 0} />)}</div>
          </Card>
        ) : null}
      </div>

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

      {quality.rows?.[0] && (() => {
        const q = quality.rows[0];
        const list = (v: unknown): string => (Array.isArray(v) ? v.filter(Boolean).join(', ') : '');
        const notes: string[] = [];
        if (n(q.unmapped_rows) > 0) notes.push(`${num(n(q.unmapped_rows))} ${plural(config.words.unit)} (${inr(n(q.unmapped_gwp))}) have no channel on their dealer record and show as "(unmapped)". Fix the dealer's business channel at source.`);
        if (n(q.no_id_rows) > 0) notes.push(`${num(n(q.no_id_rows))} ${plural(config.words.unit)} (${inr(n(q.no_id_gwp))}) have no policy id${list(q.no_id_channels) ? ` (${list(q.no_id_channels)})` : ''}, so duplicates among them cannot be detected.`);
        if (n(q.extra_rows) > 0) notes.push(`${num(n(q.extra_rows))} repeated rows for the same policy are counted once.`);
        if (n(q.no_revenue_rows) > 0) notes.push(`${num(n(q.no_revenue_rows))} orders have no revenue recorded${list(q.no_revenue_categories) ? ` (${list(q.no_revenue_categories)})` : ''}; they count as orders but add nothing to revenue.`);
        if (n(q.bad_date_rows) > 0) notes.push(`${num(n(q.bad_date_rows))} rows in the table have a placeholder (1970) or future date; they appear only in ranges that include those dates.`);
        return (
          <Card title="Data notes" className="mb" tip="Known gaps in the source data for the selected dates, and how this page treats them. Not affected by the filters." note={notes.length ? `${notes.length} for the selected dates` : 'None for the selected dates'}>
            {notes.length ? <ul className="dq">{notes.map((t) => <li key={t}>{t}</li>)}</ul> : <div className="alert-none">No known data gaps for these dates.</div>}
          </Card>
        );
      })()}

      <p className="foot">{config.words.money} is the total {config.dim.singular === 'channel' ? 'premium of policies sold' : 'money collected from paid orders'}. Figures in ₹. Live from the warehouse, as of {fmtDate(asOf)}. Ranges can be any dates; periods with no data show as zero.</p>
    </div>
  );
}
