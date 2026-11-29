import { z } from 'zod';
import { features } from '@/lib/server/env';
import { shapeRequest } from '@/lib/server/gemini';
import { jsonRoute } from '@/lib/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ speech: z.string().trim().min(1).max(500) }).strict();

/** "Zeichne mir ein Fahrrad" → a precise F13 request (Gemini). Without Gemini, pass the words through. */
export const POST = jsonRoute({ name: 'shape', schema: Body, burst: 10, perMinute: 20 }, async ({ speech }) => {
  if (!features.gemini) return Response.json({ request: speech, labels: true, language: 'de', kind: 'drawing', ok: true, say: 'Okay!', display: speech, article: '', noun: speech });
  return Response.json(await shapeRequest(speech));
});
