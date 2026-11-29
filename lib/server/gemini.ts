import 'server-only';
import { createHash } from 'node:crypto';
import { env, features } from './env';
import { track } from './analytics';

/**
 * Gemini 4 (challenge model) with structured JSON output.
 * Model: gemini-4-hydrogen + thinkingLevel "low" = fastest in our benchmark (see DECISIONS.md).
 */
type Schema = Record<string, unknown>;
type Part = { text?: string; inlineData?: { mimeType: string; data: string } };

const memo = new Map<string, unknown>();

export class GeminiUnavailable extends Error {}

export async function generateJson<T>(job: string, parts: Part[], schema: Schema, opts: { timeoutMs?: number; cache?: boolean } = {}): Promise<T> {
  if (!features.gemini) throw new GeminiUnavailable('Gemini disabled');
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'low' }, temperature: 0.4 },
  };
  const key = opts.cache ? createHash('sha256').update(job + JSON.stringify(body)).digest('hex') : '';
  if (key && memo.has(key)) return memo.get(key) as T;

  const t0 = Date.now();
  let status = 0;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.geminiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
      cache: 'no-store',
    });
    status = res.status;
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } };
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${json.error?.message?.slice(0, 160)}`);
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const out = JSON.parse(text) as T;
    if (key) {
      memo.set(key, out);
      if (memo.size > 300) memo.delete(memo.keys().next().value!);
    }
    return out;
  } finally {
    void track('gemini_call', { job, model: env.geminiModel, status, latency_ms: Date.now() - t0 });
  }
}

/* ---------------------------------------------------------------- vocab: articles, glosses, translations */

const art = (a: string): 'der' | 'die' | 'das' | '' => (a === 'der' || a === 'die' || a === 'das' ? a : '');

export const HELP_LANGS =['en', 'ar', 'uk', 'tr', 'fa', 'ru', 'es', 'hi'] as const;

export type VocabItem = { label: string; display: string; article: 'der' | 'die' | 'das' | ''; noun: string; en: string; tr: Record<string, string> };
export type Vocab = { object: { display: string; article: 'der' | 'die' | 'das' | ''; noun: string; en: string }; intro: string; items: VocabItem[] };

const trSchema = { type: 'OBJECT', properties: Object.fromEntries(HELP_LANGS.map((l) => [l, { type: 'STRING' }])), required: [...HELP_LANGS] };

export async function vocab(objectHint: string, labels: string[]): Promise<Vocab> {
  const schema = {
    type: 'OBJECT',
    properties: {
      object: {
        type: 'OBJECT',
        properties: { display: { type: 'STRING' }, article: { type: 'STRING', enum: ['der', 'die', 'das', 'none'] }, noun: { type: 'STRING' }, en: { type: 'STRING' } },
        required: ['display', 'article', 'noun', 'en'],
      },
      intro: { type: 'STRING' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            label: { type: 'STRING' },
            display: { type: 'STRING' },
            article: { type: 'STRING', enum: ['der', 'die', 'das', 'none'] },
            noun: { type: 'STRING' },
            en: { type: 'STRING' },
            tr: trSchema,
          },
          required: ['label', 'display', 'article', 'noun', 'en', 'tr'],
        },
      },
    },
    required: ['object', 'intro', 'items'],
  };
  const prompt = `You are a warm German teacher for adult newcomers (A1–A2).
A line drawing shows: "${objectHint}". Its parts are labelled in German exactly as follows (keep order, one item per label, copy "label" verbatim):
${JSON.stringify(labels)}

For each label:
- display: the label as a learner should say it, nominative singular WITH its definite article, adjectives declined (e.g. "das äußere Ohrmuschelscharnier", "der Siebträger"). If the label is plural-only or a mass noun, still give the natural article form.
- article: the article of display (der/die/das), '' only if impossible.
- noun: display without the article.
- en: short English gloss.
- tr: short translations into ${HELP_LANGS.join(', ')} (native script).
object: the whole object in German with article (e.g. "die Espressomaschine"), plus English.
intro: ONE short, friendly German sentence (max 12 words) the narrator says first, using the object with its article, e.g. "Das ist eine Espressomaschine. Schauen wir genau hin!"`;
  const v = await generateJson<Vocab>('vocab', [{ text: prompt }], schema, { cache: true, timeoutMs: 40_000 });
  v.object.article = art(v.object.article);
  v.items.forEach((i) => (i.article = art(i.article)));
  return v;
}

/* ---------------------------------------------------------------- identify a photo */

export type Identified = { display: string; article: 'der' | 'die' | 'das' | ''; noun: string; en: string; request: string; drawable: boolean; tease: string; distractors: string[] };

export async function identify(image: { mime: string; bytes: Buffer }): Promise<Identified> {
  const schema = {
    type: 'OBJECT',
    properties: {
      display: { type: 'STRING' },
      article: { type: 'STRING', enum: ['der', 'die', 'das', 'none'] },
      noun: { type: 'STRING' },
      en: { type: 'STRING' },
      request: { type: 'STRING' },
      drawable: { type: 'BOOLEAN' },
      tease: { type: 'STRING' },
      distractors: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['display', 'article', 'noun', 'en', 'request', 'drawable', 'tease', 'distractors'],
  };
  const prompt = `Name the single main object in this photo for a German learner.
display: German noun with definite article, nominative singular ("der Kopfhörer").
article: der/die/das. noun: without article. en: English name.
request: a short English phrase naming it for a drawing model ("a pair of over-ear headphones"), max 8 words.
drawable: false if there is no clear single object.
tease: a playful German line the narrator says while it is being drawn, using the INDEFINITE article, max 8 words ("Ooh … ist das ein Kopfhörer?").
distractors: 2 plausible wrong German nouns WITH articles for a multiple choice.`;
  const out = await generateJson<Identified>('identify', [{ text: prompt }, { inlineData: { mimeType: image.mime, data: image.bytes.toString('base64') } }], schema, {
    timeoutMs: 20_000,
  });
  out.article = art(out.article);
  return out;
}

/* ---------------------------------------------------------------- judge a spoken answer */

export type Judgement = { matchLabel: string | null; nounCorrect: boolean; articleCorrect: boolean; heardArticle: string; feedback: string };

export async function judge(heard: string, candidates: { label: string; display: string }[], target: string | null): Promise<Judgement> {
  const schema = {
    type: 'OBJECT',
    properties: {
      matchLabel: { type: 'STRING', nullable: true },
      nounCorrect: { type: 'BOOLEAN' },
      articleCorrect: { type: 'BOOLEAN' },
      heardArticle: { type: 'STRING' },
      feedback: { type: 'STRING' },
    },
    required: ['matchLabel', 'nounCorrect', 'articleCorrect', 'heardArticle', 'feedback'],
  };
  const prompt = `A German learner was shown a highlighted part of a drawing and said (speech-to-text, may be misspelt, accented, partly in another language): ${JSON.stringify(heard)}.
${target ? `The highlighted part is: ${JSON.stringify(target)}.` : 'Any of the parts may be meant.'}
Candidate parts (label → correct form): ${JSON.stringify(candidates)}.
Decide leniently: accept small pronunciation/transcription errors, compound shortenings and close synonyms for the NOUN. Be strict only about the ARTICLE (der/die/das; accept declined forms like "den"/"dem" as wrong).
matchLabel: the label they meant (or null). nounCorrect, articleCorrect. heardArticle: the article you heard or "". feedback: max 8 words, English, encouraging, say the correct form if wrong.`;
  return generateJson<Judgement>('judge', [{ text: prompt }], schema, { timeoutMs: 12_000 });
}

/* ---------------------------------------------------------------- messy speech → F13 request */

export type Shaped = { request: string; labels: boolean; language: string; kind: 'drawing' | 'diagram' | 'chart' | 'map'; ok: boolean; say: string; display: string; article: 'der' | 'die' | 'das' | ''; noun: string };

export async function shapeRequest(speech: string): Promise<Shaped> {
  const schema = {
    type: 'OBJECT',
    properties: {
      request: { type: 'STRING' },
      labels: { type: 'BOOLEAN' },
      language: { type: 'STRING' },
      kind: { type: 'STRING', enum: ['drawing', 'diagram', 'chart', 'map'] },
      ok: { type: 'BOOLEAN' },
      say: { type: 'STRING' },
      display: { type: 'STRING' },
      article: { type: 'STRING', enum: ['der', 'die', 'das', 'none'] },
      noun: { type: 'STRING' },
    },
    required: ['request', 'labels', 'language', 'kind', 'ok', 'say', 'display', 'article', 'noun'],
  };
  const prompt = `Turn this messy spoken request (any language) into ONE precise request for a picture model that draws real things, textbook diagrams, charts (needs the data in the text) or maps.
Rules: drawings = "a <thing>" in English; diagrams = textbook subject ("the human heart, labelled"); charts start "bar chart of …" with figures; maps start "map of …".
For a German-learning app: labels true and language "de" for drawings.
ok=false if nothing drawable is named. say: short German confirmation for the narrator ("Okay, ich zeichne ein Fahrrad!").
display: the main thing as a German noun with definite article, nominative ("das Hollandrad"); article: der/die/das; noun: without article.
Speech: ${JSON.stringify(speech.slice(0, 500))}`;
  const out = await generateJson<Shaped>('shape', [{ text: prompt }], schema, { timeoutMs: 15_000 });
  out.article = art(out.article);
  return out;
}
