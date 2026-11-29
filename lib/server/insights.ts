import 'server-only';
import { query, TABLE } from './clickhouse';

export type Leader = { player: string; best: number; words: number; rounds: number };
export type Missed = { expected: string; tries: number; misses: number; article_misses: number };
export type Confusion = { truth: string; said: string; n: number };
export type Latency = { api: string; calls: number; p50: number; p95: number; error_rate: number };
export type LangUse = { lang: string; n: number };
export type Totals = { rounds: number; answers: number; words_won: number; players: number };

export async function leaderboard(limit = 10): Promise<Leader[]> {
  return query<Leader>(
    `SELECT player, max(score) AS best, sum(n_right) AS words, count() AS rounds
     FROM ${TABLE} WHERE name = 'round_end' AND player != ''
     GROUP BY player ORDER BY best DESC, words DESC LIMIT {limit:UInt8}`,
    { limit },
  );
}

export async function insights() {
  const [missed, confusion, latency, langs, totals] = await Promise.all([
    query<Missed>(
      `SELECT expected, count() AS tries, countIf(noun_ok = 0 OR article_ok = 0) AS misses, countIf(noun_ok = 1 AND article_ok = 0) AS article_misses
       FROM ${TABLE} WHERE name IN ('answer', 'answer_tap') AND expected != ''
       GROUP BY expected HAVING misses > 0 ORDER BY misses DESC, tries DESC LIMIT 10`,
    ),
    query<Confusion>(
      `SELECT splitByChar(' ', expected)[1] AS truth, heard_article AS said, count() AS n
       FROM ${TABLE} WHERE name IN ('answer', 'answer_tap') AND noun_ok = 1 AND heard_article IN ('der', 'die', 'das')
         AND splitByChar(' ', expected)[1] IN ('der', 'die', 'das')
       GROUP BY truth, said ORDER BY truth, said`,
    ),
    query<Latency>(
      `SELECT multiIf(name = 'f13_call', 'F13 Espresso', name = 'gemini_call', concat('Gemini · ', job), 'Gradium TTS') AS api,
              count() AS calls,
              round(quantile(0.5)(latency_ms)) AS p50,
              round(quantile(0.95)(latency_ms)) AS p95,
              round(countIf(status = 0 OR status >= 400) / count(), 3) AS error_rate
       FROM ${TABLE}
       WHERE name IN ('f13_call', 'gemini_call', 'tts_call') AND (name != 'f13_call' OR cached IN ('none', ''))
       GROUP BY api ORDER BY calls DESC`,
    ),
    query<LangUse>(`SELECT lang, count() AS n FROM ${TABLE} WHERE name = 'help_language' AND lang != '' GROUP BY lang ORDER BY n DESC`),
    query<Totals>(
      `SELECT countIf(name = 'round_end') AS rounds,
              countIf(name IN ('answer', 'answer_tap')) AS answers,
              countIf(name IN ('answer', 'answer_tap') AND noun_ok = 1 AND article_ok = 1) AS words_won,
              uniqExactIf(player, player != '') AS players
       FROM ${TABLE}`,
    ),
  ]);
  return { missed, confusion, latency, langs, totals: totals[0] ?? { rounds: 0, answers: 0, words_won: 0, players: 0 } };
}
