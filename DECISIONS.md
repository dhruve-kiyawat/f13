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
