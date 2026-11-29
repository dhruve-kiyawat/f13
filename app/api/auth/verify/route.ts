import { z } from 'zod';
import { jsonRoute } from '@/lib/server/route';
import { clearPending, getPending, setHost, setPending } from '@/lib/server/session';
import { cancel, checkCode } from '@/lib/server/vonage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ code: z.string().regex(/^\d{4,10}$/, 'Enter the digits from the message.') }).strict();
const MAX_ATTEMPTS = 5;

/** Step 2 of 2: check the Vonage code. Attempt-limited, expiring, single-use. */
export const POST = jsonRoute({ name: 'auth-verify', schema: Body, maxBytes: 1024, burst: 6, perMinute: 10 }, async ({ code }) => {
  const p = await getPending();
  if (!p) return Response.json({ error: 'expired', message: 'Code expired. Log in again.' }, { status: 410 });
  if (p.attempts >= MAX_ATTEMPTS) {
    await cancel(p.rid);
    await clearPending();
    return Response.json({ error: 'locked', message: 'Too many attempts. Log in again.' }, { status: 429 });
  }
  const r = await checkCode(p.rid, code);
  if (r === 'ok') {
    await clearPending();
    // Teacher login → 4 h host session; own-phone demo verification → 30 min demo session.
    if (p.role === 'demo') await setHost(0.5, 'demo');
    else await setHost(4, 'host');
    return Response.json({ ok: true, role: p.role ?? 'host' });
  }
  if (r === 'expired') {
    await clearPending();
    return Response.json({ error: 'expired', message: 'Code expired. Log in again.' }, { status: 410 });
  }
  if (r === 'error') return Response.json({ error: 'unavailable', message: 'Could not check the code. Try again.' }, { status: 503 });
  const attempts = p.attempts + 1;
  await setPending({ ...p, attempts });
  return Response.json({ error: 'wrong_code', message: 'Wrong code.', attemptsLeft: MAX_ATTEMPTS - attempts }, { status: 400 });
});
