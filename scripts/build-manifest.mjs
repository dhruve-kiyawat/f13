// Builds public/rounds/index.json and public/lab/index.json from the seeded meta files.
// Usage: node scripts/build-manifest.mjs
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
for (const dir of ['rounds', 'lab']) {
  const d = path.join(ROOT, 'public', dir);
  const metas = [];
  for (const f of (await readdir(d)).filter((f) => f.endsWith('.json') && f !== 'index.json')) {
    const m = JSON.parse(await readFile(path.join(d, f), 'utf8'));
    metas.push({
      slug: m.slug,
      kind: m.kind,
      word: m.word ?? null,
      text: m.request.text,
      language: m.request.language,
      svg: `/${dir}/${m.slug}.svg`,
      photo: m.hasPhoto ? `/${dir}/${m.slug}.png` : null,
      latencyMs: m.latencyMs,
    });
  }
  const order = { drawing: 0, diagram: 1, chart: 2, map: 3 };
  metas.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.slug.localeCompare(b.slug));
  await writeFile(path.join(d, 'index.json'), JSON.stringify(metas, null, 1));
  console.log(dir, metas.length);
}
