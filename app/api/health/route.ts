import { env, features, f13KeyExpiry } from '@/lib/server/env';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public status: flags and key health only, never values. `?probe=1` checks the F13 key with GET /models. */
export async function GET(req: Request) {
  const wait = rateLimit(req, 'health', 10, 20);
  if (wait) return tooMany(wait);

  let f13: 'ok' | 'invalid' | 'unreachable' | 'unchecked' | 'missing' = env.f13Key ? 'unchecked' : 'missing';
  if (env.f13Key && new URL(req.url).searchParams.get('probe') === '1') {
    try {
      const r = await fetch(`${env.f13Base}/models`, {
        headers: { Authorization: `Bearer ${env.f13Key}` },
        signal: AbortSignal.timeout(10_000),
        cache: 'no-store',
      });
      f13 = r.ok ? 'ok' : r.status === 401 ? 'invalid' : 'unreachable';
    } catch {
      f13 = 'unreachable';
    }
  }
  return Response.json(
    { f13, f13KeyExpiresAt: f13KeyExpiry(), demoMode: env.demoMode, features },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
