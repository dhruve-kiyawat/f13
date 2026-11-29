import { features } from '@/lib/server/env';
import { leaderboard } from '@/lib/server/insights';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public leaderboard (self-chosen nicknames + scores only). */
export async function GET(req: Request) {
  const wait = rateLimit(req, 'leaderboard', 20, 60);
  if (wait) return tooMany(wait);
  if (!features.clickhouse) return Response.json({ enabled: false, rows: [] });
  try {
    return Response.json({ enabled: true, rows: await leaderboard(10) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[leaderboard]', (e as Error).message);
    return Response.json({ enabled: true, rows: [], error: 'unavailable' });
  }
}
