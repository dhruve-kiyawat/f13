import 'server-only';
import { z } from 'zod';

export const LANGUAGES = [
  'en', 'fr', 'de', 'es', 'it', 'pt-PT', 'pt-BR', 'nl', 'ca', 'eu', 'gl', 'cy', 'ga', 'mt', 'sv', 'da', 'nb', 'fi', 'is',
  'pl', 'cs', 'sk', 'hu', 'sl', 'hr', 'ro', 'et', 'lv', 'lt', 'bg', 'sr', 'sr-Latn', 'bs', 'mk', 'sq', 'el', 'tr', 'uk',
  'ru', 'be', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'id', 'ms', 'fil', 'vi', 'th', 'hi', 'bn', 'ar', 'fa', 'ur', 'he',
] as const;
export type Language = (typeof LANGUAGES)[number];

export const MAX_TEXT = 8000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Base64 of 5 MB plus the data-URL prefix. Vercel caps bodies at 4.5 MB anyway; the client downsizes first. */
const MAX_DATA_URL = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64;

export const DrawBody = z
  .object({
    text: z.string().trim().max(MAX_TEXT).optional(),
    labels: z.boolean().optional(),
    language: z.enum(LANGUAGES).optional(),
    photo: z.boolean().optional(),
    image: z.string().max(MAX_DATA_URL).optional(),
    priority: z.boolean().optional(),
  })
  .strict()
  .refine((b) => (b.text && b.text.length > 0) || b.image, { message: 'Send words or a picture.' });
export type DrawBody = z.infer<typeof DrawBody>;

export type SniffedImage = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; bytes: Buffer };

/** Decode a data URL and trust only the magic bytes, never the declared type. */
export function parseImageDataUrl(dataUrl: string): SniffedImage | { error: string } {
  const m = /^data:image\/[a-z+.-]{1,20};base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!m) return { error: 'The picture must be a base64 data URL.' };
  const bytes = Buffer.from(m[1]!, 'base64');
  if (bytes.length === 0) return { error: 'The picture is empty.' };
  if (bytes.length > MAX_IMAGE_BYTES) return { error: 'The picture is over 5 MB.' };
  const mime = sniff(bytes);
  if (!mime) return { error: 'Only PNG, JPEG or WebP pictures work.' };
  return { mime, bytes };
}

function sniff(b: Buffer): SniffedImage['mime'] | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Read a JSON body with a hard size cap (Content-Length is advisory, so we also cap the read). */
export async function readJson(req: Request, maxBytes: number): Promise<unknown | { __error: string; status: number }> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) return { __error: 'Request too large.', status: 413 };
  if (!(req.headers.get('content-type') || '').includes('application/json')) {
    return { __error: 'Send JSON.', status: 415 };
  }
  const reader = req.body?.getReader();
  if (!reader) return { __error: 'Empty body.', status: 400 };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { __error: 'Request too large.', status: 413 };
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return { __error: 'Body is not valid JSON.', status: 400 };
  }
}

export function isReadError(v: unknown): v is { __error: string; status: number } {
  return typeof v === 'object' && v !== null && '__error' in v;
}
