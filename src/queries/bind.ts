/* Binds a catalogue query's parameters into final SQL for `sql` mode.

   This is a TypeScript twin of immunity_web's NamedQueryService::paramSettings /
   renderSql, so a query behaves the same locally as it will once registered
   upstream: unknown parameters are rejected, missing required ones throw,
   defaults apply, enums are enforced, numbers are clamped, and every value is
   rendered as a typed literal. Nothing is ever concatenated unescaped. */

import type { ParamSpec, QueryDef } from './types';

const NUMERIC = ['UInt8', 'UInt16', 'UInt32', 'UInt64', 'Int8', 'Int16', 'Int32', 'Int64', 'Float32', 'Float64'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const quote = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function resolve(name: string, spec: ParamSpec, params: Record<string, unknown>): unknown {
  let value: unknown;
  if (name in params) value = params[name];
  else if ('default' in spec) value = spec.default;
  else if (spec.required) throw new Error(`Missing required parameter '${name}'.`);
  else return '';

  if (spec.enum && !spec.enum.includes(String(value))) {
    throw new Error(`Invalid value for '${name}'. Allowed: ${spec.enum.join(', ')}.`);
  }
  return value;
}

/** The SQL literal for one value of one declared type. */
export function literal(name: string, type: string, value: unknown, spec: ParamSpec = { type }): string {
  if (type === 'Date') {
    const s = String(value);
    if (!DATE_RE.test(s)) throw new Error(`Parameter '${name}' must be a YYYY-MM-DD date.`);
    return `toDate('${s}')`;
  }
  if (NUMERIC.includes(type)) {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n)) throw new Error(`Parameter '${name}' must be numeric.`);
    const lo = spec.min !== undefined ? Math.max(n, spec.min) : n;
    return String(spec.max !== undefined ? Math.min(lo, spec.max) : lo);
  }
  if (type.startsWith('Array(')) {
    const inner = type.slice(6, -1);
    if (!Array.isArray(value)) throw new Error(`Parameter '${name}' must be an array.`);
    const items = value.map((v) => {
      if (NUMERIC.includes(inner)) {
        const n = Number(v);
        if (!Number.isFinite(n)) throw new Error(`Parameter '${name}' must contain only numbers.`);
        return String(n);
      }
      return quote(String(v));
    });
    /* CAST keeps an empty array typed, so has() and length() accept it. */
    return `CAST([${items.join(', ')}], '${type}')`;
  }
  return quote(String(value ?? ''));
}

/** Validate `params` against the query's spec and return executable SQL. */
export function bindQuery(def: QueryDef, params: Record<string, unknown>): string {
  const unknown = Object.keys(params).filter((k) => !(k in def.params));
  if (unknown.length) throw new Error(`Unknown parameter(s): ${unknown.join(', ')}.`);

  const values: Record<string, string> = {};
  for (const [name, spec] of Object.entries(def.params)) {
    values[name] = literal(name, spec.type, resolve(name, spec, params), spec);
  }
  return def.sql.replace(/\{(\w+):([^{}]+)\}/g, (match, name: string) => values[name] ?? match);
}

/** Every placeholder the SQL uses, to prove the spec and the SQL agree. */
export function placeholdersIn(sql: string): string[] {
  return [...new Set([...sql.matchAll(/\{(\w+):([^{}]+)\}/g)].map((m) => m[1] as string))];
}
