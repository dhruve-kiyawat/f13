# TODO

| | |
|---|---|
| **Deadline** | 14:00 CET Sun 29 Nov (ASSUMED, confirm) |
| **Freeze** | 12:30 CET (deadline − 90 min) |
| **2 h-before-freeze check-in** | 10:30 CET |
| **F13 key expiry** | unknown: key not in `.env` yet; set `F13_KEY_CREATED_AT` |
| **Demo slot** | unknown |

## Phase budget (against the assumed 14:00 deadline)
| Phase | Window |
|---|---|
| 0 Idea | 07:10 – 07:35 |
| 1 Vertical slice: proxy, cache, queue, svg-kit, ugly round + Aikido connect | 07:35 – 09:05 |
| 2 Core loop polish: wow, motion, sound, mobile camera, prefetch; Gradium and Gemini in the loop | 09:05 – 10:45 |
| 3 ClickHouse → Vonage → Tavily (cut order if late: Tavily, then Vonage, then ClickHouse) | 10:45 – 12:30 |
| 4 Freeze: deploy, pre-warm, DEMO_MODE, README, Aikido scan, rehearse, video | 12:30 – 14:00 |

## Waiting on you
- [ ] Confirm the deadline and demo slot
- [ ] Gemini 4 Builder Guide PDF
- [ ] Keys in `.env`: F13 (+ creation time), Gemini, Gradium, Tavily, ClickHouse, Vonage, HOST_PASSWORD, SESSION_SECRET, TEST_PHONE
- [ ] Aikido workspace name + connect the repo
- [ ] Concept pick + product name

## Now
- [x] .gitignore, .env.example
- [x] Read F13 API PDF
- [x] Phase 0 concepts → docs/IDEAS.md
- [ ] Scaffold Next.js app + lockfile, first push
