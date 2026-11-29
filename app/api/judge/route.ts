import { z } from 'zod';
import { features } from '@/lib/server/env';
import { judge } from '@/lib/server/gemini';
import { jsonRoute } from '@/lib/server/route';
import { track } from '@/lib/server/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    heard: z.string().trim().min(1).max(300),
    target: z.object({ label: z.string().max(80), display: z.string().max(120) }),
    candidates: z.array(z.object({ label: z.string().max(80), display: z.string().max(120) })).max(40),
    round: z.string().max(64).optional(),
    player: z.string().max(40).optional(),
  })
  .strict();

const ARTICLES = ['der', 'die', 'das', 'den', 'dem', 'des'];
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length]![b.length]!;
}

/**
 * Fast local check first (exact/near-exact noun + article), Gemini only for the hard, lenient cases
 * (accents, synonyms, other languages). Keeps the happy path instant on stage.
 */
export const POST = jsonRoute({ name: 'judge', schema: Body, burst: 30, perMinute: 60 }, async ({ heard, target, candidates, round, player }) => {
  const h = norm(heard);
  const words = h.split(' ');
  const heardArticle = words.find((w) => ARTICLES.includes(w)) ?? '';
  const t = norm(target.display);
  const tArticle = t.split(' ')[0] ?? '';
  const tNoun = t.split(' ').filter((w) => !ARTICLES.includes(w)).join(' ');
  const hNoun = words.filter((w) => !ARTICLES.includes(w)).join(' ');
  const close = tNoun.length > 0 && (hNoun.includes(tNoun) || lev(hNoun, tNoun) <= Math.max(1, Math.floor(tNoun.length / 6)));

  let result: { matchLabel: string | null; nounCorrect: boolean; articleCorrect: boolean; heardArticle: string; feedback: string; via: string };
  if (close && heardArticle) {
    const ok = heardArticle === tArticle;
    result = { matchLabel: target.label, nounCorrect: true, articleCorrect: ok, heardArticle, feedback: ok ? 'Perfekt!' : `Almost: it’s “${target.display}”.`, via: 'local' };
  } else if (features.gemini) {
    const j = await judge(heard, candidates, target.display);
    result = { ...j, via: 'gemini' };
  } else {
    result = { matchLabel: close ? target.label : null, nounCorrect: close, articleCorrect: false, heardArticle, feedback: close ? `Say it with the article: “${target.display}”.` : `It’s “${target.display}”.`, via: 'local' };
  }
  void track('answer', {
    round: round ?? '',
    player: player ?? '',
    target: target.label,
    expected: target.display,
    heard: heard.slice(0, 120),
    noun_ok: result.nounCorrect,
    article_ok: result.articleCorrect,
    heard_article: result.heardArticle,
    via: result.via,
  });
  return Response.json(result);
});
