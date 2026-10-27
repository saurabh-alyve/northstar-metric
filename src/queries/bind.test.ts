import { describe, expect, it } from 'vitest';
import { bindQuery, literal, placeholdersIn } from './bind';
import type { QueryDef } from './types';

const def = (sql: string, params: QueryDef['params']): QueryDef => ({ description: 't', sql, params });

describe('literal', () => {
  it('renders a date as a typed literal and rejects anything else', () => {
    expect(literal('d', 'Date', '2026-04-01')).toBe("toDate('2026-04-01')");
    expect(() => literal('d', 'Date', "2026-04-01'; DROP")).toThrow(/YYYY-MM-DD/);
  });

  it('escapes quotes and backslashes in strings', () => {
    expect(literal('s', 'String', "O'Brien\\")).toBe("'O\\'Brien\\\\'");
  });

  it('clamps numbers to min and max and rejects non-numbers', () => {
    expect(literal('n', 'UInt32', 500, { type: 'UInt32', min: 1, max: 100 })).toBe('100');
    expect(literal('n', 'UInt32', -5, { type: 'UInt32', min: 1, max: 100 })).toBe('1');
    expect(() => literal('n', 'UInt32', 'abc')).toThrow(/numeric/);
  });

  it('keeps an empty array typed so has() and length() accept it', () => {
    expect(literal('a', 'Array(String)', [])).toBe("CAST([], 'Array(String)')");
    expect(literal('a', 'Array(String)', ['AHC', "Men's"])).toBe("CAST(['AHC', 'Men\\'s'], 'Array(String)')");
    expect(literal('a', 'Array(UInt32)', [1, 2])).toBe("CAST([1, 2], 'Array(UInt32)')");
    expect(() => literal('a', 'Array(UInt32)', [1, 'x'])).toThrow(/numbers/);
    expect(() => literal('a', 'Array(String)', 'AHC')).toThrow(/array/);
  });
});

describe('bindQuery', () => {
  const d = def('SELECT {a:String}, {b:Date}, {c:Array(String)}', {
    a: { type: 'String', default: 'x', enum: ['x', 'y'] },
    b: { type: 'Date', required: true },
    c: { type: 'Array(String)', default: [] },
  });

  it('applies defaults and fills every placeholder', () => {
    expect(bindQuery(d, { b: '2026-01-02' })).toBe("SELECT 'x', toDate('2026-01-02'), CAST([], 'Array(String)')");
  });

  it('rejects unknown parameters, as the backend does', () => {
    expect(() => bindQuery(d, { b: '2026-01-02', nope: 1 })).toThrow(/Unknown parameter/);
  });

  it('rejects a missing required parameter and a bad enum value', () => {
    expect(() => bindQuery(d, {})).toThrow(/Missing required parameter 'b'/);
    expect(() => bindQuery(d, { b: '2026-01-02', a: 'z' })).toThrow(/Allowed: x, y/);
  });

  it('cannot be used to inject SQL through a string parameter', () => {
    const sql = bindQuery(def('SELECT {s:String}', { s: { type: 'String' } }), { s: "'; DROP TABLE t; --" });
    expect(sql).toBe("SELECT '\\'; DROP TABLE t; --'");
  });
});

describe('placeholdersIn', () => {
  it('lists each placeholder once', () => {
    expect(placeholdersIn('{a:Date} {b:Array(String)} {a:Date}').sort()).toEqual(['a', 'b']);
  });
});
