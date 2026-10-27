/* One public environment value selects the Alyve backend subdomain, exactly as
   Lighthouse Pro does.

   VITE_API_SERVER is the changing part of the hostname:
     dev | preprod | protect | mprod | prod

   There is no default: an unset variable throws rather than quietly serving
   dev, because a silent default is indistinguishable from a mis-scoped
   deployment variable. Vite exposes VITE_* values to the browser, so this must
   never contain credentials.

   VITE_QUERY_MODE picks how queries reach the warehouse (see warehouse.ts):
     sql    local development: the SQL in src/queries is bound in the browser
     named  production: only a query key and parameters leave the browser */

export const API_DOMAIN = 'immunityhealth.me';

export type QueryMode = 'sql' | 'named';

export function endpointsFor(configured: string | undefined) {
  const environment = configured?.trim().toLowerCase();
  if (!environment || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(environment)) {
    throw new Error('VITE_API_SERVER must be set to a subdomain such as dev, preprod, protect, mprod, or prod');
  }
  const server = `https://${environment}.${API_DOMAIN}`;
  const api = `${server}/api`;
  return { server, api, mcp: `${api}/mcp_data_tools` };
}

export function queryModeFor(configured: string | undefined): QueryMode {
  const mode = (configured ?? 'sql').trim().toLowerCase();
  if (mode !== 'sql' && mode !== 'named') {
    throw new Error(`VITE_QUERY_MODE must be "sql" or "named", got "${configured}"`);
  }
  return mode;
}

/* Vite injects import.meta.env in the browser bundle; scripts run under tsx,
   where it does not exist. process.env is the same variable read from the only
   place a Node process can see it, not a second source of truth. */
const read = (name: 'VITE_API_SERVER' | 'VITE_QUERY_MODE'): string | undefined =>
  import.meta.env?.[name] ?? (typeof process !== 'undefined' ? process.env?.[name] : undefined);

const endpoints = endpointsFor(read('VITE_API_SERVER'));

export const API_SERVER = endpoints.server;
export const API_ENDPOINT = endpoints.api;
export const MCP_ENDPOINT = endpoints.mcp;
export const QUERY_MODE: QueryMode = queryModeFor(read('VITE_QUERY_MODE'));
