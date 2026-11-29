import { z } from 'zod';
import { jsonRoute } from '@/lib/server/route';
import { getPending, setPending } from '@/lib/server/session';
import { nextWorkflow } from '@/lib/server/vonage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Call me instead": advances the Verify workflow from SMS to a voice call, with a 30 s cooldown. */
export const POST = jsonRoute({ name: 'auth-resend', schema: z.object({}).strict(), maxBytes: 256, burst: 3, perMinute: 3 }, async () => {
  const p = await getPending();
  if (!p) return Response.json({ error: 'expired', message: 'Code expired. Log in again.' }, { status: 410 });
  const wait = Math.ceil((p.resendAt - Date.now()) / 1000);
  if (wait > 0) return Response.json({ error: 'cooldown', message: `Wait ${wait}s.`, resendInSec: wait }, { status: 429 });
  if (p.channel === 'voice') return Response.json({ error: 'exhausted', message: 'Already calling you. Log in again for a new code.' }, { status: 409 });
  const ok = await nextWorkflow(p.rid);
  if (!ok) return Response.json({ error: 'unavailable', message: 'Could not switch to a call.' }, { status: 503 });
  await setPending({ ...p, channel: 'voice', resendAt: Date.now() + 30_000 });
  return Response.json({ ok: true, channel: 'voice', resendInSec: 30 });
});
