import 'server-only';
import { env, features } from './env';

/**
 * ClickHouse Cloud over its HTTPS interface (no driver dependency).
 * One flat MergeTree table of gameplay + API telemetry; every leaderboard/insight is a single SQL query.
 */
export const TABLE = 'sw_events';

const DDL = `
CREATE TABLE IF NOT EXISTS ${TABLE} (
  ts            DateTime64(3, 'UTC') DEFAULT now64(3),
  name          LowCardinality(String),
  round_id      LowCardinality(String) DEFAULT '',
  player        String DEFAULT '',
  status        UInt16 DEFAULT 0,
  latency_ms    UInt32 DEFAULT 0,
  cached        LowCardinality(String) DEFAULT '',
  kind          LowCardinality(String) DEFAULT '',
  job           LowCardinality(String) DEFAULT '',
  target        String DEFAULT '',
  expected      String DEFAULT '',
  heard         String DEFAULT '',
  noun_ok       UInt8 DEFAULT 0,
  article_ok    UInt8 DEFAULT 0,
  heard_article LowCardinality(String) DEFAULT '',
  lang          LowCardinality(String) DEFAULT '',
  score         Int32 DEFAULT 0,
  n_right       UInt16 DEFAULT 0,
  n_total       UInt16 DEFAULT 0,
  props         String DEFAULT ''
) ENGINE = MergeTree
ORDER BY (name, ts)
TTL toDateTime(ts) + INTERVAL 90 DAY`;

let ready: Promise<void> | null = null;

async function ch(sql: string, body?: string, params: Record<string, string> = {}): Promise<string> {
  const url = new URL(env.clickhouse.url);
  url.searchParams.set('database', env.clickhouse.database);
  if (body !== undefined) url.searchParams.set('query', sql);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-ClickHouse-User': env.clickhouse.user, 'X-ClickHouse-Key': env.clickhouse.password, 'Content-Type': 'text/plain; charset=utf-8' },
    body: body ?? sql,
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${text.slice(0, 200)}`);
  return text;
}

export function ensureSchema(): Promise<void> {
  ready ??= ch(DDL).then(() => undefined).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

const MAP: Record<string, string> = { round: 'round_id', right: 'n_right', total: 'n_total', picked_article: 'heard_article', ms: 'latency_ms' };
const COLS = new Set(['round_id', 'player', 'status', 'latency_ms', 'cached', 'kind', 'job', 'target', 'expected', 'heard', 'noun_ok', 'article_ok', 'heard_article', 'lang', 'score', 'n_right', 'n_total']);

export async function insertEvent(name: string, props: Record<string, string | number | boolean | null>): Promise<void> {
  if (!features.clickhouse) return;
  await ensureSchema();
  const row: Record<string, unknown> = { name };
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    const col = MAP[k] ?? k;
    const val = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    if (COLS.has(col)) row[col] = val;
    else extra[k] = val;
  }
  if (Object.keys(extra).length) row.props = JSON.stringify(extra);
  await ch(`INSERT INTO ${TABLE} FORMAT JSONEachRow`, JSON.stringify(row), {
    input_format_skip_unknown_fields: '1',
    async_insert: '1',
    wait_for_async_insert: '0',
  });
}

/** Read-only query helper; all user-supplied values must go through query params, never string concat. */
export async function query<T>(sql: string, params: Record<string, string | number> = {}): Promise<T[]> {
  if (!features.clickhouse) return [];
  await ensureSchema();
  const p: Record<string, string> = { readonly: '2' };
  for (const [k, v] of Object.entries(params)) p[`param_${k}`] = String(v);
  const text = await ch(`${sql} FORMAT JSONEachRow`, undefined, p);
  return text
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}
