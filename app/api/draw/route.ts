import { draw } from '@/lib/server/f13';
import { rateLimit, tooMany } from '@/lib/server/ratelimit';
import { DrawBody, isReadError, parseImageDataUrl, readJson } from '@/lib/server/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const SUGGESTIONS = ['a bicycle', 'an espresso machine', 'a pair of headphones', 'a teapot', 'a backpack'];

export async function POST(req: Request) {
  const wait = rateLimit(req, 'draw', 8, 12);
  if (wait) return tooMany(wait);

  const raw = await readJson(req, 7 * 1024 * 1024);
  if (isReadError(raw)) return Response.json({ error: 'invalid_request', message: raw.__error }, { status: raw.status });

  const parsed = DrawBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
  }
  const body = parsed.data;

  let image: { mime: string; bytes: Buffer } | undefined;
  if (body.image) {
    const img = parseImageDataUrl(body.image);
    if ('error' in img) return Response.json({ error: 'invalid_image', message: img.error }, { status: 400 });
    image = img;
  }

  const result = await draw({ text: body.text, labels: body.labels, language: body.language, photo: body.photo, image, priority: body.priority });
  if (!result.ok) {
    const headers: Record<string, string> = {};
    if (result.retryAfter) headers['Retry-After'] = String(result.retryAfter);
    return Response.json(
      { error: result.code, message: result.message, suggestions: result.code === 'unsupported_request' ? SUGGESTIONS : undefined },
      { status: result.status, headers },
    );
  }
  return Response.json(
    {
      svg: result.svg,
      photo: result.photoB64 ? `data:image/png;base64,${result.photoB64}` : null,
      cached: result.cached,
      latencyMs: result.latencyMs,
      key: result.key,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
