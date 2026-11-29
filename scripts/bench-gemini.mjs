// Times the Gemini 4 challenge models on our real job (labels -> articles + glosses, structured JSON).
// Usage: node --env-file=.env --dns-result-order=ipv4first scripts/bench-gemini.mjs
const MODELS = ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen'];
const labels = ['Korpus', 'Griffbrett', 'Wirbelkasten', 'Schallloch', 'Zupfgitter', 'Steg', 'Rosette', 'Wirbel'];
const body = {
  contents: [{ role: 'user', parts: [{ text: `German labels from a drawing of an acoustic guitar: ${JSON.stringify(labels)}. For each, give the singular noun with its definite article, the article alone, and a short English gloss.` }] }],
  generationConfig: {
    responseMimeType: 'application/json',
    responseSchema: {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { label: { type: 'STRING' }, article: { type: 'STRING', enum: ['der', 'die', 'das'] }, noun: { type: 'STRING' }, en: { type: 'STRING' } },
            required: ['label', 'article', 'noun', 'en'],
          },
        },
      },
      required: ['items'],
    },
  },
};
for (const m of MODELS) {
  for (let i = 0; i < 2; i++) {
    const t0 = Date.now();
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const j = await r.json();
    const ms = Date.now() - t0;
    const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? JSON.stringify(j.error ?? j).slice(0, 200);
    console.log(`${m} run${i} ${r.status} ${ms}ms`, i === 0 ? text.slice(0, 300) : '');
  }
}
