import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from './env';

/**
 * Stateless signed cookies (HMAC-SHA256 with SESSION_SECRET). httpOnly, Secure in prod, SameSite=Strict.
 * - sw_pending: password OK, waiting for the Vonage code (request id, attempts, resend cooldown, expiry)
 * - sw_host:    fully authenticated host/teacher session
 */
export type Role = 'host' | 'demo';
export type Pending = { rid: string; exp: number; attempts: number; resendAt: number; channel: 'sms' | 'voice'; role: Role; to?: string };
export type HostSession = { sub: 'host'; exp: number; role?: Role };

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

/** Step 1 passed (access code / password): allows step 2 (phone + SMS) for 10 minutes. Never grants access by itself. */
export type Step1 = { role: Role; exp: number };
export async function setStep1(role: Role) {
  (await cookies()).set('sw_step1', sign({ role, exp: Date.now() + 10 * 60_000 } satisfies Step1), { ...base, maxAge: 600 });
}
export async function getStep1(): Promise<Step1 | null> {
  return verify<Step1>((await cookies()).get('sw_step1')?.value);
}
export async function clearStep1() {
  (await cookies()).delete('sw_step1');
}

export async function setPending(p: Pending) {
  (await cookies()).set('sw_pending', sign(p), { ...base, maxAge: Math.ceil((p.exp - Date.now()) / 1000) });
}
export async function getPending(): Promise<Pending | null> {
  return verify<Pending>((await cookies()).get('sw_pending')?.value);
}
export async function clearPending() {
  (await cookies()).delete('sw_pending');
}
/** host = teacher (password + SMS to the registered phone); demo = judges/visitors (demo code or own-phone SMS). */
export async function setHost(hours = 4, role: Role = 'host') {
  const exp = Date.now() + hours * 3600_000;
  (await cookies()).set('sw_host', sign({ sub: 'host', exp, role } satisfies HostSession), { ...base, maxAge: Math.round(hours * 3600) });
}
export async function isHost(): Promise<boolean> {
  return !!verify<HostSession>((await cookies()).get('sw_host')?.value);
}
export async function hostRole(): Promise<Role | null> {
  const s = verify<HostSession>((await cookies()).get('sw_host')?.value);
  return s ? (s.role ?? 'host') : null;
}
export async function clearHost() {
  (await cookies()).delete('sw_host');
}

/** Demo access code (HOST_DEMO_CODE, e.g. 1234). Empty = demo code disabled. Constant-time compare. */
export function demoCodeOk(input: string): boolean {
  const code = (process.env.HOST_DEMO_CODE ?? '').trim();
  if (!code) return false;
  const a = createHmac('sha256', 'demo').update(input).digest();
  const b = createHmac('sha256', 'demo').update(code).digest();
  return timingSafeEqual(a, b);
}

/** Constant-time password check (length leak avoided by hashing both sides first). */
export function passwordOk(input: string): boolean {
  if (!env.hostPassword) return false;
  const a = createHmac('sha256', 'pw').update(input).digest();
  const b = createHmac('sha256', 'pw').update(env.hostPassword).digest();
  return timingSafeEqual(a, b);
}
