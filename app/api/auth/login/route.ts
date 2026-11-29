import { z } from 'zod';
import { features } from '@/lib/server/env';
import { jsonRoute } from '@/lib/server/route';
import { demoCodeOk, passwordOk, setHost, setStep1 } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ password: z.string().min(1).max(200) }).strict();

/**
 * Step 1 of 2: something you know. The teacher password, or the published demo code for judges.
 * Passing it only unlocks step 2 (your phone + Vonage SMS code); it never grants access on its own.
 */
export const POST = jsonRoute({ name: 'auth-login', schema: Body, maxBytes: 2048, burst: 5, perMinute: 5 }, async ({ password }) => {
  await new Promise((r) => setTimeout(r, 250 + Math.random() * 150));
  const role = passwordOk(password) ? 'host' : demoCodeOk(password) ? 'demo' : null;
  if (!role) return Response.json({ error: 'invalid_credentials', message: 'That code didn’t work.' }, { status: 401 });

  if (!features.vonage) {
    // 2FA not configured: fail closed in production, single-factor only in local dev.
    if (process.env.NODE_ENV === 'production') return Response.json({ error: 'twofa_unavailable', message: 'Two-factor login is not configured.' }, { status: 503 });
    await setHost(1, role);
    return Response.json({ ok: true, step: 'done', note: 'dev: 2FA disabled' });
  }
  await setStep1(role);
  return Response.json({ ok: true, step: 'phone' });
});
