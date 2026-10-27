import type { QueryDef } from './types';
import { D2C_QUERIES } from './d2c';
import { ALLIANCE_QUERIES } from './alliances';

/** Every Northstar query, keyed exactly as the backend will register it. */
export const CATALOG: Record<string, QueryDef> = {
  ...D2C_QUERIES,
  ...ALLIANCE_QUERIES,
};

export function definition(key: string): QueryDef {
  const def = CATALOG[key];
  if (!def) throw new Error(`Unknown query key '${key}'.`);
  return def;
}
