import 'server-only';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import nodePath from 'node:path';

// Paths here are runtime-only (cache dir, seeded files); keep bundler tracing scoped via next.config outputFileTracingIncludes.
const path = { join: (...s: string[]) => nodePath.join(/*turbopackIgnore: true*/ ...s) };

export type CachedDrawing = {
  key: string;
  svg: string;
  photoB64?: string;
  latencyMs: number;
  createdAt: string;
};
export type CacheHit = CachedDrawing & { source: 'memory' | 'disk' | 'seed' };

export type CacheKeyInput = { text?: string; labels?: boolean; language?: string; photo?: boolean; imageSha256?: string | null };

/** Must match scripts/seed-f13.mjs so seeded files are found by key. */
export function cacheKey(i: CacheKeyInput): string {
  const canon = JSON.stringify({
    v: 1,
    text: (i.text ?? '').trim(),
    labels: !!i.labels,
    language: i.language || 'en',
    photo: !!i.photo,
    image: i.imageSha256 ?? null,
  });
  return createHash('sha256').update(canon).digest('hex').slice(0, 32);
}

const MEM_MAX = 120;
const g = globalThis as unknown as { __svgMem?: Map<string, CachedDrawing>; __seedIndex?: Promise<Map<string, string>> };
const mem = (g.__svgMem ??= new Map());

const DISK_DIR = process.env.CACHE_DIR || (process.env.VERCEL ? '/tmp/strichwort-cache' : path.join(process.cwd(), '.cache', 'f13'));
const SEED_DIRS = ['rounds', 'lab'].map((d) => path.join(process.cwd(), 'public', d));

function remember(e: CachedDrawing) {
  mem.delete(e.key);
  mem.set(e.key, e);
  while (mem.size > MEM_MAX) mem.delete(mem.keys().next().value!);
}

/** key -> base path (without extension) of seeded files shipped in public/. */
function seedIndex(): Promise<Map<string, string>> {
  g.__seedIndex ??= (async () => {
    const idx = new Map<string, string>();
    for (const dir of SEED_DIRS) {
      let files: string[] = [];
      try {
        files = await readdir(dir);
      } catch {
        continue;
      }
      await Promise.all(
        files
          .filter((f) => f.endsWith('.json'))
          .map(async (f) => {
            try {
              // The cache key is recomputed from the stored request (no hash stored in the repo: scanners read hex as secrets).
              const meta = JSON.parse(await readFile(path.join(dir, f), 'utf8')) as { request?: CacheKeyInput };
              if (meta.request) idx.set(cacheKey(meta.request), path.join(dir, f.replace(/\.json$/, '')));
            } catch {
              /* ignore broken meta */
            }
          }),
      );
    }
    return idx;
  })();
  return g.__seedIndex;
}

export async function cacheGet(key: string): Promise<CacheHit | null> {
  const m = mem.get(key);
  if (m) return { ...m, source: 'memory' };
  try {
    const raw = await readFile(path.join(DISK_DIR, `${key}.json`), 'utf8');
    const e = JSON.parse(raw) as CachedDrawing;
    remember(e);
    return { ...e, source: 'disk' };
  } catch {
    /* miss */
  }
  const base = (await seedIndex()).get(key);
  if (base) {
    try {
      const svg = await readFile(`${base}.svg`, 'utf8');
      let photoB64: string | undefined;
      try {
        photoB64 = (await readFile(`${base}.png`)).toString('base64');
      } catch {
        /* no photo */
      }
      const meta = JSON.parse(await readFile(`${base}.json`, 'utf8')) as { latencyMs?: number; createdAt?: string };
      const e: CachedDrawing = { key, svg, photoB64, latencyMs: meta.latencyMs ?? 0, createdAt: meta.createdAt ?? '' };
      remember(e);
      return { ...e, source: 'seed' };
    } catch {
      /* broken seed */
    }
  }
  return null;
}

export async function cachePut(e: CachedDrawing): Promise<void> {
  remember(e);
  try {
    await mkdir(DISK_DIR, { recursive: true });
    await writeFile(path.join(DISK_DIR, `${e.key}.json`), JSON.stringify(e));
  } catch {
    /* read-only FS: memory only */
  }
}
