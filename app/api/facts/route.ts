import { z } from 'zod';
import { features } from '@/lib/server/env';
import { jsonRoute } from '@/lib/server/route';
import { didYouKnow } from '@/lib/server/tavily';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const Body = z.object({ object: z.string().trim().min(2).max(80) }).strict();

/** Cited "Wusstest du?" fact for the object being learned (Tavily search → Gemini summary, grounded only in results). */
export const POST = jsonRoute({ name: 'facts', schema: Body, burst: 10, perMinute: 20 }, async ({ object }) => {
  if (!features.tavily) return Response.json({ enabled: false });
  return Response.json({ enabled: true, ...(await didYouKnow(object)) });
});
