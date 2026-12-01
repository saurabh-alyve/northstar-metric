/* Calendar helpers. Dates are `YYYY-MM-DD` strings throughout, computed in UTC so
   a day never slips with the viewer's timezone. */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parse = (s: string): Date => new Date(`${s}T00:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

export const addDays = (s: string, n: number): string => {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

/** Add months, clamping the day to the target month's length (31 Mar - 1 month = 28/29 Feb). */
export const addMonths = (s: string, n: number): string => {
  const d = parse(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return iso(d);
};

/** Inclusive number of days between two dates. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5) + 1;

export const monthStart = (s: string): string => `${s.slice(0, 8)}01`;

/** Monday of the week containing `s`. */
export const weekStart = (s: string): string => addDays(s, -((parse(s).getUTCDay() + 6) % 7));

/** Indian financial year start (1 April) for the year containing `s`. */
export const fyStart = (s: string): string => {
  const y = Number(s.slice(0, 4));
  return `${Number(s.slice(5, 7)) >= 4 ? y : y - 1}-04-01`;
};

export const today = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());

export const fmtDate = (s: string): string => {
  const d = parse(s);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
/** dd/mm/yyyy, as dates are written in tooltips. */
export const fmtSlash = (s: string): string => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
export const fmtDay = (s: string): string => {
  const d = parse(s);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** Weekday index, Monday = 0. */
export const weekday = (s: string): number => (parse(s).getUTCDay() + 6) % 7;

/** Month keys (`YYYY-MM-01`) from the month of `from` to the month of `to`. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
