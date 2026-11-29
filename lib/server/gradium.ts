import 'server-only';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import nodePath from 'node:path';

const path = { join: (...s: string[]) => nodePath.join(/*turbopackIgnore: true*/ ...s) };
import { env, features } from './env';
import { track } from './analytics';

/**
 * Gradium voice.
 * TTS: REST POST /api/speech/tts with only_audio:false streams NDJSON lines of
 *   {type:"audio", audio:<b64 pcm>, start_s, stop_s} and {type:"text", text, start_s, stop_s} (word-level timings).
 * We stitch the PCM into a WAV and map word timings back onto our narration segments, so the client can
 * light up each SVG part exactly when its name is spoken.
 * STT: the browser opens wss://api.gradium.ai/api/speech/asr?token=… with a single-use token minted here.
 */
const API = 'https://api.gradium.ai/api';
// Jule: Gradium flagship German (de-de) voice.
const VOICE = process.env.GRADIUM_VOICE_ID || 'MxhgvuHuUER7qjmL';
const SAMPLE_RATE = 24000;
const MAX_CHARS = 1400; // free plan caps a TTS session at 1,500 characters

export type Narration = { audio: string; segments: { index: number; start: number; end: number }[]; duration: number; voice: string };

const CACHE_DIR = process.env.VERCEL ? '/tmp/strichwort-tts' : path.join(process.cwd(), '.cache', 'tts');
const mem = new Map<string, Narration>();

export function narrationText(segments: string[]): string {
  return segments.map((s) => s.replace(/[<>]/g, '').trim()).join(' <break time="0.3s" /> ');
}

export async function narrate(segmentsIn: string[]): Promise<Narration> {
  if (!features.gradium) throw new Error('Gradium disabled');
  // Respect the per-session character cap: drop trailing segments rather than fail.
  const segments: string[] = [];
  for (const s of segmentsIn) {
    if (narrationText([...segments, s]).length > MAX_CHARS) break;
    segments.push(s);
  }
  const text = narrationText(segments);
  const key = createHash('sha256').update(`${VOICE}|${text}`).digest('hex').slice(0, 32);
  const hit = mem.get(key) ?? (await readFile(path.join(CACHE_DIR, `${key}.json`), 'utf8').then((s) => JSON.parse(s) as Narration).catch(() => null));
  if (hit) return hit;

  const t0 = Date.now();
  let status = 0;
  try {
    const res = await fetch(`${API}/speech/tts`, {
      method: 'POST',
      headers: { 'x-api-key': env.gradiumKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice_id: VOICE, output_format: `pcm_${SAMPLE_RATE}`, only_audio: false, json_config: { rewrite_rules: 'de', padding_bonus: -0.4 } }),
      signal: AbortSignal.timeout(45_000),
      cache: 'no-store',
    });
    status = res.status;
    if (!res.ok || !res.body) throw new Error(`Gradium TTS ${res.status}: ${(await res.text()).slice(0, 160)}`);

    const pcm: Buffer[] = [];
    const words: { text: string; start: number; stop: number }[] = [];
    const decoder = new TextDecoder();
    let buf = '';
    const handle = (line: string) => {
      if (!line.trim()) return;
      const m = JSON.parse(line) as { type: string; audio?: string; text?: string; start_s?: number; stop_s?: number; message?: string };
      if (m.type === 'audio' && m.audio) pcm.push(Buffer.from(m.audio, 'base64'));
      else if (m.type === 'text' && m.text) words.push({ text: m.text, start: m.start_s ?? 0, stop: m.stop_s ?? 0 });
      else if (m.type === 'error') throw new Error(`Gradium TTS error: ${m.message}`);
    };
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        handle(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    }
    handle(buf);

    const audioBytes = Buffer.concat(pcm);
    const duration = audioBytes.length / 2 / SAMPLE_RATE;
    const out: Narration = { audio: `data:audio/wav;base64,${wav(audioBytes).toString('base64')}`, segments: alignSegments(segments, words, duration), duration, voice: VOICE };
    mem.set(key, out);
    if (mem.size > 50) mem.delete(mem.keys().next().value!);
    await mkdir(CACHE_DIR, { recursive: true }).then(() => writeFile(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(out))).catch(() => {});
    return out;
  } finally {
    void track('tts_call', { provider: 'gradium', status, latency_ms: Date.now() - t0, chars: text.length });
  }
}

/** Map word timings onto segments by walking tokens in order. */
function alignSegments(segments: string[], words: { text: string; start: number; stop: number }[], duration: number) {
  const tokenCounts = segments.map((s) => s.split(/\s+/).filter(Boolean).length);
  const segStart: number[] = [];
  const segEnd: number[] = [];
  let seg = 0;
  let used = 0;
  for (const w of words) {
    if (seg >= segments.length) break;
    if (used === 0) segStart[seg] = w.start;
    segEnd[seg] = w.stop;
    used += Math.max(1, w.text.split(/\s+/).filter(Boolean).length);
    while (seg < segments.length && used >= tokenCounts[seg]!) {
      used -= tokenCounts[seg]!;
      seg++;
      if (seg < segments.length && used > 0) segStart[seg] = w.start;
    }
  }
  // Fallback for any segment the timings didn't reach: spread evenly over the remaining audio.
  return segments.map((_, i) => {
    const start = segStart[i] ?? (i / segments.length) * duration;
    const end = segEnd[i] ?? ((i + 1) / segments.length) * duration;
    return { index: i, start, end: Math.max(end, start + 0.2) };
  });
}

function wav(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(SAMPLE_RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Single-use token for one browser WebSocket (STT). Never exposes the API key. */
export async function mintToken(): Promise<{ token: string; expiresAt: string }> {
  if (!features.gradium) throw new Error('Gradium disabled');
  const res = await fetch(`${API}/api-keys/token`, { headers: { 'x-api-key': env.gradiumKey }, signal: AbortSignal.timeout(8000), cache: 'no-store' });
  if (!res.ok) throw new Error(`Gradium token ${res.status}`);
  const j = (await res.json()) as { token: string; expires_at: string };
  return { token: j.token, expiresAt: j.expires_at };
}
