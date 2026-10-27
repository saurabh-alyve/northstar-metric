/* The query catalogue format deliberately mirrors immunity_web's
   config/named_queries.php: a key, a description, one read-only statement with
   ClickHouse {name:Type} placeholders, and a spec per placeholder. That is what
   lets `npm run export:php` turn this folder into the backend's named-query file
   without rewriting anything. */

export interface ParamSpec {
  /** ClickHouse placeholder type: String, Date, UInt32, Array(String), ... */
  type: string;
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  enum?: string[];
  description?: string;
}

export interface QueryDef {
  description: string;
  sql: string;
  params: Record<string, ParamSpec>;
}
