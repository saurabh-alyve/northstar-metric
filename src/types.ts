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
