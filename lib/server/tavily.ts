import 'server-only';
import { env, features } from './env';
import { generateJson } from './gemini';

/** Tavily grounds anything factual: a cited "Wusstest du?" per object, and real figures for F13 charts. */
type TavilyResult = { title: string; url: string; content: string };
type TavilyResponse = { answer?: string; results?: TavilyResult[] };

const cache = new Map<string, unknown>();

export async function search(q: string, opts: { answer?: boolean; max?: number } = {}): Promise<TavilyResponse> {
  if (!features.tavily) throw new Error('Tavily disabled');
  const key = `s|${q}|${opts.answer}|${opts.max}`;
  if (cache.has(key)) return cache.get(key) as TavilyResponse;
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.tavilyKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q.slice(0, 380), search_depth: 'basic', include_answer: opts.answer ? 'basic' : false, max_results: opts.max ?? 4 }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Tavily ${res.status}`);
  const j = (await res.json()) as TavilyResponse;
  cache.set(key, j);
  return j;
}

export type Fact = { de: string; en: string; source: { title: string; url: string } | null };

export async function didYouKnow(objectEn: string): Promise<Fact> {
  const key = `f|${objectEn.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key) as Fact;
  const r = await search(`surprising fact about the history or invention of the ${objectEn}`, { answer: true, max: 4 });
  const src = (r.results ?? []).find((x) => /^https:\/\//.test(x.url)) ?? null;
  let fact: Fact = { de: '', en: r.answer ?? src?.content.slice(0, 200) ?? '', source: src ? { title: src.title.slice(0, 120), url: src.url } : null };
  if (features.gemini && (r.answer || src)) {
    const out = await generateJson<{ de: string; en: string }>(
      'fact',
      [
        {
          text: `From these search results only, write ONE surprising, true fact about the ${objectEn} for a German learner (A2).
de: simple German, max 18 words, start with "Wusstest du, dass". en: the same in English.
Do not invent anything that is not in the results.
Answer: ${JSON.stringify(r.answer ?? '')}
Results: ${JSON.stringify((r.results ?? []).slice(0, 3).map((x) => ({ title: x.title, content: x.content.slice(0, 500) })))}`,
        },
      ],
      { type: 'OBJECT', properties: { de: { type: 'STRING' }, en: { type: 'STRING' } }, required: ['de', 'en'] },
      { timeoutMs: 15_000 },
    );
    fact = { ...fact, de: out.de, en: out.en };
  }
  cache.set(key, fact);
  return fact;
}
