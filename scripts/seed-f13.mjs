// Seeds real F13 Espresso output into public/ so the app (and DEMO_MODE) can play from cache.
// Usage: node --env-file=.env --dns-result-order=ipv4first scripts/seed-f13.mjs [filter]
// Respects F13 limits: <=2 requests/s, <=2 in flight, 300 s timeout, no auto-retry,
// Retry-After on 429, one backoff retry on 502/504. Idempotent: skips files that exist.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.F13_API_BASE || 'https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1';
const KEY = process.env.F13_API_KEY;
if (!KEY) throw new Error('F13_API_KEY missing');

const filter = process.argv[2];
const list = JSON.parse(await readFile(path.join(ROOT, 'scripts/seed-list.json'), 'utf8'))
  .filter((e) => !filter || e.slug.includes(filter) || e.dest === filter || e.kind === filter);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

// --- tiny limiter: max 2 in flight, min 550 ms between starts ---
let lastStart = 0;
let inFlight = 0;
async function slot() {
  for (;;) {
    const wait = lastStart + 550 - Date.now();
    if (inFlight < 2 && wait <= 0) { inFlight++; lastStart = Date.now(); return; }
    await sleep(Math.max(wait, 100));
  }
}

async function callF13(entry, attempt = 0) {
  const body = { model: 'espresso', messages: [{ role: 'user', content: entry.text }] };
  if (entry.labels) body.labels = true;
  if (entry.language) body.language = entry.language;
  if (entry.photo) body.photo = true;
  await slot();
  const t0 = Date.now();
  let res;
  try {
    res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
  } finally {
    inFlight--;
  }
  const ms = Date.now() - t0;
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after') || 1);
    console.log(`  429 ${entry.slug}, waiting ${ra}s`);
    await sleep(ra * 1000 + 100);
    return callF13(entry, attempt);
  }
  if ((res.status === 502 || res.status === 504) && attempt === 0) {
    console.log(`  ${res.status} ${entry.slug}, retrying once in 3s`);
    await sleep(3000);
    return callF13(entry, 1);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, status: res.status, ms, error: json?.error };
  return { ok: true, status: res.status, ms, json };
}

function cacheKey(e) {
  const canon = JSON.stringify({ v: 1, text: e.text.trim(), labels: !!e.labels, language: e.language || 'en', photo: !!e.photo, image: null });
  return createHash('sha256').update(canon).digest('hex').slice(0, 32);
}

const results = [];
await Promise.all(list.map(async (e) => {
  const dir = path.join(ROOT, 'public', e.dest === 'rounds' ? 'rounds' : 'lab');
  await mkdir(dir, { recursive: true });
  const svgPath = path.join(dir, `${e.slug}.svg`);
  const metaPath = path.join(dir, `${e.slug}.json`);
  if (await exists(svgPath)) { console.log(`skip ${e.slug}`); return; }
  const r = await callF13(e);
  if (!r.ok) {
    console.log(`FAIL ${e.slug} ${r.status} ${r.ms}ms ${r.error?.code || ''} ${r.error?.message || ''}`);
    results.push({ slug: e.slug, ok: false, status: r.status, ms: r.ms });
    return;
  }
  const svg = r.json.choices?.[0]?.message?.content ?? '';
  await writeFile(svgPath, svg);
  let hasPhoto = false;
  const b64 = r.json.generated_image?.image?.b64_json;
  if (b64) { await writeFile(path.join(dir, `${e.slug}.png`), Buffer.from(b64, 'base64')); hasPhoto = true; }
  const textCount = (svg.match(/<text\b/g) || []).length;
  const meta = { slug: e.slug, requestHash: cacheKey(e), request: { text: e.text, labels: !!e.labels, language: e.language || 'en', photo: !!e.photo }, kind: e.kind || 'drawing', word: e.word, hasPhoto, latencyMs: r.ms, bytes: svg.length, textCount, createdAt: new Date().toISOString() };
  await writeFile(metaPath, JSON.stringify(meta, null, 2));
  console.log(`ok   ${e.slug} ${r.ms}ms ${Math.round(svg.length / 1024)}KB texts=${textCount} photo=${hasPhoto}`);
  results.push({ slug: e.slug, ok: true, ms: r.ms });
}));

const ok = results.filter((r) => r.ok);
const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
console.log(`\nDONE ${ok.length}/${results.length} ok; p50=${ms[Math.floor(ms.length / 2)] ?? '-'}ms p95=${ms[Math.floor(ms.length * 0.95)] ?? '-'}ms`);
