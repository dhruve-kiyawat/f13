import 'server-only';

/** Small in-memory token bucket per (route, client). Per instance; good enough to stop floods on our routes. */
type Bucket = { tokens: number; updated: number };
const g = globalThis as unknown as { __buckets?: Map<string, Bucket> };
const buckets = (g.__buckets ??= new Map());

export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]!.trim().slice(0, 64);
  return (req.headers.get('x-real-ip') ?? 'local').slice(0, 64);
}

/**
 * @param capacity burst size
 * @param perMinute refill rate
 * @returns null when allowed, or seconds to wait
 */
export function rateLimit(req: Request, route: string, capacity: number, perMinute: number): number | null {
  const key = `${route}:${clientIp(req)}`;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: capacity, updated: now };
  b.tokens = Math.min(capacity, b.tokens + ((now - b.updated) / 60_000) * perMinute);
  b.updated = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return Math.ceil(((1 - b.tokens) / perMinute) * 60);
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now - v.updated > 10 * 60_000) buckets.delete(k);
  }
  return null;
}

export function tooMany(retryAfter: number) {
  return Response.json(
    { error: 'rate_limited', message: 'Slow down a little and try again.' },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } },
  );
}
