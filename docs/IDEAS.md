# Phase 0 — Concepts

Judging: **Creativity 70 %** (fun, vector-native) · **Real problem 30 %**.
Test for every idea: *could a PNG generator do the same demo?* If yes, it's out.

Scores 1–5. **C** = creativity / fun / vector-nativeness · **P** = real problem · **W** = demo wow · **B** = buildable by the deadline.
**Total** = 0.5 × (0.7 C + 0.3 P) + 0.3 W + 0.2 B (judging score first, then wow, then risk).

| # | Concept | C | P | W | B | Total |
|---|---------|---|---|---|---|-------|
| 5 | **Snap & Say** (a + b hybrid) | 5 | 5 | 5 | 3 | **4.60** |
| 2 | Draw Duel (seed b) | 5 | 2 | 5 | 4 | 4.35 |
| 1 | Point & Learn (seed a) | 4 | 5 | 4 | 3 | 3.95 |
| 9 | Babel Board | 4 | 5 | 4 | 2 | 3.75 |
| 6 | Data Duel | 4 | 3 | 4 | 3 | 3.65 |
| 3 | Talking Whiteboard Tutor (seed c) | 4 | 4 | 4 | 2 | 3.60 |
| 10 | Exploded View Puzzle | 4 | 2 | 4 | 3 | 3.50 |
| 4 | Story Forge (seed d) | 4 | 3 | 4 | 2 | 3.45 |
| 8 | Fix-it Lens | 3 | 4 | 3 | 3 | 3.15 |
| 7 | Map Fog | 3 | 3 | 3 | 3 | 3.00 |

---

## 1. Point & Learn (seed a)
- **Pitch:** Snap any object; get a labelled line drawing in your target language, narrated part by part.
- **User / pain:** Newcomers learning German can point at things but can't name them.
- **Vector-only mechanic:** `<text>` labels + leader lines indexed → highlight the part as it's spoken; labels detach into drag tiles.
- **Wow:** Your own coffee machine redraws itself in hairlines while a voice names each part as it glows.
- **Side challenges:** Gradium, Gemini, ClickHouse, Vonage (teacher view), Tavily (facts), Aikido.
- **Risk:** Reference-image drawings are the slowest kind; labels are best effort.

## 2. Draw Duel (seed b)
- **Pitch:** Reverse Pictionary: F13 draws a secret word stroke by stroke; shout the answer first.
- **User / pain:** Party game; weak real problem (icebreakers, classroom energiser).
- **Vector-only mechanic:** Path-by-path reveal: you can only score with fewer strokes shown. Map mode: countries fade in one by one.
- **Wow:** The room yelling at a half-drawn Trabant.
- **Side challenges:** Gradium STT, Gemini judging, ClickHouse leaderboard, Vonage host gate.
- **Risk:** Multiplayer sync; the path order in the SVG may not be "drawing order".

## 3. Talking Whiteboard Tutor (seed c)
- **Pitch:** Ask by voice; get the right diagram, chart or map, narrated with synced highlights, then a quiz on it.
- **User / pain:** A student cramming biology the night before an exam.
- **Vector-only mechanic:** Narration highlights each labelled part; quiz hides labels on the same SVG.
- **Wow:** "How does the heart pump blood?" → the heart draws itself while the voice points.
- **Side challenges:** all six (Tavily fits best here).
- **Risk:** Longest latency chain (Gemini → Tavily → F13 → Gemini → TTS); generic "AI tutor" vibe judges have seen.

## 4. Story Forge (seed d)
- **Pitch:** A child tells a story aloud; each sentence becomes an animated scene; it ends as a printable colouring book.
- **User / pain:** Parents at bedtime; early literacy.
- **Vector-only mechanic:** Fills stripped from the SVG → colouring pages; scenes animate.
- **Wow:** The printed colouring book of the story you just told.
- **Side challenges:** Gradium, Gemini, Tavily (weak).
- **Risk:** One slow drawing per sentence kills the flow.

## 5. Snap & Say — **recommended** (a + b, beats both)
- **Pitch:** Snap anything around you. It draws itself in hairlines, a voice names every part in German, then the labels fall off and you win them back by **saying them, with the right der / die / das**.
- **User / pain:** *Amira, four months in Berlin at A1: she can point at the thing in the Baumarkt but can't name it, let alone say der, die or das.*
- **Vector-only mechanic:** The SVG *is* the board.
  - stroke draw-on reveal (guess the object before it's finished, fewer strokes = more points)
  - each `<text>` label is bound to its leader line and part
  - labels drop into a tile tray; a correct spoken answer flies the tile back along its leader line
  - the named part glows yellow in sync with the narrator's words
  - one tap swaps every label in place to Amira's own language (Arabic, right-to-left) and back
  - the `photo: true` cross-fade answers "is this real?"
  - your flat's words as printable sticker sheets (cut lines from the vector shapes)
- **Wow (10 s):** Hold up a judge's headphones. Snap. While it draws, the narrator guesses the object ("Ooh … ein Kopfhörer?"). Then it draws itself stroke by stroke, each part glows as it's named ("der Bügel … die Ohrmuschel"), and then **all the labels drop off like leaves**.
- **Side challenges:**
  - Gradium: narrator plus spoken answers
  - Gemini: names the photo, adds the article F13's labels don't carry, lenient judging, translations
  - ClickHouse: leaderboard plus "most-confused articles" heatmap
  - Vonage: teacher dashboard behind 2FA
  - Tavily: a cited "Wusstest du?" fact per object
  - Aikido
- **Risk:** Photo-to-drawing latency. Mitigations:
  - make the wait a mini-game (guess the object's article while it draws)
  - prefetched curated rounds
  - DEMO_MODE cache

## 6. Data Duel
- **Pitch:** Tavily fetches a real statistic; F13 draws the chart with the bars collapsed; drag them to your guess, then watch the truth animate in.
- **User / pain:** People misjudge numbers in the news; numeracy and misinformation.
- **Vector-only mechanic:** Manipulate the chart's `<rect>` heights; morph to the true values.
- **Wow:** "You thought Germany emits more than India?" (the bars snap).
- **Side challenges:** Tavily (core), Gemini, ClickHouse.
- **Risk:** Mapping chart rects to their values reliably.

## 7. Map Fog
- **Pitch:** Countries or regions fade in one at a time; name the place first, or tap where Berlin is.
- **User / pain:** Geography literacy in school.
- **Vector-only mechanic:** Per-region path reveal and recolour.
- **Wow:** Europe assembling itself country by country.
- **Side challenges:** Gemini, ClickHouse.
- **Risk:** Map SVGs are the largest; region identity isn't labelled per path.

## 8. Fix-it Lens
- **Pitch:** Snap a broken appliance; ask "where does the filter go?"; that part glows while a voice gives the steps.
- **User / pain:** Renters and older people stuck on a simple repair.
- **Vector-only mechanic:** Label-indexed highlight plus a step-by-step recolour.
- **Wow:** The filter on a photo of the judge's coffee machine lights up.
- **Side challenges:** Gradium, Gemini, Tavily (manuals).
- **Risk:** Real repair steps are hard to get right; less fun.

## 9. Babel Board
- **Pitch:** One drawing, a whole welcome class: each child's phone shows the labels in their own language; when the teacher taps a part, it glows on every phone and is spoken in each language.
- **User / pain:** A Berlin Willkommensklasse teacher with pupils speaking six languages.
- **Vector-only mechanic:** Same geometry, with the `<text>` swapped per device; the highlight syncs across devices.
- **Wow:** One tap and 6 phones light up and speak 6 languages.
- **Side challenges:** Gradium, Gemini, Vonage (teacher), ClickHouse.
- **Risk:** Real-time multi-device sync under deadline.

## 10. Exploded View Puzzle
- **Pitch:** A machine explodes into its labelled parts; reassemble it against the clock.
- **User / pain:** Mechanics apprentices; weak.
- **Vector-only mechanic:** Leader-line endpoints as snap targets; parts as draggable groups.
- **Wow:** A bicycle flying apart and snapping back together.
- **Side challenges:** ClickHouse leaderboard.
- **Risk:** SVG parts aren't semantically grouped.

---

## Team debate (short)
- **Judge:** "Seed a alone is 'Duolingo with pictures'. Seed b alone is a party trick with no problem. #5 has a pain every judge in Berlin has *personally* felt (der/die/das), and the labels physically falling off the drawing is the moment I'd remember."
- **Designer:** The game loop is three beats, each one vector-native:
  1. **Guess** (stroke reveal)
  2. **Learn** (narrated glow)
  3. **Win back** (spoken tiles fly home)
- **Learning science:** Retrieval practice beats re-reading. Speaking the article with the noun is the exact skill learners fail at. Spaced repetition across rounds is a stretch goal.
- **Engineer:** Biggest risk is drawing latency on photos. Mitigations:
  - turn the wait into play with Gemini's fast photo read
  - curated rounds prefetched and cached
  - DEMO_MODE
  - one svg-kit powers all three beats
