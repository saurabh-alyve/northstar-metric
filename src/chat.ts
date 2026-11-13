/* Metric-aware chat engine (no LLM).

   Answers by reading the SAME catalogue queries the dashboard runs, with the same
   parameters, so a metric answer matches the page by construction (the warehouse
   transport shares in-flight and recent calls, so most answers cost no query at
   all). Nothing here writes SQL: a question is matched to an intent, the intent
   picks catalogue queries, and the rows are worded. Scope is whatever the
   dashboard is showing (chatScope.ts); the engine cannot widen it.

   Same shape as Lighthouse's chat: ordered intent matchers, specific to general,
   first match wins. When Northstar gets a hosted assistant service, askChat is
   the one place it would be called, with this engine as the outage net. */

import {
  activeCount, dowAverages, monthTotals, parseDim, parseMonthly, pick, ranked, sumWin, takeaways,
  type DimRow,
} from './analysis';
import type { ChatScope } from './chatScope';
import { DASHBOARDS, GREY, PALETTE, type DashboardConfig } from './config/dashboards';
import { fmtDate, MONTHS } from './dates';
import { fmt, inr, num, pct, type Measure } from './format';
import type { ChatChart, ChatResponse, ChatRow, Row } from './types';
import { runQuery } from './warehouse';
import { compareOf, scanAll, trailingYear, windowsFor, type CompareId } from './windows';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const plural = (word: string): string => (word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`);
const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const plain = (s: string): string => s.replace(/\*\*/g, '');

/* ── Reading the question ───────────────────────────────────────────────── */

const has = (q: string, ...words: string[]): boolean => words.some((w) => q.includes(w));

/** A comparison named in the question wins over the one selected on the page:
 *  "revenue year on year" should not need the filter changed first. */
export function compareFrom(q: string, fallback: CompareId): CompareId {
  if (/\b(yoy|year on year|year over year|last year|a year ago|previous year)\b/.test(q)) return 'yoy';
  if (/\b(wow|week on week|week over week|last week|previous week)\b/.test(q)) return 'wow';
  if (/\b(dod|day on day|day over day|yesterday|previous day)\b/.test(q)) return 'dod';
  if (/\b(mom|month on month|month over month|last month|previous month)\b/.test(q)) return 'mom';
  return fallback;
}

/** Orders / policies versus money, when the question says which. */
export function measureFrom(q: string, config: DashboardConfig, fallback: Measure): Measure {
  const count = [config.words.count, config.words.unit, plural(config.words.unit), 'volume', 'how many', 'number of', 'count']
    .some((w) => q.includes(w.toLowerCase()));
  const money = ['revenue', 'gwp', 'premium', 'sales', 'value', 'amount', 'how much', 'money']
    .some((w) => q.includes(w));
  if (count && !money) return 'count';
  if (money && !count) return 'money';
  return fallback;
}

/** The category / channel a question names, if any: the longest name wins, so
 *  "Cult Pro + OnePass" is not read as "Cult". */
export function entityIn(q: string, names: string[]): string | null {
  const hit = names
    .filter((n) => n.length >= 3 && q.includes(n.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  return hit ?? null;
}

/* ── Data ───────────────────────────────────────────────────────────────── */

interface Ctx {
  config: DashboardConfig;
  scope: ChatScope;
  compare: CompareId;
  measure: Measure;
  /** What the answer calls the period: "1 Apr 2026 – 28 Oct 2026". */
  period: string;
  /** "the same dates a month earlier" */
  against: string;
  dim: DimRow[];
}

const filterParams = (config: DashboardConfig, scope: ChatScope): Record<string, unknown> =>
  Object.fromEntries(config.filters.map((f) => [f.param, scope.selected[f.id] ?? []]));

async function context(scope: ChatScope, q: string): Promise<Ctx> {
  const config = DASHBOARDS[scope.dashboard];
  if (!config) throw new Error(`Unknown dashboard: ${scope.dashboard}`);
  const compare = compareFrom(q, scope.compare);
  const w = windowsFor(scope.range, compare);
  const rows = await runQuery(config.keys.byDim, { ...filterParams(config, scope), ...w, ...scanAll(w) });
  return {
    config, scope, compare,
    measure: measureFrom(q, config, scope.measure),
    period: `${fmtDate(scope.range.from)} – ${fmtDate(scope.range.to)}`,
    against: `the same dates ${compareOf(compare).phrase}`,
    dim: parseDim(rows),
  };
}

const scanParams = (c: Ctx) => ({ ...filterParams(c.config, c.scope), scan_from: c.scope.range.from, scan_to: c.scope.range.to });

/* ── Wording helpers ────────────────────────────────────────────────────── */

const label = (c: Ctx, m: Measure = c.measure): string =>
  (m === 'money' ? c.config.words.money : c.config.words.count).toLowerCase();

const show = (v: number, m: Measure): string => fmt(v, m, 2);

/** "down 5.5%" / "up 703.0%", or null when there is nothing to compare with. */
function moved(now: number, before: number): string | null {
  const p = pct(now, before);
  return p === null ? null : `${p >= 0 ? 'up' : 'down'} **${Math.abs(p).toFixed(1)}%**`;
}

function chart(type: ChatChart['type'], title: string, data: ChatChart['data'], m: Measure, c: Ctx): ChatChart[] {
  return data.length ? [{ type, title, unit: m === 'money' ? c.config.words.money : c.config.words.count, format: m === 'money' ? 'inr' : 'number', data }] : [];
}

const colorOf = (c: Ctx, name: string, rank: number): string =>
  c.config.colors ? (c.config.colors[name] ?? GREY) : (PALETTE[rank] ?? GREY);

function suggestionsFor(config: DashboardConfig): string[] {
  const d = config.dim;
  return [
    'Snapshot',
    `Top ${d.plural}`,
    `${config.words.money} vs last year`,
    `Fastest growing ${d.singular}`,
    'Monthly trend',
    'Busiest day of the week',
    ...(config.lists[0] ? [`Top ${config.lists[0].title.replace(/^Top /, '').toLowerCase()}`] : []),
  ];
}

function help(config: DashboardConfig, scope: ChatScope): ChatResponse {
  return {
    answer: `Ask me anything about **${config.title}** for ${fmtDate(scope.range.from)} – ${fmtDate(scope.range.to)}. I answer only from the data on your dashboard, so the numbers match it exactly. Try one of these:`,
    suggestions: suggestionsFor(config),
  };
}

/* ── Answers ────────────────────────────────────────────────────────────── */

function snapshot(c: Ctx): ChatResponse {
  const cur = sumWin(c.dim, 'cur');
  const before = sumWin(c.dim, 'cmp');
  const days = Math.max(1, Math.round((Date.parse(c.scope.range.to) - Date.parse(c.scope.range.from)) / 864e5) + 1);
  const delta = (a: number, b: number): string => { const p = pct(a, b); return p === null ? '' : `  (${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(1)}%)`; };
  const rows: ChatRow[] = [
    { label: c.config.words.money, value: `${inr(cur.g)}${delta(cur.g, before.g)}` },
    { label: c.config.words.count, value: `${num(cur.o)}${delta(cur.o, before.o)}` },
    { label: c.config.words.ticket, value: `${inr(cur.o ? cur.g / cur.o : 0, 1)}${delta(cur.o ? cur.g / cur.o : 0, before.o ? before.g / before.o : 0)}` },
    { label: c.config.words.perDay, value: `${inr(cur.g / days, 1)}${delta(cur.g, before.g)}` },
    ...(c.config.extras.activeChannels ? [{ label: `Active ${c.config.dim.plural}`, value: `${activeCount(c.dim, 'cur')}${delta(activeCount(c.dim, 'cur'), activeCount(c.dim, 'cmp'))}` }] : []),
  ];
  const words = {
    noun: c.config.dim.singular, money: c.config.words.money.toLowerCase(), unit: c.config.words.unit,
    concentration: c.config.extras.concentration, minForTicket: c.config.minForTicket, compare: compareOf(c.compare).phrase,
  };
  return {
    answer: `Snapshot of **${c.config.title}**, ${c.period}. Changes are against ${c.against}:`,
    rows,
    blocks: takeaways(c.dim, words).slice(0, 5).map((t, i) => ({ title: `Highlight ${i + 1}`, body: plain(t.text) })),
  };
}

function kpi(c: Ctx): ChatResponse {
  const cur = sumWin(c.dim, 'cur');
  const before = sumWin(c.dim, 'cmp');
  const m = c.measure;
  const change = moved(pick(cur, m), pick(before, m));
  return {
    answer: `${cap(label(c))}, ${c.period}: **${show(pick(cur, m), m)}**`
      + (change ? ` — ${change} on ${c.against} (${show(pick(before, m), m)}).` : '.'),
    rows: [
      { label: c.config.words.money, value: inr(cur.g) },
      { label: c.config.words.count, value: num(cur.o) },
      { label: c.config.words.ticket, value: inr(cur.o ? cur.g / cur.o : 0, 1) },
    ],
  };
}

function ticket(c: Ctx): ChatResponse {
  const cur = sumWin(c.dim, 'cur');
  const before = sumWin(c.dim, 'cmp');
  const now = cur.o ? cur.g / cur.o : 0;
  const was = before.o ? before.g / before.o : 0;
  const change = moved(now, was);
  return { answer: `${c.config.words.ticket}, ${c.period}: **${inr(now, 1)}**${change ? ` — ${change} on ${c.against} (${inr(was, 1)})` : ''}.` };
}

function compareAnswer(c: Ctx): ChatResponse {
  const cur = sumWin(c.dim, 'cur');
  const before = sumWin(c.dim, 'cmp');
  const m = c.measure;
  const change = moved(pick(cur, m), pick(before, m));
  const short = compareOf(c.compare).short;
  if (!change) {
    return { answer: `There is nothing to compare with: no ${label(c)} in ${c.against}. The selected period has ${show(pick(cur, m), m)}.` };
  }
  return {
    answer: `${short}: ${label(c)} is ${change} against ${c.against} — **${show(pick(cur, m), m)}** now versus ${show(pick(before, m), m)}.`,
    rows: [
      { label: c.config.words.money, value: `${inr(cur.g)} vs ${inr(before.g)}` },
      { label: c.config.words.count, value: `${num(cur.o)} vs ${num(before.o)}` },
      { label: c.config.words.ticket, value: `${inr(cur.o ? cur.g / cur.o : 0, 1)} vs ${inr(before.o ? before.g / before.o : 0, 1)}` },
    ],
    charts: chart('bar', `${cap(label(c))}: selected period vs ${c.against}`, [
      { label: 'Selected period', value: pick(cur, m), color: PALETTE[1] },
      { label: cap(c.against), value: pick(before, m), color: GREY },
    ], m, c),
  };
}

function movers(c: Ctx): ChatResponse {
  const m = c.measure;
  const moves = c.dim
    .map((r) => ({ name: r.name, d: pick(r.cur, m) - pick(r.cmp, m), now: pick(r.cur, m), before: pick(r.cmp, m) }))
    .filter((r) => r.d !== 0)
    .sort((a, b) => b.d - a.d);
  if (!moves.length) return { answer: `No ${c.config.dim.plural} moved against ${c.against}.` };
  const up = moves.filter((r) => r.d > 0).slice(0, 4);
  const down = moves.filter((r) => r.d < 0).slice(-3).reverse();
  const signed = (d: number): string => `${d >= 0 ? '+' : '−'}${show(Math.abs(d), m)}`;
  const lead = up[0];
  const lag = down[0];
  return {
    answer: [
      lead ? `**${lead.name}** grew most: ${signed(lead.d)} on ${c.against}.` : `Nothing grew against ${c.against}.`,
      lag ? `**${lag.name}** fell most: ${signed(lag.d)}.` : '',
    ].filter(Boolean).join(' '),
    rows: [...up, ...down].map((r) => ({ label: r.name, value: `${signed(r.d)} (${r.before ? `${r.d >= 0 ? '▲' : '▼'} ${Math.abs((r.d / r.before) * 100).toFixed(1)}%` : 'new'})` })),
    charts: chart('bar', `Change in ${label(c)} vs ${c.against}`, [...up, ...down].map((r) => ({
      label: r.name, value: Math.abs(r.d), color: r.d >= 0 ? '#8fd3c7' : '#f3a5c3', text: signed(r.d),
    })), m, c),
  };
}

function entity(c: Ctx, name: string): ChatResponse {
  const r = c.dim.find((x) => x.name === name);
  if (!r) return { answer: `I can't find **${name}** in this selection.` };
  const total = sumWin(c.dim, 'cur').g;
  const change = moved(r.cur.g, r.cmp.g);
  return {
    answer: `**${name}**, ${c.period}: ${show(r.cur.g, 'money')} ${label(c, 'money')} from ${num(r.cur.o)} ${plural(c.config.words.unit)}`
      + `${total > 0 ? `, ${Math.round((r.cur.g / total) * 100)}% of the total` : ''}`
      + `${change ? `. That is ${change} on ${c.against} (${show(r.cmp.g, 'money')}).` : '.'}`,
    rows: [
      { label: c.config.words.money, value: inr(r.cur.g) },
      { label: c.config.words.count, value: num(r.cur.o) },
      { label: c.config.words.ticket, value: inr(r.cur.o ? r.cur.g / r.cur.o : 0, 1) },
      { label: `Same dates ${compareOf(c.compare).phrase}`, value: `${inr(r.cmp.g)} · ${num(r.cmp.o)} ${plural(c.config.words.unit)}` },
    ],
  };
}

function top(c: Ctx): ChatResponse {
  const m = c.measure;
  const list = ranked(c.dim, 'cur', m).slice(0, 8);
  if (!list.length) return { answer: `No ${label(c)} for this selection in ${c.period}.` };
  const total = pick(sumWin(c.dim, 'cur'), m);
  const first = list[0];
  return {
    answer: `Top ${c.config.dim.plural} by ${label(c)}, ${c.period} — **${first?.name ?? ''}** leads with ${first ? show(pick(first.cur, m), m) : ''}.`,
    rows: list.map((r) => ({ label: r.name, value: `${show(pick(r.cur, m), m)}${total ? ` · ${Math.round((pick(r.cur, m) / total) * 100)}%` : ''}` })),
    charts: chart('bar', `Top ${c.config.dim.plural} by ${label(c)}`, list.map((r, i) => ({ label: r.name, value: pick(r.cur, m), color: colorOf(c, r.name, i) })), m, c),
  };
}

function share(c: Ctx): ChatResponse {
  const m = c.measure;
  const list = ranked(c.dim, 'cur', m);
  const total = pick(sumWin(c.dim, 'cur'), m);
  if (!list.length || !total) return { answer: `No ${label(c)} for this selection in ${c.period}.` };
  const head = list.slice(0, 6);
  const rest = list.slice(6).reduce((s, r) => s + pick(r.cur, m), 0);
  const topThree = list.slice(0, 3).reduce((s, r) => s + pick(r.cur, m), 0);
  return {
    answer: `The top 3 ${c.config.dim.plural} make up **${Math.round((topThree / total) * 100)}%** of ${label(c)}, out of ${list.length} active, ${c.period}.`,
    rows: head.map((r) => ({ label: r.name, value: `${Math.round((pick(r.cur, m) / total) * 100)}%` })),
    charts: chart('donut', `${cap(c.config.dim.singular)} share of ${label(c)}`, [
      ...head.map((r, i) => ({ label: r.name, value: pick(r.cur, m), color: colorOf(c, r.name, i) })),
      ...(rest > 0 ? [{ label: `All other (${list.length - 6})`, value: rest, color: GREY }] : []),
    ], m, c),
  };
}

async function trend(c: Ctx): Promise<ChatResponse> {
  const m = c.measure;
  const year = trailingYear(c.scope.asOf);
  const rows = await runQuery(c.config.keys.monthly, { ...filterParams(c.config, c.scope), ...year });
  const totals = monthTotals(parseMonthly(rows), year.scan_from, year.scan_to, m);
  const best = [...totals].sort((a, b) => b.value - a.value)[0];
  if (!best || best.value === 0) return { answer: `No ${label(c)} in the last twelve months for this selection.` };
  const name = (k: string): string => `${MONTHS[Number(k.slice(5, 7)) - 1] ?? k} ${k.slice(2, 4)}`;
  return {
    answer: `${cap(label(c))} by month over the last twelve months: the best month was **${name(best.month)}** at ${show(best.value, m)}. The latest month is still in progress.`,
    rows: totals.slice(-6).map((t) => ({ label: name(t.month), value: show(t.value, m) })),
    charts: chart('bar', `${cap(label(c))} by month`, totals.map((t) => ({ label: name(t.month), value: t.value })), m, c),
  };
}

async function weekday(c: Ctx): Promise<ChatResponse> {
  const m = c.measure;
  const rows: Row[] = await runQuery(c.config.keys.dow, scanParams(c));
  const averages = dowAverages(rows, c.scope.range.from, c.scope.range.to, m);
  const best = averages.indexOf(Math.max(...averages));
  if (!averages.some((a) => a > 0)) return { answer: `No ${label(c)} in ${c.period} to rank the days.` };
  return {
    answer: `**${WEEKDAYS[best] ?? ''}** is the busiest day, averaging ${show(averages[best] ?? 0, m)} per day in ${c.period}.`,
    rows: averages.map((a, i) => ({ label: WEEKDAYS[i] ?? '', value: show(a, m) })),
    charts: chart('bar', `Average ${label(c)} per day`, averages.map((a, i) => ({ label: (WEEKDAYS[i] ?? '').slice(0, 3), value: a })), m, c),
  };
}

async function list(c: Ctx, id: string): Promise<ChatResponse> {
  const def = c.config.lists.find((l) => l.id === id);
  if (!def) return { answer: `This dashboard has no ${id} breakdown.` };
  const m = c.measure;
  const rows = await runQuery(def.key, { ...scanParams(c), order_by: m === 'money' ? 'gwp' : 'orders' });
  const items = rows.slice(0, 8).map((r) => ({ name: String(r.name), v: Number(m === 'money' ? r.gwp : r.orders) || 0, cat: String(r.top_category ?? '') }));
  if (!items.length) return { answer: `No ${def.title.toLowerCase()} for this selection in ${c.period}.` };
  return {
    answer: `${def.title} by ${label(c)}, ${c.period} — **${items[0]?.name ?? ''}** leads with ${show(items[0]?.v ?? 0, m)}.`,
    rows: items.map((r) => ({ label: r.name, value: show(r.v, m) })),
    charts: chart('bar', `${def.title} by ${label(c)}`, items.map((r) => ({ label: r.name, value: r.v, color: colorOf(c, r.cat, 0) })), m, c),
  };
}

function active(c: Ctx): ChatResponse {
  const now = activeCount(c.dim, 'cur');
  const before = activeCount(c.dim, 'cmp');
  const change = moved(now, before);
  return { answer: `**${now}** ${c.config.dim.plural} sold at least one ${c.config.words.unit} in ${c.period}${change ? ` — ${change} on ${c.against} (${before})` : ''}.` };
}

/* ── Routing ────────────────────────────────────────────────────────────── */

/* Ordered matchers, specific to general. A named category or channel comes first:
   "how is Cult doing" is about Cult whatever other words are in it. */
async function route(q: string, c: Ctx): Promise<ChatResponse | null> {
  const named = entityIn(q, c.dim.filter((r) => r.cur.o > 0 || r.cmp.o > 0).map((r) => r.name));
  const dim = c.config.dim;

  if (has(q, 'snapshot', 'overview', 'summary', 'highlight', 'takeaway', 'insight', 'how are we doing', 'at a glance', 'key metrics')) return snapshot(c);
  if (named && !has(q, 'top ', 'rank', 'split', 'share', 'mix')) return entity(c, named);

  if (c.config.lists[0] && has(q, 'program', 'plan')) return list(c, 'programs');
  if (c.config.lists[1] && has(q, 'product')) return list(c, 'products');

  if (has(q, 'fastest', 'growing', 'grew', 'grow', 'declin', 'dropp', 'fell', 'attention', 'worst', 'mover', 'gainer', 'laggard')) return movers(c);
  if (has(q, 'busiest', 'weekday', 'day of the week', 'which day', 'day of week', ...WEEKDAYS.map((d) => d.toLowerCase()))) return weekday(c);
  if (has(q, 'trend', 'month by month', 'monthly', 'over time', 'by month', 'timeline', 'seasonal')) return trend(c);
  if (has(q, 'share', 'split', 'mix', 'concentration', 'contribut', 'distribution', 'breakdown')) return share(c);
  if (c.config.extras.activeChannels && has(q, 'active', `how many ${dim.plural}`, `number of ${dim.plural}`)) return active(c);
  if (has(q, 'top', 'best', 'leading', 'biggest', 'largest', 'rank', `which ${dim.singular}`, dim.plural)) return top(c);
  if (has(q, 'average order', 'ticket', 'aov', 'per order', 'per policy', 'order value')) return ticket(c);
  if (has(q, 'compare', ' vs ', 'versus', 'growth', 'change', 'up or down', 'increase', 'decrease', 'yoy', 'mom', 'wow', 'dod', 'year on year', 'month on month', 'week on week', 'day on day', 'last year', 'last month', 'last week', 'yesterday')) return compareAnswer(c);
  if (has(q, 'revenue', 'gwp', 'premium', 'sales', 'orders', 'policies', 'how much', 'how many', 'total', 'value', 'volume')) return kpi(c);
  return null;
}

/** The one entry point: a question in, a reply out. Rejects when the warehouse
 *  does (NOT_AUTHORIZED included) so the widget can say so. */
export async function askChat(scope: ChatScope, question: string): Promise<ChatResponse> {
  const config = DASHBOARDS[scope.dashboard];
  if (!config) throw new Error(`Unknown dashboard: ${scope.dashboard}`);
  const q = (question || '').toLowerCase().trim();
  if (!q || /^(hi|hey|hello|help|what can you)\b/.test(q)) return help(config, scope);

  const c = await context(scope, q);
  const reply = await route(q, c);
  if (reply) return reply;
  return {
    answer: `I couldn't map that to a metric for **${config.title}**. I answer from your dashboard data, so try ${config.words.money.toLowerCase()}, ${plural(config.words.unit)}, a ${config.dim.singular} by name, a comparison such as year on year, or a trend.`,
    suggestions: suggestionsFor(config),
  };
}
