# Decisions log

Newest last. Each entry: time (CET), decision, why.

- **07:05 Intake defaults** (blank answers):
  - deadline assumed **14:00** (unconfirmed)
  - all six side challenges (the `/goal` names all six; in the dialog only Aikido was ticked in the core group)
  - target users: German learners / newcomers in Berlin
  - solo team
  - ClickHouse Cloud preferred, because chDB doesn't run on Windows and doesn't persist on Vercel
- **07:05 Stack:** Next.js + TypeScript on Vercel (user pick).
- **07:05 Repo:** https://github.com/dhruve-kiyawat/f13 (user-created).
- **07:10 F13 key env var:** use `F13_API_KEY` (brief) rather than `ESPRESSO_API_KEY` (PDF). Same value.
- **07:10 F13 transport:** plain `fetch` from server routes, not the OpenAI SDK.
  - Why: one less dependency for Aikido, and full control over timeout (300 s), no auto-retry, and `Retry-After`.
- **07:10 Vendor PDFs** stay out of git (`/*.pdf` ignored); the facts we rely on are cited in the README.
- **07:15 Gemini model:** read from `GEMINI_MODEL` env until the Builder Guide is attached; then pick the fastest challenge model.
- **07:20 Concept:** Snap & Say, named **Strichwort** (user pick).
- **07:35 Gemini model:** `gemini-4-hydrogen` with `thinkingLevel: "low"`. Measured on our vocab job:
  - Hydrogen 6.7 / 11.9 s
  - Carbon 10.6 / 16.2 s
  - Neon 25.3 / 23.3 s

  With low thinking, Hydrogen does a small job in about 1.3 s. `minimal` thinking is rejected by Gemini 4.
- **07:40 Next.js 16.4.6** instead of 16.3.4: 16.3.4 has a critical advisory (`npm audit`).
- **07:45 Drawing style:** F13 drawings are *filled* component paths, not strokes. "Draw-on" therefore traces each component outline as a hairline, then fades in the fill.
- **07:50 Photo alignment:** `photo: true` PNGs (1394×1152) share the SVG viewBox aspect ratio, so the photo spans the full viewBox (visually verified).
- **08:00 Narration:** capped at intro plus 8 parts (about 20 s), voice `padding_bonus` −0.4. The full label list made 46–97 s narrations, too slow on stage.
- **08:00 Quiz:** win-back targets prefer the parts that were just narrated (retrieval of what was taught), with at most 6 per round.
- **08:05 Judge:** a local fuzzy match (Levenshtein, article check) runs first, so correct answers return instantly. Gemini only judges the unclear cases.
- **08:10 Telemetry:** ClickHouse inserts run in `after()` with `async_insert`, so they never slow the response. Reads are parameterised with `readonly=2`.
- **08:10 2FA:** stateless HMAC-signed cookies (no DB). In production, the login fails closed if Vonage isn't configured.
- **08:15 Snap fallback:** if F13 fails, the game plays the closest curated round that Gemini recognised, rather than showing an error.
- **08:18 F13 behaviour:** "hello, how are you today?" returned a drawing (200), not a 422. Our 422 path stays for when F13 does refuse.
- **08:20 Build:** filesystem tracing scoped to seeded JSON/SVG; Node-only instrumentation split out. The build is clean with zero warnings.
- **08:45 Mic bug, found in production logs and fixed:**
  - Gradium STT tokens expire about 4 s after minting. We used to mint them in parallel with the browser's mic permission prompt, so on first use the token died while the prompt was open.
  - Now the order is: mic first, then the token, then the socket, and we wait for Gradium's `ready` before counting it as started.
  - The mic button is now tap-or-hold, and releasing during start-up no longer strands it. There's a 12 s safety stop, plus the browser speech-recognition fallback.
  - Verified end to end with a Gradium-spoken clip fed through a fake `getUserMedia`: "die Seitenwand" → Richtig, and "der Abtropfgitter" → wrong article.
- **08:50 No dead ends:**
  - every animation wait has a timeout, so the flow continues even if frames stop
  - a Skip button on every word
  - a round with nothing to quiz goes straight to the results screen
  - "Play a ready round meanwhile" appears after a 30 s live draw
  - a flow token drops late async results from abandoned actions
- **08:50 Guess beat:** outlines only, fills flood in at the end (harder to guess, more F13-like). Labels now hide instantly on mount, so there's no spoiler flash.
- **08:50 Home:** a live hero (a real F13 drawing draws itself, names parts, drops labels, on a loop) and readable mystery cards. The heading is sized for the two-column layout.
- **12:35 Teacher-view access for judges (requested):** three options. (1) Teacher login: password + SMS to the registered phone, 4-hour host session. (2) Use my phone: own-number Vonage SMS with country allow-list and rate limits, 30-minute demo session. (3) Published demo code via `HOST_DEMO_CODE`, 30-minute demo session. Why: the presenter shouldn't need their own phone on stage, and judges can try the real 2FA themselves. The demo code is openly labelled and switched off by clearing the env variable.
