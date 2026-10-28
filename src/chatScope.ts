/* What the chat is answering about: the dashboard on screen and the choices made
   on it. The dashboard publishes it; the chat reads it when a question is sent,
   so an answer always matches the numbers the user is looking at. A tiny store
   rather than a context, because the page and the widget are siblings. */

import { useSyncExternalStore } from 'react';
import type { Measure } from './format';
import type { CompareId, Range } from './windows';

export interface ChatScope {
  /** Key into the dashboard registry (src/config/dashboards.ts). */
  dashboard: string;
  range: Range;
  compare: CompareId;
  measure: Measure;
  /** Filter id -> the names picked in it. An empty list means all. */
  selected: Record<string, string[]>;
  asOf: string;
}

let current: ChatScope | null = null;
const listeners = new Set<() => void>();

export const getChatScope = (): ChatScope | null => current;

export function setChatScope(next: ChatScope | null): void {
  current = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export const useChatScope = (): ChatScope | null => useSyncExternalStore(subscribe, getChatScope);

/** One conversation per dashboard and filter selection, as Lighthouse keeps one
 *  per selection. The period, comparison and measure are not part of it: they
 *  change constantly, and every answer states the period it was worked out for. */
export function chatScopeKey(scope: ChatScope): string {
  const picked = Object.keys(scope.selected)
    .filter((id) => (scope.selected[id] ?? []).length > 0)
    .sort()
    .map((id) => [id, [...(scope.selected[id] ?? [])].sort()]);
  return `${scope.dashboard}:${JSON.stringify(picked)}`;
}
