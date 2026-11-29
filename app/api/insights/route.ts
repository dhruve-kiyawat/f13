import { features } from '@/lib/server/env';
import { insights, leaderboard } from '@/lib/server/insights';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';
import { isHost } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Teacher/host insights from ClickHouse. Requires the 2FA host session. */
export async function GET(req: Request) {
  const wait = rateLimit(req, 'insights', 20, 60);
  if (wait) return tooMany(wait);
  if (!(await isHost())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (!features.clickhouse) return Response.json({ enabled: false });
  try {
    const [data, leaders] = await Promise.all([insights(), leaderboard(10)]);
    return Response.json({ enabled: true, ...data, leaders, at: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[insights]', (e as Error).message);
    return Response.json({ enabled: true, error: 'unavailable' }, { status: 503 });
  }
}
