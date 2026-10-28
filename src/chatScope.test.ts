import { describe, expect, it } from 'vitest';
import { chatScopeKey, getChatScope, setChatScope, type ChatScope } from './chatScope';

const base: ChatScope = {
  dashboard: 'd2c', range: { from: '2026-04-01', to: '2026-10-28' }, compare: 'mom', measure: 'money', selected: {}, asOf: '2026-10-28',
};

describe('chat scope', () => {
  it('keeps one conversation per dashboard and filter selection, ignoring period, comparison and measure', () => {
    const other = { ...base, range: { from: '2026-10-01', to: '2026-10-28' }, compare: 'yoy' as const, measure: 'count' as const };
    expect(chatScopeKey(other)).toBe(chatScopeKey(base));
  });

  it('treats an empty filter as all, and ignores the order of picks', () => {
    expect(chatScopeKey({ ...base, selected: { categories: [] } })).toBe(chatScopeKey(base));
    expect(chatScopeKey({ ...base, selected: { categories: ['KLI', 'Cult'] } }))
      .toBe(chatScopeKey({ ...base, selected: { categories: ['Cult', 'KLI'] } }));
  });

  it('separates dashboards and different picks', () => {
    expect(chatScopeKey({ ...base, dashboard: 'alliances' })).not.toBe(chatScopeKey(base));
    expect(chatScopeKey({ ...base, selected: { categories: ['Cult'] } })).not.toBe(chatScopeKey(base));
  });

  it('holds what the dashboard publishes', () => {
    setChatScope(base);
    expect(getChatScope()).toBe(base);
    setChatScope(null);
    expect(getChatScope()).toBeNull();
  });
});
