# Strichwort: 3-minute demo script

**Setup, 5 minutes before:**
- **Laptop on the projector:** Chrome, the deployed URL, zoom 100 %, sound on.
- **Phone:**
  - signed in to nothing
  - the deployed URL open on the home screen
  - in your hand, for the 2FA SMS
- **On the table:** one **backpack** with a plain wall behind it (backup objects: over-ear headphones, a kettle).
- **Check `/api/health?probe=1`:**
  - `"f13":"ok"` → go
  - anything else → set `DEMO_MODE=true` on Vercel and redeploy (≈1 min)
- **Pre-open `/host`** in a second tab. On stage you can use demo code **1234** (instant), or let a judge pick "Use my phone" to get a real Vonage SMS on their own phone.

| Time | Say | Do | Fallback if it fails |
|---|---|---|---|
| **0:00 – 0:20** | "This is Amira. She's lived in Berlin for four months. In the Baumarkt she can point at the thing, but she can't name it, let alone say *der*, *die* or *das*. Every newcomer here knows this." | Home screen on the projector. | None needed. |
| **0:20 – 0:40** | "F13's model draws in vectors, so we made the drawing the game board. Watch it draw itself. Shout when you know what it is." | Click **Runde 5** (the espresso machine; a nod to *Espresso*). Click **die Espressomaschine** at ~40 %. | Curated round: static files, no API needed. |
| **0:40 – 1:00** | "Now a German voice names each part, and that exact part lights up as it's said. This isn't an image: every label is a real text node tied to its shape." | Let 3–4 parts narrate. Tap the **عربي** chip: labels flip to Arabic in place. Tap **DE** back. Drag the **Drawing ↔ Photo** slider. | No sound → captions still step through; say the words yourself. |
| **1:00 – 1:25** | "Ready? …" **(the whoa)** "The labels fell off. Now win them back. And the article counts." | Click **Let the labels fall ↓**. Hold the mic and say **"das Abtropfgitter"** (or whichever part glows). Tile flies home. Get one wrong on purpose: **"die Abtropfgitter"** → "Right word, wrong article". | Mic or STT fails → tap the word, then **das**. Same result. |
| **1:25 – 2:00** | "Now Amira's own stuff. I'll snap this backpack." *(while it draws)* "Gemini already recognised it, so while F13 draws, you play: der, die or das Rucksack?" | Phone: **Snap something** → photograph the backpack. Ask the room; tap **der**. When the drawing lands, the narrator names its parts. | F13 slow (>45 s): keep talking about svg-kit. F13 down: the app auto-plays our pre-drawn backpack ("here's der Rucksack we drew earlier"). |
| **2:00 – 2:40** | "Teachers in a Willkommensklasse see what the class struggles with. That view is locked with two-step login." | Second tab `/host`: demo code 1234 (or a judge's own phone via 'Use my phone') → dashboard. Point at **most-missed words**, the **der/die/das confusion matrix** and **F13 p50/p95** (all live from ClickHouse). Click **Let F13 draw this chart**. | SMS slow → **Call me instead** (voice), or use demo code 1234. Vonage down → show the pre-recorded clip. ClickHouse down → "class data unavailable", say what it shows. |
| **2:40 – 3:00** | "A PNG generator can't do any of this. You can't draw a PNG line by line, light up its parts, re-label it in Arabic or knock its labels off. Every SVG from F13 is a live object. Strichwort: snap it, hear it, say it." | Back to the home screen. | n/a |

## Exact inputs

- **Curated round:** *Runde 5*, the espresso machine (`public/rounds/espresso-machine.*`).
- **Spoken answers that work:** "das Abtropfgitter", "die Displayblende", "die Seitenwand", "das Display". Say whatever part is glowing; the judge accepts accents and small slips, but not a wrong article.
- **Snap:** a backpack on a plain background, photographed straight on, filling most of the frame.
- **Teacher view:** demo code **1234** (instant) · "Use my phone" for a real SMS to any phone · or the teacher password (`HOST_PASSWORD`) with the code sent to `TEST_PHONE`.

## Backup video

`docs/demo-backup.mp4`: a full run recorded during the freeze. Play it if the venue Wi-Fi dies.
