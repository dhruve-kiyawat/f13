// Pre-generates vocab (Gemini) + narration (Gradium) for curated rounds through the running app's own API,
// so demo rounds are instant and survive any upstream outage.
// Usage: (dev server running) node scripts/seed-voice.mjs [slug]
import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.APP_URL || 'http://localhost:3000';
const only = process.argv[2];
const rounds = JSON.parse(await readFile(path.join(ROOT, 'public/rounds/index.json'), 'utf8')).filter((r) => !only || r.slug === only);
const exists = (p) => access(p).then(() => true, () => false);

/** Same label grouping as lib/svg-kit.ts (texts outside components, wrapped lines merged). */
export function extractLabels(svg) {
  const body = svg.replace(/<g id="component-[\s\S]*?<\/g>\s*<\/g>/g, '');
  const fs = parseFloat(/font-size="([\d.]+)"/.exec(body)?.[1] ?? '20');
  const texts = [...body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({
    x: parseFloat(/\bx="(-?[\d.]+)"/.exec(m[1])?.[1] ?? '0'),
    y: parseFloat(/\by="(-?[\d.]+)"/.exec(m[1])?.[1] ?? '0'),
    anchor: /text-anchor="(\w+)"/.exec(m[1])?.[1] ?? '',
    t: m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(),
  }));
  const blocks = [];
  for (const t of texts) {
    const prev = blocks.at(-1)?.at(-1);
    if (prev && Math.abs(prev.x - t.x) < 0.6 && prev.anchor === t.anchor && t.y - prev.y > 0 && t.y - prev.y < fs * 1.7) blocks.at(-1).push(t);
    else blocks.push([t]);
  }
  return blocks.map((b) => b.map((t) => t.t).reduce((acc, l) => (acc === '' ? l : acc.endsWith('-') ? acc.slice(0, -1) + l : `${acc} ${l}`), ''));
}

for (const r of rounds) {
  const vocabPath = path.join(ROOT, 'public/rounds', `${r.slug}.vocab.json`);
  const narrPath = path.join(ROOT, 'public/rounds', `${r.slug}.narration.json`);
  const wavPath = path.join(ROOT, 'public/rounds', `${r.slug}.wav`);
  let vocab;
  if (await exists(vocabPath)) vocab = JSON.parse(await readFile(vocabPath, 'utf8'));
  else {
    const svg = await readFile(path.join(ROOT, 'public', r.svg), 'utf8');
    const labels = extractLabels(svg);
    const res = await fetch(`${BASE}/api/vocab`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ object: r.text, labels }) });
    vocab = await res.json();
    if (!res.ok || !vocab.items?.some((i) => i.article)) {
      console.log(`vocab FAIL ${r.slug} ${res.status}`);
      continue;
    }
    await writeFile(vocabPath, JSON.stringify(vocab, null, 1));
    console.log(`vocab ok ${r.slug} ${labels.length} labels → ${vocab.object.display}`);
  }
  if (await exists(narrPath)) continue;
  const narrated = vocab.items.filter((i) => i.article).slice(0, 8);
  const segments = [vocab.intro, ...narrated.map((i) => i.display)];
  const res = await fetch(`${BASE}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ segments }) });
  const n = await res.json();
  if (!res.ok || !n.audio) {
    console.log(`tts FAIL ${r.slug} ${res.status}`);
    continue;
  }
  await writeFile(wavPath, Buffer.from(n.audio.split(',')[1], 'base64'));
  await writeFile(narrPath, JSON.stringify({ audio: `/rounds/${r.slug}.wav`, segments: n.segments, duration: n.duration, voice: n.voice, labels: narrated.map((i) => i.label) }, null, 1));
  console.log(`tts ok ${r.slug} ${n.duration.toFixed(1)}s, ${n.segments.length}/${segments.length} segments`);
}
