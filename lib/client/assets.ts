/**
 * Allow-list for static asset fetches whose path comes from data (round manifests, narration files).
 * Only same-origin files under /rounds or /lab with a known extension can ever be requested.
 */
const ASSET_RE = /^\/(rounds|lab)\/[a-z0-9-]+(\.vocab|\.narration)?\.(svg|json|png|wav)$/;

export function assetUrl(path: string): string {
  if (!ASSET_RE.test(path)) throw new Error('Blocked asset path');
  return path;
}

export const fetchAsset = (path: string) => fetch(assetUrl(path), { credentials: 'same-origin' });
