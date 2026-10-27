import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueryCache, pickParams, rowsFrom, runQuery } from './warehouse';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  store.set('ns_session', JSON.stringify({ token: 'tok', user: { id: 1 }, loginAt: 'x' }));
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  clearQueryCache();
});
afterEach(() => vi.unstubAllGlobals());

const reply = (text: string, status = 200, isError = false) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { isError, content: [{ type: 'text', text }] } }), { status });

const params = { scan_from: '2026-01-01', scan_to: '2026-01-31', categories: [], gran: 'week' };

describe('pickParams', () => {
  it('keeps only what the query declares', () => {
    const picked = pickParams('northstar_d2c_dow', { ...params, channels: ['x'], from: '2026-01-01' });
    expect(Object.keys(picked).sort()).toEqual(['categories', 'scan_from', 'scan_to']);
  });
});

describe('rowsFrom', () => {
  const wrap = (text: string) => ({ result: { content: [{ type: 'text', text }] } });

  it('unwraps the JSON-RPC, content and JSON nesting', () => {
    expect(rowsFrom(wrap('{"data":[{"a":1}]}'))).toEqual([{ a: 1 }]);
  });

  it('turns a rejected query into an error instead of an empty page', () => {
    expect(() => rowsFrom(wrap('{"status":"false","message":"validation failed"}'))).toThrow('validation failed');
    expect(() => rowsFrom(wrap('{"error":"boom"}'))).toThrow('boom');
    expect(() => rowsFrom(wrap('ClickHouse query failed: bad column'))).toThrow('ClickHouse query failed');
    expect(() => rowsFrom({ result: { content: [] } })).toThrow('EMPTY_RESPONSE');
  });
});

describe('runQuery', () => {
  it('in sql mode sends bound SQL through the raw query tool, with the bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply('{"data":[{"dow":"1","orders":"3","gwp":9}]}'));
    vi.stubGlobal('fetch', fetchMock);
    const rows = await runQuery('northstar_d2c_dow', params);
    expect(rows).toEqual([{ dow: '1', orders: '3', gwp: 9 }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/mcp_data_tools?key=northstar_d2c_dow');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const sent = JSON.parse(String(init.body)).params as { name: string; arguments: { query: string } };
    expect(sent.name).toBe('click-house-query-tool');
    expect(sent.arguments.query).toContain("toDate('2026-01-01')");
    expect(sent.arguments.query).not.toMatch(/\{\w+:[^{}]+\}/);
  });

  it('shares one request between identical concurrent calls', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(reply('{"data":[]}')));
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([runQuery('northstar_d2c_dow', params), runQuery('northstar_d2c_dow', params)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a cold warehouse that timed out', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply('ClickHouse query failed: cURL error 28: Operation timed out', 200, true))
      .mockResolvedValueOnce(reply('{"data":[{"a":1}]}'));
    vi.stubGlobal('fetch', fetchMock);
    expect(await runQuery('northstar_d2c_dow', params)).toEqual([{ a: 1 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes an expired token once and retries', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"status":"false","error":"Can not finish authentication!"}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jsonData: { access_token: 'fresh' } }), { status: 200 }))
      .mockResolvedValueOnce(reply('{"data":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    await runQuery('northstar_d2c_dow', params);
    const retry = fetchMock.mock.calls[2] as [string, RequestInit];
    expect((retry[1].headers as Record<string, string>).Authorization).toBe('Bearer fresh');
  });

  it('reports NOT_AUTHORIZED when the token cannot be renewed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response('{"status":"false","error":"Can not finish authentication!"}', { status: 401 }))));
    await expect(runQuery('northstar_d2c_dow', params)).rejects.toThrow('NOT_AUTHORIZED');
  });

  it('does not cache a failure', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply('ClickHouse query failed: nope', 200, true))
      .mockResolvedValueOnce(reply('{"data":[{"ok":1}]}'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(runQuery('northstar_d2c_dow', params)).rejects.toThrow();
    expect(await runQuery('northstar_d2c_dow', params)).toEqual([{ ok: 1 }]);
  });
});
