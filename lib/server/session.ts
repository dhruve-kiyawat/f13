import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from './env';

/**
 * Stateless signed cookies (HMAC-SHA256 with SESSION_SECRET). httpOnly, Secure in prod, SameSite=Strict.
 * - sw_pending: password OK, waiting for the Vonage code (request id, attempts, resend cooldown, expiry)
 * - sw_host:    fully authenticated host/teacher session
 */
export type Pending = { rid: string; exp: number; attempts: number; resendAt: number; channel: 'sms' | 'voice' };
export type HostSession = { sub: 'host'; exp: number };

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url').toString('utf8');

function sign(payload: object): string {
  const body = b64(JSON.stringify(payload));
  const mac = createHmac('sha256', env.sessionSecret).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verify<T extends { exp: number }>(token: string | undefined): T | null {
  if (!token || !env.sessionSecret) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expect = createHmac('sha256', env.sessionSecret).update(body).digest();
  const got = Buffer.from(mac, 'base64url');
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  try {
    const p = JSON.parse(unb64(body)) as T;
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

const base = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/' };

export async function setPending(p: Pending) {
  (await cookies()).set('sw_pending', sign(p), { ...base, maxAge: Math.ceil((p.exp - Date.now()) / 1000) });
}
export async function getPending(): Promise<Pending | null> {
  return verify<Pending>((await cookies()).get('sw_pending')?.value);
}
export async function clearPending() {
  (await cookies()).delete('sw_pending');
}
export async function setHost(hours = 4) {
  const exp = Date.now() + hours * 3600_000;
  (await cookies()).set('sw_host', sign({ sub: 'host', exp } satisfies HostSession), { ...base, maxAge: hours * 3600 });
}
export async function isHost(): Promise<boolean> {
  return !!verify<HostSession>((await cookies()).get('sw_host')?.value);
}
export async function clearHost() {
  (await cookies()).delete('sw_host');
}

/** Constant-time password check (length leak avoided by hashing both sides first). */
export function passwordOk(input: string): boolean {
  if (!env.hostPassword) return false;
  const a = createHmac('sha256', 'pw').update(input).digest();
  const b = createHmac('sha256', 'pw').update(env.hostPassword).digest();
  return timingSafeEqual(a, b);
}
