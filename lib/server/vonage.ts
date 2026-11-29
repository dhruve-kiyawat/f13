import 'server-only';
import { createSign, randomUUID } from 'node:crypto';
import { env } from './env';

/**
 * Vonage Verify v2 (no rented number needed): SMS first, automatic fallback to a voice call.
 * Auth: Basic (API key + secret), or an application JWT (RS256) when an application id + private key are set.
 */
const API = 'https://api.nexmo.com/v2/verify';

function authHeader(): string {
  if (env.vonage.applicationId && env.vonage.privateKey) {
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ application_id: env.vonage.applicationId, iat: now, exp: now + 300, jti: randomUUID() })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(env.vonage.privateKey).toString('base64url');
    return `Bearer ${unsigned}.${sig}`;
  }
  return `Basic ${Buffer.from(`${env.vonage.apiKey}:${env.vonage.apiSecret}`).toString('base64')}`;
}

const to = () => env.testPhone.replace(/[^\d]/g, '');
export const maskedPhone = (phone?: string) => {
  const d = phone ? phone.replace(/[^\d]/g, '') : to();
  return d.length > 4 ? `+${d.slice(0, 2)} ••• ••• ${d.slice(-2)}` : '•••';
};

export type StartResult = { ok: true; requestId: string } | { ok: false; status: number; reason: string };

export async function startVerify(phone?: string): Promise<StartResult> {
  const dest = phone ? phone.replace(/[^\d]/g, '') : to();
  if (!dest) return { ok: false, status: 500, reason: 'no_phone' };
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brand: env.vonage.brand.slice(0, 16),
      code_length: 6,
      channel_timeout: 120,
      workflow: [
        { channel: 'sms', to: dest },
        { channel: 'voice', to: dest },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  const j = (await res.json().catch(() => ({}))) as { request_id?: string; title?: string; detail?: string };
  if (res.status === 202 && j.request_id) return { ok: true, requestId: j.request_id };
  console.error('[vonage] start', res.status, j.title, j.detail);
  return { ok: false, status: res.status, reason: j.title ?? 'error' };
}

export type CheckResult = 'ok' | 'wrong' | 'expired' | 'error';

export async function checkCode(requestId: string, code: string): Promise<CheckResult> {
  const res = await fetch(`${API}/${encodeURIComponent(requestId)}`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (res.status === 200) return 'ok';
  if (res.status === 400) return 'wrong';
  if (res.status === 404 || res.status === 410) return 'expired';
  console.error('[vonage] check', res.status, (await res.text()).slice(0, 200));
  return 'error';
}

/** Skip to the next channel in the workflow (SMS → voice call). */
export async function nextWorkflow(requestId: string): Promise<boolean> {
  const res = await fetch(`${API}/${encodeURIComponent(requestId)}/next_workflow`, {
    method: 'POST',
    headers: { Authorization: authHeader() },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  return res.ok;
}

export async function cancel(requestId: string): Promise<void> {
  await fetch(`${API}/${encodeURIComponent(requestId)}`, { method: 'DELETE', headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(10_000) }).catch(() => {});
}
