import { z } from 'zod';
import { features } from '@/lib/server/env';
import { jsonRoute } from '@/lib/server/route';
import { passwordOk, setPending, setHost } from '@/lib/server/session';
import { maskedPhone, startVerify } from '@/lib/server/vonage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ password: z.string().min(1).max(200) }).strict();
const CODE_TTL_MS = 5 * 60_000;

/** Step 1 of 2: password. On success, Vonage Verify v2 sends a code (SMS, then voice). Generic errors only. */
export const POST = jsonRoute({ name: 'auth-login', schema: Body, maxBytes: 2048, burst: 5, perMinute: 5 }, async ({ password }) => {
  // Uniform delay so timing doesn't reveal anything about the password check.
  await new Promise((r) => setTimeout(r, 250 + Math.random() * 150));
  if (!passwordOk(password)) return Response.json({ error: 'invalid_credentials', message: 'That didn’t work.' }, { status: 401 });

  if (!features.vonage) {
    // 2FA not configured: fail closed in production, allow single-factor only in local dev.
    if (process.env.NODE_ENV === 'production') return Response.json({ error: 'twofa_unavailable', message: 'Two-factor login is not configured.' }, { status: 503 });
    await setHost(1);
    return Response.json({ ok: true, step: 'done', note: 'dev: 2FA disabled' });
  }
  const r = await startVerify();
  if (!r.ok) {
    const msg = r.status === 429 ? 'Too many codes requested. Wait a minute.' : 'Could not send a code right now.';
    return Response.json({ error: 'send_failed', message: msg }, { status: r.status === 429 ? 429 : 503 });
  }
  await setPending({ rid: r.requestId, exp: Date.now() + CODE_TTL_MS, attempts: 0, resendAt: Date.now() + 30_000, channel: 'sms', role: 'host' });
  return Response.json({ ok: true, step: 'code', to: maskedPhone(), expiresInSec: CODE_TTL_MS / 1000, resendInSec: 30 });
});
