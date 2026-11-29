import { z } from 'zod';
import { track, type EventName } from '@/lib/server/analytics';
import { jsonRoute } from '@/lib/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Scalar = z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]);
const Body = z
  .object({
    name: z.enum(['round_start', 'round_end', 'answer_tap', 'help_language']),
    props: z.record(z.string().max(40), Scalar).refine((o) => Object.keys(o).length <= 20, 'Too many fields'),
  })
  .strict();

/** Client gameplay events (allow-listed names, scalar props only) → analytics sink (ClickHouse). */
export const POST = jsonRoute({ name: 'event', schema: Body, maxBytes: 8 * 1024, burst: 60, perMinute: 120 }, async ({ name, props }) => {
  await track(name as EventName, props);
  return new Response(null, { status: 204 });
});
