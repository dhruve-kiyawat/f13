# Strichwort

**Snap anything. It draws itself, a voice names every part in German, then the labels fall off and you win them back by saying them, with der, die or das.**

> *Stichwort* (keyword) + *Strich* (line, stroke): words that come from lines.

**The problem, in one sentence:** Amira has lived in Berlin for four months. She can point at the thing in the Baumarkt but can't name it, let alone say whether it's *der*, *die* or *das*.

Every newcomer in Germany knows this feeling. Flashcards teach words without the thing; photos show the thing without the words. Strichwort uses the object in front of you as the lesson, and the article as the game.

- **Live:** https://strichwort.vercel.app (teacher view: /host, svg-kit bench: /lab)
- 3-minute demo script: [DEMO.md](DEMO.md)

---

## How it plays

| Beat | What happens | Why it's vector-only |
|---|---|---|
| **1 · Guess** | The drawing draws itself, line by line. Name it before it's finished: fewer lines, more points. | Every component path is traced with `stroke-dashoffset`, so we control the reveal stroke by stroke. A PNG can only fade in. |
| **2 · Learn** | A German voice (Gradium) names each part. That part glows yellow at the exact moment its word is spoken, and its label gets a highlighter mark. Tap any part to hear it again. | Each `<text>` label is bound to its leader line, anchor dot and part shapes, so the whole part can be highlighted. Highlights are timed from Gradium's word timestamps. |
| | One tap re-labels the drawing *in place* in Arabic, Ukrainian, Turkish, Persian or English (right-to-left where needed). | The `<text>` nodes are rewritten in place; the geometry never changes. |
| | A slider cross-fades to the pixel-aligned photo (`photo: true`). | The photo is laid exactly under the vector parts. |
| **3 · Win back** | **The labels fall off like leaves.** For each glowing part, hold the mic and say it with its article ("das Abtropfgitter"), or tap the word and then der/die/das. A correct answer flies the tile home and re-draws the leader line. | Labels are animated as real SVG text (falling, spinning, restoring), and leader lines re-draw from label to anchor. |
| **Say it** | Hold the mic: "äh, zeichne mir so einen alten Toaster". Gemini turns messy speech in any language into a precise F13 request, and F13 draws it live. | The live SVG becomes the same playable board. |
| **Worksheet** | One click prints the drawing with every label blanked to "_____ ________", plus a word bank, for the classroom. | Labels are rewritten in place for print, then restored; the vector prints crisp at any size. |
| **Snap** | Photograph a real object. While F13 draws it, Gemini has already recognised it ("Ooh … ist das ein Wasserkocher?"), so you play a quick der/die/das guess during the wait. | F13 turns your photo into a labelled vector drawing (reference image). |

**Teacher view** (`/host`, behind password plus Vonage 2FA) shows, live from ClickHouse:
- the class's most-missed words
- a der/die/das confusion matrix
- help-language use
- API latency
- the leaderboard

One button asks **F13 to draw that chart** from the live numbers.

---

## Architecture

The diagram below was drawn by F13 Espresso itself (`scripts/draw-architecture.mjs`):

![Architecture flowchart drawn by F13 Espresso](docs/architecture.svg)

```
browser (svg-kit, mic, camera)
  └─ Next.js 16 route handlers on Vercel   ← all keys live here, never in the page
       ├─ /api/draw      F13 Espresso      (validated, rate-limited, cached, ≤2 req/s FIFO queue)
       ├─ /api/identify  Gemini 4 Hydrogen (photo → German noun + article + narrator tease)
       ├─ /api/vocab     Gemini 4 Hydrogen (labels → der/die/das, glosses, 8 help languages)
       ├─ /api/tts       Gradium TTS       (narration + word timings → part highlights)
       ├─ /api/voice/token Gradium STT     (single-use token; browser streams mic directly)
       ├─ /api/judge     local fuzzy match → Gemini fallback (lenient on accent, strict on article)
       ├─ /api/facts     Tavily → Gemini   (cited "Wusstest du?")
       ├─ /api/event, /api/leaderboard, /api/insights   ClickHouse Cloud
       └─ /api/auth/*    Vonage Verify v2  (SMS → voice 2FA for /host)
```

### svg-kit (`lib/svg-kit.ts`)

This is the heart of the project. It treats each F13 SVG as a live, structured object:

- **sanitise:** DOMPurify (SVG profile). Forbids `foreignObject`, `script`, `use`, `image`, animation elements and `href`.
- **index** (tested on 52 real responses across drawings, diagrams, charts and maps: 328/328 drawing parts bound):
  - reads part names from the `<!--comment-->` inside each `g[data-component-id]`
  - merges wrapped label lines
  - pairs every label with its leader line (`M label L anchor`) and anchor dot
  - binds the label to its part shapes by name, falling back to a point-in-fill test at the anchor
- **animate:** `drawOn`, `dropLabels`, `restoreLabel`, `highlight`, `recolor`, `setLabelText` (RTL-aware), `attachPhoto` / `setPhotoMix`.
- **Test bench:** `/lab` renders every seeded response with live index stats.

---

## Models: which, where, why

| Model | Where | Why |
|---|---|---|
| **F13 Espresso** (`espresso`) | `lib/server/f13.ts`, `/api/draw` | Drawings with `labels: true, language: "de"` are the game board. `photo: true` gives the aligned photo for curated rounds. A reference image turns snapped photos into drawings. Charts draw the teacher insights; a flowchart drew our architecture diagram. |
| **Gemini 4 Hydrogen** (`gemini-4-hydrogen`, `thinkingLevel: "low"`, structured JSON output) | `lib/server/gemini.ts` | Four jobs: (1) read the snapped photo and name the object with its article; (2) add der/die/das, an English gloss and 8 help-language translations to F13's labels; (3) judge spoken answers leniently (accents, transcription errors, synonyms) but strictly on the article; (4) turn messy speech ("äh, so ein altes Hollandrad") into a precise F13 request. **Why Hydrogen:** in our own benchmark on the vocab job it was the fastest Gemini 4 challenge model (Hydrogen 6.7–11.9 s, Carbon 10.6–16.2 s, Neon 23.3–25.3 s with default thinking; Hydrogen with `thinkingLevel: "low"` returned a short job in ~1.3 s). `scripts/bench-gemini.mjs` |
| **Gradium TTS** (voice *Jule*, de-DE flagship) | `lib/server/gradium.ts`, `/api/tts` | REST TTS with `only_audio: false` streams PCM plus **word-level `text` timings**. We stitch a WAV and map timings onto narration segments, so each SVG part glows exactly when its name is spoken. |
| **Gradium STT** | `lib/client/voice.ts`, `/api/voice/token` | Browser mic → `wss://api.gradium.ai/api/speech/asr` using a **single-use token** minted by our server. PCM16 at 24 kHz with `language: "de"`; semantic VAD (`step` messages) ends the turn automatically. Falls back to the browser's SpeechRecognition. |

---

## Side challenges: where each one lives

| Challenge | Where | What's visible in the demo |
|---|---|---|
| **Aikido** (most secure build) | whole repo; see *Security* below | Final scan screenshot in `docs/aikido.png` |
| **Gradium** (voice) | `lib/server/gradium.ts`, `lib/client/voice.ts`, `app/api/tts`, `app/api/voice/token` | Narrator with word-synced part highlights; spoken answers |
| **Gemini** (live core path) | `lib/server/gemini.ts`, `app/api/{identify,vocab,judge,shape}` | Photo naming during the draw; articles on every label; lenient judging |
| **ClickHouse** | `lib/server/clickhouse.ts`, `lib/server/insights.ts`, `app/api/{event,leaderboard,insights}`, `app/host/Dashboard.tsx` | Live leaderboard; teacher insights refreshing every 5 s |
| **Vonage** (2FA) | `lib/server/vonage.ts`, `lib/server/session.ts`, `app/api/auth/*`, `app/host/HostLogin.tsx` | Password → SMS code (→ voice call fallback) → teacher view |
| ~~Tavily~~ (not submitted: no API key at the event) | `lib/server/tavily.ts`, `app/api/facts`, off via `FEATURE_TAVILY` | When a key is present: a cited "Wusstest du?" card during Learn |

Every side integration sits behind a `FEATURE_*` flag **and** needs its key (`lib/server/env.ts`), so a missing key or an outage never breaks the core loop.

---

## Running it

```bash
npm ci
cp .env.example .env      # fill in your own keys; never commit .env
npm run dev               # http://localhost:3000   (/lab = svg-kit bench, /host = teacher view)
```

Optional seeding (pre-warms the demo cache; all F13 limits respected):

```bash
npm run seed                      # real F13 output → public/rounds, public/lab
node scripts/build-manifest.mjs
node scripts/seed-voice.mjs       # vocab (Gemini) + narration (Gradium) for curated rounds
```

`DEMO_MODE=true` serves everything from the pre-warmed cache, so the demo survives an F13 outage. A snapped photo that can't be drawn live falls back to the closest pre-drawn round that Gemini recognised.

---

## Security notes

- **Secrets:** only in env, read server-side (`lib/server/env.ts`, `import 'server-only'`). `.env` is gitignored; only `.env.example` is committed. The F13 key expires after 48 h; `/api/health?probe=1` checks it with `GET /models` without revealing it.
- **SVG:** every F13 SVG passes through DOMPurify (SVG profile, dangerous tags and attributes forbidden) before touching the DOM, and is inserted as a DOM fragment, never via `innerHTML`. Thumbnails use `<img>`, so no scripts run in image context.
- **Input validation:** zod on every route.
  - text ≤ 8,000 characters
  - bodies size-capped while streaming
  - images: data URLs decoded and **type-sniffed by magic bytes** (PNG/JPEG/WebP only), ≤ 5 MB, and downscaled client-side first
- **Rate limits** on every API route (token bucket per IP). The F13 upstream queue enforces ≤ 2 req/s with Retry-After on 429, one retry on 502/504, a 300 s timeout and no SDK auto-retry.
- **Headers:** a per-request **nonce CSP** with `strict-dynamic` (`proxy.ts`), plus:
  - HSTS
  - `X-Frame-Options: DENY`
  - `nosniff`
  - strict Referrer-Policy
  - Permissions-Policy (camera and mic for self only)
  - COOP
  - no `X-Powered-By`
- **2FA:** password check is constant-time with a uniform delay and generic errors. Then Vonage Verify v2 (SMS → voice), with:
  - HMAC-signed httpOnly `SameSite=Strict` cookies
  - a 5-attempt lock and 5-minute expiry
  - a 30 s resend cooldown
  - fail-closed in production if 2FA isn't configured
- **Third-party calls** are server-side only. The browser gets a single-use Gradium token, never an API key.
- **Dependencies:** minimal and pinned exactly (`.npmrc save-exact`, lockfile committed). `npm audit`: 0 vulnerabilities. Next.js was upgraded to 16.4.6 to clear a critical advisory. No ClickHouse, Vonage, Tavily, Gemini or OpenAI SDKs: plain `fetch`.
- **ClickHouse queries** are parameterised (`{name:Type}` + `param_*`), and reads run with `readonly=2`.
