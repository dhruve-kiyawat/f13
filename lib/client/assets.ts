/**
 * Allow-list for static asset fetches whose path comes from data (round manifests, narration files).
 * Only same-origin files under /rounds or /lab with a known extension can ever be requested.
 */
const ASSET_RE = /^\/(rounds|lab)\/[a-z0-9-]+(\.vocab|\.narration)?\.(svg|json|png|wav)$/;

export function assetUrl(path: string): string {
  if (!ASSET_RE.test(path)) throw new Error('Blocked asset path');
  return path;
}

/** Our own JSON API routes only (same origin). Anything else is refused before a request is made. */
const API_PATHS = new Set([
  '/api/draw', '/api/identify', '/api/vocab', '/api/judge', '/api/tts', '/api/shape', '/api/facts', '/api/event',
  '/api/auth/login', '/api/auth/verify', '/api/auth/resend', '/api/auth/logout', '/api/auth/demo', '/api/auth/phone',
]);
export type ApiPath = '/api/draw' | '/api/identify' | '/api/vocab' | '/api/judge' | '/api/tts' | '/api/shape' | '/api/facts' | '/api/event' | '/api/auth/login' | '/api/auth/verify' | '/api/auth/resend' | '/api/auth/logout' | '/api/auth/demo' | '/api/auth/phone';

export function postApi(path: ApiPath, body: unknown): Promise<Response> {
  if (!API_PATHS.has(path)) return Promise.reject(new Error('Blocked API path'));
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
}

export const fetchAsset =(path: string) => fetch(assetUrl(path), { credentials: 'same-origin' });
