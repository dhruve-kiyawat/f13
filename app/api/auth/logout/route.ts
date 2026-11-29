import { clearHost, clearPending } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  await clearHost();
  await clearPending();
  return Response.json({ ok: true });
}
