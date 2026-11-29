// Checks ClickHouse, creates sw_events (same DDL as lib/server/clickhouse.ts), and backfills the real F13 latencies
// measured while seeding (public/*/<slug>.json). Idempotent: backfill skipped if already present.
// Usage: node --env-file=.env scripts/clickhouse-setup.mjs
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const { CLICKHOUSE_URL: URL_, CLICKHOUSE_USER: USER = 'default', CLICKHOUSE_PASSWORD: PW, CLICKHOUSE_DATABASE: DB = 'default' } = process.env;
async function ch(sql, body) {
  const u = new URL(URL_);
  u.searchParams.set('database', DB);
  if (body !== undefined) u.searchParams.set('query', sql);
  const r = await fetch(u, { method: 'POST', headers: { 'X-ClickHouse-User': USER, 'X-ClickHouse-Key': PW }, body: body ?? sql });
  const t = await r.text();
  if (!r.ok) throw new Error(`${r.status}: ${t.slice(0, 200)}`);
  return t.trim();
}
console.log('SELECT 1 →', await ch('SELECT 1'), '| version', await ch('SELECT version()'));
const src = await readFile(path.join(ROOT, 'lib/server/clickhouse.ts'), 'utf8');
const ddl = /const DDL = `([\s\S]*?)`;/.exec(src)[1].replace('${TABLE}', 'sw_events');
await ch(ddl);
console.log('table sw_events ready');
const have = Number(await ch(`SELECT count() FROM sw_events WHERE name = 'f13_call' AND job = 'seed'`));
if (have === 0) {
  const rows = [];
  for (const dir of ['rounds', 'lab']) {
    for (const f of await readdir(path.join(ROOT, 'public', dir))) {
      if (!f.endsWith('.json') || f === 'index.json' || f.includes('.vocab') || f.includes('.narration')) continue;
      const m = JSON.parse(await readFile(path.join(ROOT, 'public', dir, f), 'utf8'));
      if (!m.latencyMs) continue;
      rows.push({ ts: m.createdAt.replace('T', ' ').replace('Z', ''), name: 'f13_call', status: 200, latency_ms: m.latencyMs, cached: 'none', kind: m.kind, job: 'seed', props: JSON.stringify({ slug: m.slug, photo: m.request.photo }) });
    }
  }
  await ch('INSERT INTO sw_events FORMAT JSONEachRow', rows.map((r) => JSON.stringify(r)).join('\n'));
  console.log('backfilled', rows.length, 'real F13 calls from seeding');
}
console.log(await ch(`SELECT kind, count() n, round(quantile(0.5)(latency_ms)) p50, round(quantile(0.95)(latency_ms)) p95 FROM sw_events WHERE name='f13_call' GROUP BY kind ORDER BY n DESC FORMAT PrettyCompactMonoBlock`));
