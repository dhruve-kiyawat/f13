import { z } from 'zod';
import { jsonRoute } from '@/lib/server/route';
import { demoCodeOk, setHost } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ code: z.string().trim().min(1).max(20) }).strict();

/**
 * Demo access for judges/visitors: the published demo code (HOST_DEMO_CODE) opens a 30-minute *demo* session of the
 * teacher view. Deliberate and documented; disabled when HOST_DEMO_CODE is empty. The real teacher login stays
 * password + Vonage SMS to the registered phone.
 */
export const POST = jsonRoute({ name: 'auth-demo', schema: Body, maxBytes: 512, burst: 5, perMinute: 5 }, async ({ code }) => {
  await new Promise((r) => setTimeout(r, 200 + Math.random() * 150));
  if (!demoCodeOk(code)) return Response.json({ error: 'invalid_code', message: 'That demo code didn’t work.' }, { status: 401 });
  await setHost(0.5, 'demo');
  return Response.json({ ok: true, role: 'demo' });
});
