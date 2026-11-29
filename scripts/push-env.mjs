// Pushes non-empty .env values to the linked Vercel project (production) via stdin. Prints names only, never values.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const SKIP = new Set(['GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION']);
const only = process.argv.slice(2);
const env = {};
for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (!m) continue;
  const v = m[2].trim().replace(/^"(.*)"$/, '$1');
  if (v && !SKIP.has(m[1])) env[m[1]] = v;
}
for (const [k, v] of Object.entries(env)) {
  if (only.length && !only.includes(k)) continue;
  let r = spawnSync('npx vercel env add ' + k + ' production', { shell: true, input: v, encoding: 'utf8' });
  // Already there? Change it in place (no delete needed).
  if (r.status !== 0 && /already exists/.test(r.stdout + r.stderr)) r = spawnSync('npx vercel env update ' + k + ' production --yes', { shell: true, input: v, encoding: 'utf8' });
  const ok = r.status === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${k}${ok ? '' : ' :: ' + (r.stderr || '').split('\n').filter((l) => /Error/.test(l)).join(' ').slice(0, 160)}`);
}
