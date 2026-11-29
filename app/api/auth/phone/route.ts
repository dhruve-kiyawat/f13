import { z } from 'zod';
import { features } from '@/lib/server/env';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';
import { jsonRoute } from '@/lib/server/route';
import { clearStep1, getStep1, setPending } from '@/lib/server/session';
import { maskedPhone, startVerify } from '@/lib/server/vonage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// E.164 only; then a country allow-list so this can't be used for SMS-pumping to premium ranges.
const Body = z.object({ phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Use international format, e.g. +49 151 2345678.') }).strict();
const ALLOWED = (process.env.VERIFY_COUNTRIES || '49,43,41,31,32,33,34,39,44,45,46,47,48,353,351,420,1,91')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const CODE_TTL_MS = 5 * 60_000;
const lastSent = new Map<string, number>(); // per-number cooldown (per instance)

/** Step 2 of 2: your phone. Only after step 1 (access code) passed; sends a real Vonage SMS (→ voice). */
export const POST = jsonRoute({ name: 'auth-phone', schema: Body, maxBytes: 512, burst: 3, perMinute: 0.3 }, async ({ phone }, req) => {
  if (!features.vonage) return Response.json({ error: 'twofa_unavailable', message: 'SMS login is not configured.' }, { status: 503 });
  const step1 = await getStep1();
  if (!step1) return Response.json({ error: 'step1_required', message: 'Enter the access code first.' }, { status: 401 });
  const digits = phone.slice(1);
  if (!ALLOWED.some((cc) => digits.startsWith(cc))) return Response.json({ error: 'country', message: 'SMS isn’t enabled for that country in this demo.' }, { status: 400 });
  const wait = rateLimit(req, 'auth-phone-daily', 10, 10 / (24 * 60)); // ≤10 codes per IP per day
  if (wait) return tooMany(wait);
  const prev = lastSent.get(digits) ?? 0;
  if (Date.now() - prev < 60_000) return Response.json({ error: 'cooldown', message: 'A code was just sent to that number. Wait a minute.' }, { status: 429 });
  lastSent.set(digits, Date.now());
  const r = await startVerify(phone);
  if (!r.ok) {
    const msg = r.status === 429 ? 'Too many codes requested. Wait a minute.' : 'Could not send a code to that number.';
    return Response.json({ error: 'send_failed', message: msg }, { status: r.status === 429 ? 429 : 503 });
  }
  await setPending({ rid: r.requestId, exp: Date.now() + CODE_TTL_MS, attempts: 0, resendAt: Date.now() + 30_000, channel: 'sms', role: step1.role, to: maskedPhone(phone) });
  await clearStep1();
  return Response.json({ ok: true, step: 'code', to: maskedPhone(phone), expiresInSec: CODE_TTL_MS / 1000, resendInSec: 30 });
});
