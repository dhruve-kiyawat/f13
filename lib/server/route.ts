import 'server-only';
import type { z } from 'zod';
import { rateLimit, tooMany } from './ratelimit';
import { isReadError, readJson } from './validate';

/**
 * Every JSON API route goes through here: rate limit → size-capped body read → zod validation → handler.
 * Handler errors are logged server-side and returned as a generic message (no stack traces to clients).
 */
export function jsonRoute<S extends z.ZodType>(
  opts: { name: string; schema: S; maxBytes?: number; burst?: number; perMinute?: number },
  handler: (body: z.infer<S>, req: Request) => Promise<Response>,
) {
  return async (req: Request): Promise<Response> => {
    const wait = rateLimit(req, opts.name, opts.burst ?? 20, opts.perMinute ?? 30);
    if (wait) return tooMany(wait);
    const raw = await readJson(req, opts.maxBytes ?? 64 * 1024);
    if (isReadError(raw)) return Response.json({ error: 'invalid_request', message: raw.__error }, { status: raw.status });
    const parsed = opts.schema.safeParse(raw);
    if (!parsed.success) return Response.json({ error: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
    try {
      return await handler(parsed.data, req);
    } catch (e) {
      console.error(`[${opts.name}]`, (e as Error).message);
      return Response.json({ error: 'unavailable', message: 'That didn’t work this time. Try again.' }, { status: 503 });
    }
  };
}
