/* The one place a query leaves the browser.

   Two modes behind a single `runQuery(key, params)`:

   sql    local development. The catalogue's SQL is bound in the browser
          (queries/bind.ts) and sent through the backend's click-house-query-tool.
          It needs a token whose user may run raw queries.
   named  production. Only the key and parameters are sent to run-named-query-tool;
          the SQL must be registered upstream (npm run export:php).

   Both go to POST {api}/mcp_data_tools as JSON-RPC over the user's bearer token,
   and both come back in the same JSON-RPC -> tool content -> JSON envelope, so
   everything below the transport is mode-blind. */

import { getSessionToken, refreshAccessToken } from './auth';
import { MCP_ENDPOINT, QUERY_MODE } from './endpoints';
import { bindQuery } from './queries/bind';
import { definition } from './queries/catalog';
import type { Row } from './types';

interface McpBody {
  /* A JSON-RPC error is { message }; a gateway 401 carries a plain string. */
  error?: { message?: string } | string;
  result?: { isError?: boolean; content?: { type: string; text?: string }[] };
}

const AUTH_TEXT = /not authori[sz]ed|authentication/i;
const TIMEOUT_TEXT = /cURL error 28|Operation timed out|max_execution_time/i;
const TIMEOUT_RETRIES = 2;
const CACHE_MS = 5 * 60_000;

/** Keep only the parameters the query declares: callers hold one superset of
 *  filters and windows, and the backend rejects any parameter a query does not
 *  list. */
export function pickParams(key: string, all: Record<string, unknown>): Record<string, unknown> {
  const declared = definition(key).params;
  return Object.fromEntries(Object.entries(all).filter(([k]) => k in declared));
}

async function callTool(name: string, args: Record<string, unknown>, token: string | null, label: string) {
  const res = await fetch(`${MCP_ENDPOINT}?key=${encodeURIComponent(label)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: {
      'Content-Type': 'application/json',
      /* The endpoint negotiates SSE; without event-stream in Accept it 406s. */
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  let body: McpBody | null = null;
  try { body = await res.json(); } catch { /* non-JSON body */ }
  return { res, body };
}

const bodyText = (body: McpBody | null): string => {
  const e = body?.error;
  return (typeof e === 'string' ? e : e?.message) || body?.result?.content?.[0]?.text || '';
};

const isUnauthorized = (res: Response, body: McpBody | null): boolean =>
  res.status === 401 || res.status === 403 || AUTH_TEXT.test(bodyText(body)) && (res.status >= 400 || !!body?.result?.isError || typeof body?.error === 'string');

/* The warehouse idle-scales: the first query after a quiet period can burn the
   backend's whole 30s budget and come back as a cURL timeout. That is a healthy
   warehouse waking up, so retry rather than show an error screen. */
async function send(name: string, args: Record<string, unknown>, label: string): Promise<McpBody> {
  let token = getSessionToken();
  let { res, body } = await callTool(name, args, token, label);

  if (isUnauthorized(res, body) && token) {
    try {
      token = await refreshAccessToken();
      ({ res, body } = await callTool(name, args, token, label));
    } catch { /* unrenewable: fall through to the original rejection */ }
  }
  for (let i = 0; i < TIMEOUT_RETRIES && TIMEOUT_TEXT.test(bodyText(body)); i++) {
    ({ res, body } = await callTool(name, args, token, label));
  }
  if (isUnauthorized(res, body)) throw new Error('NOT_AUTHORIZED');
  if (body?.error) throw new Error(bodyText(body));
  if (!body) throw new Error(`HTTP_${res.status}`);
  return body;
}

/** The useful part of a tool failure. ClickHouse failures arrive as a prefix
 *  followed by a pretty-printed JSON body whose `exception` field is the message
 *  worth showing; the first line alone is just "{". */
export function describeFailure(text: string): string {
  const exception = /"exception":\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
  const message = exception ? exception.replace(/\\n/g, ' ').replace(/\\"/g, '"') : text.replace(/\s+/g, ' ');
  const prefix = /^[^{]*?(?=\{|$)/.exec(text)?.[0].trim();
  const full = exception && prefix ? `${prefix} ${message}` : message;
  return full.length > 400 ? `${full.slice(0, 400)}…` : full;
}

/** Rows out of the JSON-RPC -> content -> JSON nesting. Exported for tests. */
export function rowsFrom(body: McpBody): Row[] {
  const text = body.result?.content?.[0]?.text;
  if (!text) throw new Error('EMPTY_RESPONSE');
  let payload: { data?: unknown; error?: unknown; status?: unknown; message?: unknown; exception?: unknown };
  try { payload = JSON.parse(text); } catch {
    /* A tool error is plain text, not JSON: surface it as the message. */
    if (body.result?.isError || /failed|error/i.test(text)) throw new Error(describeFailure(text));
    throw new Error('BAD_PAYLOAD');
  }
  if (payload.error) throw new Error(String(payload.error));
  if (payload.status === 'false') throw new Error(String(payload.message || 'Query rejected'));
  if (!Array.isArray(payload.data)) throw new Error('BAD_PAYLOAD');
  return payload.data as Row[];
}

const cache = new Map<string, { at: number; rows: Promise<Row[]> }>();

/** Run one catalogue query. Identical in-flight and recent calls share a result. */
export function runQuery(key: string, params: Record<string, unknown> = {}): Promise<Row[]> {
  const picked = pickParams(key, params);
  const id = `${QUERY_MODE}|${key}|${JSON.stringify(picked)}`;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;

  const def = definition(key);
  const call = QUERY_MODE === 'sql'
    ? send('click-house-query-tool', { query: bindQuery(def, picked) }, key)
    : send('run-named-query-tool', { key, params: picked }, key);
  const rows = call.then(rowsFrom);
  /* A failure must not be cached, or one cold-start error sticks for five minutes. */
  rows.catch(() => cache.delete(id));
  cache.set(id, { at: Date.now(), rows });
  return rows;
}

export const clearQueryCache = (): void => cache.clear();
