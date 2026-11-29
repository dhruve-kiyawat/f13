# Strichwort: submission

- **Live:** https://strichwort.vercel.app
- **Code:** https://github.com/dhruve-kiyawat/f13
- **Video (1:54):** _upload link goes here_ · backup copy in the repo: docs/strichwort-demo.mp4
- **Partner tech used (6):** F13 Espresso, Google Gemini 4, Gradium, ClickHouse, Vonage, Aikido

## Pitch (100 words)

Newcomers in Germany can point at things but can't name them, and never know if it's *der*, *die* or *das*. Strichwort turns any object into a lesson. Snap it: F13 Espresso draws it as a labelled vector drawing that draws itself line by line. A German voice names each part as that exact part lights up. Then the labels fall off the drawing, and you win them back by saying them with the right article. Labels re-write in place into Arabic or Ukrainian. Teachers see the class's most-confused articles live. None of this works with pixels. Every SVG is a live game board.

## Side challenges

- **Aikido (Most Secure Build):**
  - nonce-based CSP with `strict-dynamic` and full security headers
  - DOMPurify-sanitised SVG inserted as DOM, never `innerHTML`
  - zod validation and streaming size caps on every route; magic-byte image sniffing
  - per-route rate limits; secrets only server-side
  - single-use voice tokens
  - 2FA with signed httpOnly cookies
  - pinned dependencies, 0 `npm audit` findings (Next upgraded past a critical advisory)
  - Scanned with Aikido at the start and the end; see `docs/aikido.png`.
- **Gradium (best use of voice):** voice is the game. Gradium TTS word timestamps drive the SVG: each part glows exactly when the narrator says its name. Learners answer by speaking ("das Abtropfgitter") through Gradium STT, streamed from the browser with a single-use server-minted token. Semantic VAD ends the turn.
- **Gemini (live core path):** Gemini 4 **Hydrogen** (the fastest challenge model in our benchmark; `thinkingLevel: low`; structured JSON) is on every turn:
  - names the snapped photo with its article while F13 draws
  - adds der/die/das plus 8 help languages to F13's labels
  - judges spoken answers leniently but strictly on the article
  - turns messy speech into precise F13 requests

  Public repo; model use documented in the README.
- **ClickHouse:** every answer, round, help-language switch and API call (F13, Gemini, Gradium latency and status) streams into a ClickHouse Cloud MergeTree via async inserts. It powers the live leaderboard and the teacher dashboard:
  - most-missed words
  - der/die/das confusion matrix
  - p50/p95 latency and error rate per API

  F13 can then draw that chart from the live numbers.
- **Vonage (Lock It Down with 2FA):** the teacher view needs a password, then a Vonage Verify v2 code (SMS with automatic voice-call fallback; no rented number). It has a server-side-only check, an attempt limit, a resend cooldown, expiry, generic errors, and fails closed in production. **Judges can try it on their own phone:** at /host choose "Use my phone". Or use demo code 1234 for a quick, labelled demo session.
