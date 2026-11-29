import 'server-only';
import { createHash } from 'node:crypto';
import { env } from './env';
import { f13Limiter } from './queue';
import { cacheGet, cacheKey, cachePut, type CacheHit } from './cache';
import { track } from './analytics';

export type DrawInput = {
  text?: string;
  labels?: boolean;
  language?: string;
  photo?: boolean;
  image?: { mime: string; bytes: Buffer };
  priority?: boolean;
};

export type DrawOk = {
  ok: true;
  key: string;
  svg: string;
  photoB64?: string;
  cached: CacheHit['source'] | false;
  latencyMs: number;
};
export type DrawErr = {
  ok: false;
  key: string;
  status: number;
  code: 'unsupported_request' | 'invalid_request' | 'key_invalid' | 'rate_limited' | 'upstream_down' | 'demo_miss' | 'no_key' | 'bad_output';
  message: string;
  retryAfter?: number;
};
export type DrawResult = DrawOk | DrawErr;

const MAX_SVG = 3 * 1024 * 1024;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function draw(input: DrawInput): Promise<DrawResult> {
  const imageSha256 = input.image ? createHash('sha256').update(input.image.bytes).digest('hex') : null;
  const key = cacheKey({ text: input.text, labels: input.labels, language: input.language, photo: input.photo, imageSha256 });

  const hit = await cacheGet(key);
  if (hit) {
    void track('f13_call', { key, status: 200, cached: hit.source, latency_ms: 0, kind: input.image ? 'reference' : 'text' });
    return { ok: true, key, svg: hit.svg, photoB64: hit.photoB64, cached: hit.source, latencyMs: hit.latencyMs };
  }
  if (env.demoMode) return { ok: false, key, status: 503, code: 'demo_miss', message: 'Demo mode: this picture is not in the cache.' };
  if (!env.f13Key) return { ok: false, key, status: 503, code: 'no_key', message: 'The drawing service is not configured.' };

  const body: Record<string, unknown> = {
    model: 'espresso',
    messages: [
      {
        role: 'user',
        content: input.image
          ? [
              ...(input.text ? [{ type: 'text', text: input.text }] : []),
              { type: 'image_url', image_url: { url: `data:${input.image.mime};base64,${input.image.bytes.toString('base64')}` } },
            ]
          : input.text,
      },
    ],
  };
  if (input.labels) body.labels = true;
  if (input.language) body.language = input.language;
  if (input.photo) body.photo = true;

  const limiter = f13Limiter(env.f13MaxInFlight);
  const t0 = Date.now();
  let attempt = 0;
  let rateRetries = 0;
  for (;;) {
    const res = await limiter
      .schedule(
        () =>
          fetch(`${env.f13Base}/chat/completions`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.f13Key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(300_000),
            cache: 'no-store',
          }),
        input.priority,
      )
      .catch((e: unknown) => ({ networkError: e }) as const);

    const latencyMs = Date.now() - t0;
    if ('networkError' in res) {
      if (attempt === 0) {
        attempt++;
        await sleep(2000);
        continue;
      }
      void track('f13_call', { key, status: 0, cached: 'none', latency_ms: latencyMs, kind: input.image ? 'reference' : 'text' });
      return { ok: false, key, status: 503, code: 'upstream_down', message: 'The drawing service did not answer.' };
    }

    if (res.status === 429 && rateRetries < 3) {
      rateRetries++;
      const ra = Math.min(10, Number(res.headers.get('retry-after')) || 1);
      limiter.backoff(ra * 1000);
      await sleep(ra * 1000);
      continue;
    }
    if ((res.status === 502 || res.status === 504) && attempt === 0) {
      attempt++;
      await sleep(2500);
      continue;
    }

    const json = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
      generated_image?: { image?: { b64_json?: string } };
      error?: { code?: string; message?: string };
    } | null;
    void track('f13_call', { key, status: res.status, cached: 'none', latency_ms: latencyMs, kind: input.image ? 'reference' : 'text' });

    if (!res.ok) {
      const upstream = json?.error?.code ?? '';
      if (res.status === 422) return { ok: false, key, status: 422, code: 'unsupported_request', message: 'That doesn’t name something drawable.' };
      if (res.status === 401) {
        console.error('[f13] key rejected (401): rotate F13_API_KEY');
        return { ok: false, key, status: 503, code: 'key_invalid', message: 'The drawing key has expired.' };
      }
      if (res.status === 429) return { ok: false, key, status: 429, code: 'rate_limited', message: 'Busy. Try again in a moment.', retryAfter: 2 };
      if (res.status === 400 || res.status === 413) {
        return { ok: false, key, status: 400, code: 'invalid_request', message: json?.error?.message?.slice(0, 200) || `Request refused (${upstream}).` };
      }
      return { ok: false, key, status: 503, code: 'upstream_down', message: 'The drawing service is having a moment.' };
    }

    const svg = json?.choices?.[0]?.message?.content ?? '';
    if (!svg.trimStart().startsWith('<svg') || svg.length > MAX_SVG) {
      return { ok: false, key, status: 502, code: 'bad_output', message: 'The drawing came back unreadable.' };
    }
    const photoB64 = json?.generated_image?.image?.b64_json;
    await cachePut({ key, svg, photoB64, latencyMs, createdAt: new Date().toISOString() });
    return { ok: true, key, svg, photoB64, cached: false, latencyMs };
  }
}
