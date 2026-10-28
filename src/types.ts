export interface SessionUser {
  id: string | number;
  name: string;
  email: string;
  phone: string;
  userType: string;
  profileImg: string;
  roles: unknown[];
  empId: string;
}

export interface Session {
  token: string;
  user: SessionUser;
  loginAt: string;
  refreshedAt?: string;
  /** `url-token` marks a session adopted from a `?token=` link, the only case
   *  where the user typed nothing, so a dead token must say "link expired". */
  via?: 'url-token';
}

/** A warehouse row: column names and types vary per query, and ClickHouse
 *  renders 64-bit integers as strings, so every number is coerced at use. */
export type Row = Record<string, string | number | null | undefined>;

export interface NavPage {
  id: string;
  label: string;
  /** Key into the dashboard registry (src/config/dashboards.ts). */
  dashboard: string;
}

export interface NavSection {
  id: string;
  label: string;
  icon: 'bag' | 'people' | 'grid';
  pages: NavPage[];
}

export interface NavConfig {
  sections: NavSection[];
}

/* ── Chat ──────────────────────────────────────────────────────────────────
   What the assistant sends back. The same shapes Lighthouse's chat uses, so a
   reply is text plus optional rows, charts, blocks and follow-up chips. */

export interface ChatRow { label: string; value: string }

export interface ChatBlock { title: string; body: string }

/** `bar` is ranked horizontal bars; `donut` a part-of-whole ring. */
export type ChatChartType = 'bar' | 'donut';

export interface ChatPoint {
  label: string;
  value: number;
  color?: string;
  /** What to print instead of the formatted value, e.g. a signed change. */
  text?: string;
}

export interface ChatChart {
  type: ChatChartType;
  title?: string;
  /** Series label shown in tooltips, e.g. "Revenue". */
  unit?: string;
  /** How values print. Default `number`. */
  format?: 'number' | 'inr';
  data: ChatPoint[];
}

export interface ChatResponse {
  answer: string;
  rows?: ChatRow[];
  blocks?: ChatBlock[];
  charts?: ChatChart[];
  suggestions?: string[];
}

export interface ChatMessage extends ChatResponse {
  role: 'user' | 'assistant';
}
