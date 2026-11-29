// Asks F13 Espresso (through our own /api/draw) to draw the README architecture flowchart.
// Usage: (dev server running) node scripts/draw-architecture.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const text = `flowchart of how the Strichwort app works, top to bottom:
1. Learner snaps a photo or picks an object on their phone;
2. Next.js server on Vercel (validates, rate-limits, caches, queues at 2 requests per second);
3. in parallel: F13 Espresso draws a labelled SVG, and Gemini 4 Hydrogen names the object;
4. Gemini adds der, die or das and translations to every label; Tavily adds a cited fact;
5. Gradium speaks each part with word timings;
6. Browser svg-kit draws the SVG line by line and lights up each part as it is spoken;
7. The labels fall off and the learner says them back;
8. Gradium speech-to-text, then Gemini judges the answer;
9. ClickHouse stores every answer and API latency;
10. Teacher dashboard behind Vonage two-factor login shows the class's hardest words.`;

const r = await fetch(`${process.env.APP_URL || 'http://localhost:3000'}/api/draw`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ text }),
});
const j = await r.json();
if (!r.ok || !j.svg) throw new Error(`draw failed ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
await mkdir(path.join(ROOT, 'docs'), { recursive: true });
await writeFile(path.join(ROOT, 'docs', 'architecture.svg'), j.svg);
console.log('docs/architecture.svg', Math.round(j.svg.length / 1024), 'KB', j.latencyMs, 'ms', 'texts', (j.svg.match(/<text\b/g) || []).length);
