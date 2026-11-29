# 5-minute finalist pitch

**Setup:**
- Laptop on the projector with https://strichwort.vercel.app/?demo=1 ready.
- A second tab on `/host`, already logged in.
- Phone in hand.
- A backpack or headphones on the table.

**Fallback:** if the venue Wi-Fi dies, play the 2-minute video.

## 0:00–0:40 · The problem
- "Who here learned German? *Der, die, das.*" (pause for the laugh)
- Amira: four months in Berlin, A1. In the Baumarkt she can point at the thing but can't name it.
- Flashcards teach words without the thing. Photos show the thing without the words.

## 0:40–2:40 · Live demo (the core)
1. **Guess.** It draws itself line by line; take the guess at about 40 %.
2. **Learn.** The voice names each part and that part glows. Tap **عربي**: the labels re-write in place.
3. **"Now the labels fall off."** Pause for the room's reaction. Say one word right, and one with the wrong article.
4. **Snap** the object on stage with your phone. While it draws, ask the room: der, die or das?

## 2:40–3:30 · Why vectors, and how it works
- **Why vectors:** "A PNG generator can't do any of this. F13 returns real SVG. Our svg-kit:
  - pairs every text label with its leader line and the shapes of its part
  - traces the drawing line by line
  - lights up exactly the part being named
  - knocks the labels off and re-writes them in 8 languages."
- **Pipeline:** F13 draws → Gemini 4 Hydrogen adds the article to each label, translates, and judges answers → Gradium speaks with word timings and listens.
- **Robustness:**
  - cache plus a 2-requests-per-second queue
  - demo mode keeps working through F13 outages
  - every step has a fallback

## 3:30–4:20 · Teachers and trust
- Show `/host`, behind Vonage two-step login: the most-missed words, the der/die/das confusion matrix, and API latency, live from ClickHouse.
- Click **Let F13 draw this chart**.
- Security, verified with Aikido:
  - per-request script nonces (strict CSP)
  - every SVG sanitised before it reaches the page
  - all inputs validated
  - rate limits
  - zero `npm audit` findings

## 4:20–5:00 · Impact and close
- **Market:** over a million people take German integration courses; Willkommensklassen run in every Berlin district.
- **Next:**
  - spaced repetition across rounds
  - printable worksheets per class (already in the app)
  - more languages: F13 supports 55
- **Close:** "Strichwort. Snap it, hear it, say it."

## Likely jury questions
- **"F13 is slow, 15–55 s per drawing?"**
  - We pre-warm curated rounds (instant).
  - The live wait becomes a mini-game: Gemini names the object in about 3 s.
  - Requests are queued at 2/s and cached.
  - If F13 fails, we fall back to the closest pre-drawn object.
- **"Why not just use an image model?"** Pixels have no parts. We need real text nodes tied to shapes: to highlight a part, quiz it, re-label it, and print worksheets.
- **"How accurate are the articles?"**
  - Gemini adds them from F13's labels.
  - Answers are judged by a local exact match first, with Gemini only for unclear cases.
  - Mistakes are logged in ClickHouse, so teachers can spot bad items.
- **"Privacy?"**
  - Photos go only to F13 and Gemini to make the drawing and are not stored by us.
  - No accounts for learners (nicknames only).
  - All API keys stay on the server.
- **"Cost?"**
  - Drawings are cached and reused.
  - A typical round costs one F13 call, one Gemini call and about 20 s of speech.
- **"What was hard?"**
  - Mapping F13's labels to the shapes they name: 328 of 328 parts bound across 24 test drawings.
  - Gradium's 4-second token lifetime versus the browser's microphone permission prompt.
