import { z } from 'zod';
import { features } from '@/lib/server/env';
import { vocab, type Vocab } from '@/lib/server/gemini';
import { jsonRoute } from '@/lib/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Body = z.object({ object: z.string().trim().min(1).max(120), labels: z.array(z.string().trim().min(1).max(80)).min(1).max(40) }).strict();

/** Labels → articles, glosses, translations, narrator intro (Gemini). Degrades to bare labels without Gemini. */
export const POST = jsonRoute({ name: 'vocab', schema: Body, burst: 10, perMinute: 15 }, async ({ object, labels }) => {
  if (!features.gemini) return Response.json(fallback(object, labels));
  try {
    const v = await vocab(object, labels);
    // Keep exactly one item per label, in order, even if the model merged or skipped some.
    const byLabel = new Map(v.items.map((i) => [i.label.trim().toLowerCase(), i]));
    v.items = labels.map((l, idx) => byLabel.get(l.toLowerCase()) ?? v.items[idx] ?? fallback(object, [l]).items[0]!);
    return Response.json(v);
  } catch (e) {
    console.warn('[vocab] fallback', (e as Error).message);
    return Response.json(fallback(object, labels));
  }
});

function fallback(object: string, labels: string[]): Vocab {
  return {
    object: { display: object, article: '', noun: object, en: object },
    intro: `Schauen wir uns das genau an!`,
    items: labels.map((l) => ({ label: l, display: l, article: '', noun: l, en: '', tr: {} })),
  };
}
