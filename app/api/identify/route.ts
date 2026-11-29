import { z } from 'zod';
import { features } from '@/lib/server/env';
import { identify } from '@/lib/server/gemini';
import { jsonRoute } from '@/lib/server/route';
import { parseImageDataUrl } from '@/lib/server/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const Body = z.object({ image: z.string().max(7_100_000) }).strict();

/** Gemini reads the snapped photo while F13 draws it: names the object (with article) and writes the narrator's tease. */
export const POST = jsonRoute({ name: 'identify', schema: Body, maxBytes: 7 * 1024 * 1024, burst: 6, perMinute: 10 }, async ({ image }) => {
  if (!features.gemini) return Response.json({ error: 'disabled' }, { status: 503 });
  const img = parseImageDataUrl(image);
  if ('error' in img) return Response.json({ error: 'invalid_image', message: img.error }, { status: 400 });
  return Response.json(await identify(img));
});
