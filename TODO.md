# TODO

| | |
|---|---|
| **Deadline** | 14:00 CET Sun 29 Nov (confirmed) |
| **Freeze** | 12:30 CET |
| **2 h-before-freeze check-in** | 10:30 CET |
| **F13 key expiry** | unknown: set `F13_KEY_CREATED_AT` in `.env` (key verified OK at 07:30 via GET /models) |
| **Demo slot** | unknown |
| **Live** | https://strichwort.vercel.app (deploy: `npx vercel deploy --prod --yes`; new keys: `node scripts/push-env.mjs KEY ...` then redeploy) |

## Status (08:20)
- [x] Phase 0: Strichwort / Snap & Say
- [x] Vertical slice: F13 proxy, cache, ≤2 req/s queue, svg-kit (52/52 real SVGs indexed, 328/328 parts bound)
- [x] Core loop verified in browser: guess → narrated learn (synced highlights) → labels drop → win back (tap; voice via Gradium STT)
- [x] Snap flow verified via API: Gemini identify 3 s ∥ F13 reference drawing 24 s
- [x] Gemini 4 Hydrogen (vocab, identify, judge, shape): live
- [x] Gradium TTS (word timings) + STT token: live
- [x] 12 curated rounds pre-warmed (SVG + photo + vocab + narration)
- [x] ClickHouse, Vonage 2FA, Tavily: code done behind flags, **waiting on keys**
- [x] Security: nonce CSP, headers, zod, size caps, magic-byte sniffing, rate limits, 0 npm audit
- [x] README, DEMO.md, SUBMISSION.md drafts; F13-drawn architecture chart
- [x] Production build clean

## Waiting on you
- [ ] ClickHouse: Connect → HTTPS → `CLICKHOUSE_URL` + `CLICKHOUSE_PASSWORD`
- [ ] Vonage: EUR account + coupon → `VONAGE_API_KEY` + `VONAGE_API_SECRET`; choose `HOST_PASSWORD`
- [ ] Tavily: `TAVILY_API_KEY`
- [ ] Aikido: connect repo, tell me the workspace name
- [x] Vercel: logged in, deployed, smoke test 20/20 in production
- [ ] `F13_KEY_CREATED_AT`

## Next (me)
- [ ] Live-test ClickHouse / Vonage / Tavily the moment keys land
- [ ] Deploy to Vercel + env vars; test on phone (camera, mic)
- [ ] Voice answer test with a real mic (needs you or the phone)
- [ ] Freeze: rotate F13 key → verify → pre-warm → DEMO_MODE check → Aikido final scan → gitleaks → repo public → backup video
