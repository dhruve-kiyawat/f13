import { features } from '@/lib/server/env';
import { mintToken } from '@/lib/server/gradium';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Single-use Gradium token so the browser can stream mic audio to STT without ever seeing our API key. */
export async function POST(req: Request) {
  const wait = rateLimit(req, 'voice-token', 10, 20);
  if (wait) return tooMany(wait);
  // Same-origin only: the token is useless to other sites, but don't hand them out cross-site either.
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(req.url).host) return Response.json({ error: 'forbidden' }, { status: 403 });
  if (!features.gradium) return Response.json({ error: 'disabled' }, { status: 503 });
  try {
    return Response.json(await mintToken(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[voice-token]', (e as Error).message);
    return Response.json({ error: 'unavailable' }, { status: 503 });
  }
}
