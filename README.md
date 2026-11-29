# Strichwort

**Snap anything. It draws itself, a voice names every part in German, then the labels fall off and you win them back by saying them, with der, die or das.**

- **Live:** https://strichwort.vercel.app · demo round: [/?demo=1](https://strichwort.vercel.app/?demo=1) · teacher view: [/host](https://strichwort.vercel.app/host) (demo access code `1234`, then SMS to your phone)
- **Video (1:54):** https://youtu.be/prX4bWxCPcQ

[![Strichwort demo video](docs/poster.jpg)](https://youtu.be/prX4bWxCPcQ)

## The problem

Newcomers in Germany can point at the thing in the Baumarkt but can't name it, and never know if it's *der*, *die* or *das*. Flashcards teach words without the thing. Strichwort uses the object in front of you as the lesson, and the article as the game.

## How it works

| | What happens | Why it needs vectors |
|---|---|---|
| **1 · Guess** | The drawing traces itself line by line. Name it early for more points. | Each part's outline is drawn stroke by stroke (`stroke-dashoffset`). |
| **2 · Learn** | A German voice names each part, and that part lights up exactly when it's spoken. One tap re-labels everything in Arabic or Ukrainian. A slider fades to the aligned photo. | Every `<text>` label is bound to its leader line and part shapes; labels are rewritten in place. |
| **3 · Win back** | The labels fall off. Say each one back with its article, or tap the word and der/die/das. | Real SVG text falls, then flies home along its leader line. |
| **Snap / Say it** | Photograph an object, or say what to draw. It becomes a labelled drawing in seconds. | F13 turns a photo or a request into a vector drawing. |
| **Teacher view** | Live class insights (most-missed words, der/die/das confusion, API latency) behind two-step login. F13 draws the chart from the live numbers. | |

## Architecture

![Architecture, drawn by F13 Espresso](docs/architecture.svg)

**`lib/svg-kit.ts` is the core:**
- It sanitises every F13 SVG with DOMPurify.
- It indexes labels, leader lines, anchors and part shapes (328/328 parts bound across 24 real drawings).
- It drives every animation: draw-on, highlight, drop, restore, re-label and photo cross-fade.
- `/lab` runs it on 52 seeded F13 responses.

## Partner technologies

| Partner | What we use it for | Code |
|---|---|---|
| **F13 Espresso** | Every drawing, its labels in German, the aligned photo, photo-to-drawing, and the teacher's chart | `lib/server/f13.ts` |
| **Gemini 4 Hydrogen** | Names a snapped object; adds der/die/das and translations to labels; judges spoken answers (lenient on accent, strict on article); turns speech into a drawing request. Hydrogen with `thinkingLevel: low` was the fastest of the challenge models in our benchmark. | `lib/server/gemini.ts` |
| **Gradium** | German narration with word timings that drive the highlights; speech-to-text for answers via a single-use browser token | `lib/server/gradium.ts`, `lib/client/voice.ts` |
| **ClickHouse** | Every answer, round and API call → leaderboard and teacher insights | `lib/server/clickhouse.ts`, `lib/server/insights.ts` |
| **Vonage Verify v2** | Two-step login for the teacher view (SMS, then voice) | `lib/server/vonage.ts`, `app/api/auth/*` |
| **Aikido** | Code, dependency and secret scanning of this repo | |

**Stack:** Next.js 16.4.6 · React 19.3.1 · TypeScript 5.9.3 · DOMPurify 3.5.0 · zod 4.6.7 · Vercel. There are no partner SDKs: every call is plain `fetch`, server-side.

## API

All routes are `POST` JSON unless noted. Every route has a rate limit, a size cap and a strict zod schema.

| Route | Does |
|---|---|
| `/api/draw` | F13 proxy: cache → ≤2 req/s queue → 300 s timeout |
| `/api/identify` · `/api/vocab` · `/api/judge` · `/api/shape` | Gemini: name the photo · add articles and translations · judge an answer · speech → request |
| `/api/tts` · `/api/voice/token` | Gradium narration with timings · single-use STT token |
| `/api/event` · `GET /api/leaderboard` · `GET /api/insights` | ClickHouse events · leaderboard · teacher insights (session required) |
| `/api/auth/login` · `/phone` · `/verify` · `/resend` · `/logout` | Two-step login: access code → your phone (SMS) → check code · voice fallback |
| `GET /api/health?probe=1` | Feature flags and F13 key check (no values) |

## Run it

```bash
npm ci
cp .env.example .env      # at least F13_API_KEY; other services switch on when their keys are set
npm run dev               # http://localhost:3000
```

`DEMO_MODE=true` plays everything from the pre-warmed cache if F13 is unavailable.

## Security

- **Keys:** server-side only. `.env` is gitignored, and the full git history was scanned clean.
- **SVG:** sanitised (DOMPurify, SVG profile) and inserted as DOM nodes, never as HTML strings.
- **Headers:** per-request nonce CSP with `strict-dynamic`, HSTS, `X-Frame-Options: DENY`, `nosniff`, and a strict Permissions-Policy.
- **Input:** zod on every route; size caps; images checked by magic bytes (PNG/JPEG/WebP, ≤5 MB); per-IP rate limits; client requests limited to an allow-list of same-origin paths.
- **Teacher login (two-step):** an access code first (the teacher password, or the demo code `1234` published for judges via `HOST_DEMO_CODE`). That only unlocks step two: a Vonage Verify SMS (voice fallback) to your phone, with an E.164 country allow-list and per-IP and per-number limits. Sessions use HMAC-signed httpOnly `SameSite=Strict` cookies, with attempt limits and expiry.
- **Dependencies:** pinned exactly; `npm audit` reports 0 findings.

## License

Code: [MIT](LICENSE). The drawings in `public/` were generated by F13 Espresso, and the narration audio by Gradium.
