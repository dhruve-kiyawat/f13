import { z } from 'zod';
import { features } from '@/lib/server/env';
import { narrate } from '@/lib/server/gradium';
import { jsonRoute } from '@/lib/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Body = z.object({ segments: z.array(z.string().trim().min(1).max(160)).min(1).max(40) }).strict();

/** Narration with per-segment timings (Gradium word timestamps) so the client can sync SVG highlights to speech. */
export const POST = jsonRoute({ name: 'tts', schema: Body, burst: 10, perMinute: 20 }, async ({ segments }) => {
  if (!features.gradium) return Response.json({ error: 'disabled' }, { status: 503 });
  return Response.json(await narrate(segments));
});
