import { useEffect, useState } from 'react';
import { pickParams, runQuery } from './warehouse';
import type { Row } from './types';

export interface RowsState {
  /** The latest settled rows. Kept while a newer request loads, so filters do
   *  not blank the page. Null until the first answer, and after a failure. */
  rows: Row[] | null;
  /** True while the rows on screen are not yet for the current parameters. */
  loading: boolean;
  /** The failure for the *current* parameters, if any. */
  error: string | null;
}

/** Run one catalogue query for the given parameters and re-run when they change.
 *  Only parameters the query declares take part, so one shared bag of windows and
 *  filters can be handed to every widget. A late reply for superseded parameters
 *  is dropped rather than overwriting a newer answer. */
export function useRows(key: string | null, params: Record<string, unknown>): RowsState {
  const paramsJson = key ? JSON.stringify(pickParams(key, params)) : '';
  const sig = key ? `${key}|${paramsJson}` : '';
  const [state, setState] = useState<{ sig: string; rows: Row[] | null; error: string | null }>({
    sig: '', rows: null, error: null,
  });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const mine = `${key}|${paramsJson}`;
    runQuery(key, JSON.parse(paramsJson) as Record<string, unknown>)
      .then((rows) => { if (!cancelled) setState({ sig: mine, rows, error: null }); })
      .catch((e: unknown) => {
        if (!cancelled) setState((s) => ({ sig: mine, rows: s.rows, error: e instanceof Error ? e.message : String(e) }));
      });
    return () => { cancelled = true; };
  }, [key, paramsJson]);

  const error = state.sig === sig ? state.error : null;
  return {
    /* Rows from different parameters are kept while loading, but never beside an
       error: stale numbers under a failure banner read as current. */
    rows: error ? null : state.rows,
    loading: !!key && state.sig !== sig,
    error,
  };
}
