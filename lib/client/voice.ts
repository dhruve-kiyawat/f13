'use client';
/**
 * Voice in the browser.
 * - listen(): Gradium STT over WebSocket with a single-use token from /api/voice/token (key never reaches the page).
 *   24 kHz PCM16 mono, base64 JSON chunks; semantic VAD ("step" messages) auto-ends the turn.
 *   Falls back to the browser's SpeechRecognition (de-DE) if Gradium is unavailable.
 * - playNarration(): plays narration audio and reports which segment is being spoken (Gradium word timings).
 */

export type Listener = { stop: () => Promise<string>; cancel: () => void; onPartial?: (t: string) => void };

function pcm16Base64(f32: Float32Array): string {
  const pcm = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]!));
    pcm[i] = s < 0 ? s * 32768 : s * 32767;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

type ListenOpts = { onPartial?: (t: string) => void; onAutoEnd?: () => void; language?: string; keywords?: string[] };

export async function listen(opts: ListenOpts = {}): Promise<Listener> {
  try {
    return await listenGradium(opts);
  } catch (e) {
    // Permission denied: the browser fallback would be blocked too, so surface it.
    if ((e as Error).name === 'NotAllowedError' || (e as Error).name === 'NotFoundError') throw e;
    console.warn('[voice] Gradium STT unavailable, using browser recognition', e);
    return listenBrowser(opts);
  }
}

/** Ask for the mic once, up front (e.g. on the first mic tap), so the permission prompt never races a token. */
export async function micStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
}

/** Gradium STT config; keywords boost the words we expect on screen (no spaces allowed per word). */
function sttConfig(opts: ListenOpts) {
  const words = [...new Set((opts.keywords ?? []).flatMap((k) => k.split(/[\s/]+/)).map((w) => w.replace(/[^\p{L}\p{N}-]/gu, '')).filter((w) => w.length > 1))].slice(0, 200);
  return { language: opts.language ?? 'de', ...(words.length ? { keywords: { words, boost: 3 } } : {}) };
}

async function listenGradium(opts: ListenOpts): Promise<Listener> {
  // 1) Mic first: the permission prompt can take seconds, and Gradium tokens live only ~4 s.
  const stream = await micStream();
  let ws: WebSocket;
  try {
    // 2) Then a fresh single-use token, 3) used immediately.
    const tokRes = await fetch('/api/voice/token', { method: 'POST' });
    if (!tokRes.ok) throw new Error(`token ${tokRes.status}`);
    const { token } = (await tokRes.json()) as { token: string };
    const url = new URL('wss://api.gradium.ai/api/speech/asr');
    url.searchParams.set('token', token);
    ws = new WebSocket(url);
    // 4) Only count as started once Gradium says "ready" (auth + setup accepted).
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('stt ready timeout')), 4000);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'setup', model_name: 'default', input_format: 'pcm', json_config: sttConfig(opts) }));
      ws.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data)) as { type: string; message?: string };
        if (m.type === 'ready') {
          clearTimeout(t);
          resolve();
        } else if (m.type === 'error') {
          clearTimeout(t);
          reject(new Error(`stt ${m.message ?? 'error'}`));
        }
      };
      ws.onerror = () => {
        clearTimeout(t);
        reject(new Error('ws error'));
      };
      ws.onclose = () => {
        clearTimeout(t);
        reject(new Error('ws closed'));
      };
    });
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
  const ctx = new AudioContext({ sampleRate: 24000 });
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  let transcript = '';
  let spoke = false;
  let quietSteps = 0;
  let firstSpeechAt = 0;
  let flushed: (() => void) | null = null;
  let closed = false;
  ws.onclose = () => flushed?.();
  ws.onerror = () => flushed?.();

  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data)) as { type: string; text?: string; vad?: { inactivity_prob: number }[] };
    if (m.type === 'text' && m.text) {
      transcript = `${transcript} ${m.text}`.trim();
      if (!spoke) firstSpeechAt = Date.now();
      spoke = true;
      opts.onPartial?.(transcript);
    } else if ((m.type === 'step' || m.type === 'vad') && m.vad && spoke) {
      const p = m.vad[2]?.inactivity_prob ?? m.vad.at(-1)?.inactivity_prob ?? 0;
      // Patient end-of-turn: ~1 s of confident silence, never within 1.5 s of the first word (stutters, pauses).
      quietSteps = p > 0.8 ? quietSteps + 1 : 0;
      if (quietSteps >= 12 && Date.now() - firstSpeechAt > 1500) opts.onAutoEnd?.();
    } else if (m.type === 'flushed') flushed?.();
    else if (m.type === 'error') console.warn('[voice] stt error', m);
  };

  proc.onaudioprocess = (e) => {
    if (ws.readyState === WebSocket.OPEN && !closed) ws.send(JSON.stringify({ type: 'audio', audio: pcm16Base64(e.inputBuffer.getChannelData(0)) }));
  };
  source.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);

  const teardown = () => {
    if (closed) return;
    closed = true;
    proc.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };
  return {
    async stop() {
      if (ws.readyState === WebSocket.OPEN) {
        await new Promise<void>((resolve) => {
          flushed = resolve;
          ws.send(JSON.stringify({ type: 'flush', flush_id: 1 }));
          setTimeout(resolve, 1500);
        });
        ws.send(JSON.stringify({ type: 'end_of_stream' }));
      }
      teardown();
      setTimeout(() => ws.close(), 300);
      return transcript;
    },
    cancel() {
      teardown();
      ws.close();
    },
  };
}

type SR = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: ((e: unknown) => void) | null };

function listenBrowser(opts: ListenOpts): Listener {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) throw new Error('No speech recognition available');
  const rec = new Ctor();
  rec.lang = opts.language === 'en' ? 'en-US' : 'de-DE';
  rec.interimResults = true;
  rec.continuous = false;
  let transcript = '';
  let ended: (() => void) | null = null;
  rec.onresult = (e) => {
    transcript = Array.from(e.results)
      .map((r) => r[0]?.transcript ?? '')
      .join(' ')
      .trim();
    opts.onPartial?.(transcript);
  };
  rec.onend = () => {
    ended?.();
    opts.onAutoEnd?.();
  };
  rec.onerror = () => ended?.();
  rec.start();
  return {
    stop: () =>
      new Promise((resolve) => {
        ended = () => resolve(transcript);
        rec.stop();
        setTimeout(() => resolve(transcript), 1500);
      }),
    cancel: () => rec.abort(),
  };
}

/* ------------------------------------------------------------------ narration */

export type Segment = { index: number; start: number; end: number };
export type NarrationHandle = { stop(): void; done: Promise<void> };

let current: HTMLAudioElement | null = null;

export function playNarration(src: string, segments: Segment[], onSegment: (i: number | null) => void, from = 0): NarrationHandle {
  current?.pause();
  const audio = new Audio(src);
  current = audio;
  let raf = 0;
  let last = -2;
  let stopped = false;
  const done = new Promise<void>((resolve) => {
    const finish = () => {
      cancelAnimationFrame(raf);
      if (!stopped) onSegment(null);
      resolve();
    };
    audio.onended = finish;
    audio.onerror = finish;
    const tick = () => {
      const t = audio.currentTime;
      const seg = segments.find((s) => t >= s.start - 0.05 && t < s.end + 0.25);
      const i = seg ? seg.index : -1;
      if (i !== last) {
        last = i;
        onSegment(i >= 0 ? i : null);
      }
      if (!audio.paused || audio.currentTime === 0) raf = requestAnimationFrame(tick);
    };
    audio.currentTime = from;
    audio
      .play()
      .then(() => (raf = requestAnimationFrame(tick)))
      .catch(finish);
  });
  return {
    stop() {
      stopped = true;
      audio.pause();
      cancelAnimationFrame(raf);
      onSegment(null);
    },
    done,
  };
}

/** Play one segment only (tap a part to hear its name again). */
export function playSegment(src: string, seg: Segment) {
  current?.pause();
  const a = new Audio(src);
  current = a;
  a.currentTime = Math.max(0, seg.start - 0.05);
  void a.play().catch(() => {});
  const stopAt = seg.end + 0.25;
  const iv = setInterval(() => {
    if (a.currentTime >= stopAt || a.paused) {
      a.pause();
      clearInterval(iv);
    }
  }, 40);
}
