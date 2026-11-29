'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as kit from '@/lib/svg-kit';
import { listen, playNarration, playSegment, type Listener, type NarrationHandle, type Segment } from '@/lib/client/voice';
import { sfx } from '@/lib/client/sfx';
import { prepareImage } from '@/lib/client/image';
import { fetchAsset, postApi, type ApiPath } from '@/lib/client/assets';
import './game.css';

/* ------------------------------------------------------------------ types */
type Round = { slug: string; kind: string; word: string | null; text: string; language: string; svg: string; photo: string | null };
type Article = 'der' | 'die' | 'das' | '';
type VocabItem = { label: string; display: string; article: Article; noun: string; en: string; tr: Record<string, string> };
type Vocab = { object: { display: string; article: Article; noun: string; en: string }; intro: string; items: VocabItem[] };
/** labels[k-1] is the part spoken in segment k (segment 0 = intro). */
type Narr = { audio: string; segments: Segment[]; duration: number; labels: string[] };
const NARRATE_MAX = 8;
type Identified = { display: string; article: Article; noun: string; en: string; request: string; drawable: boolean; tease: string; distractors: string[] };
type Source = { svg: string; photo: string | null; object: string; word: string | null; slug: string; live: boolean };
type Phase = 'home' | 'say' | 'snap' | 'guess' | 'learn' | 'winback' | 'done';
type Target = { part: kit.Part; item: VocabItem; tries: number; done: boolean; ok: boolean };
type MicState = 'idle' | 'starting' | 'listening' | 'busy';

const HELP = [
  { code: 'en', label: 'EN' },
  { code: 'ar', label: 'عربي', rtl: true },
  { code: 'uk', label: 'УКР' },
  { code: 'tr', label: 'TR' },
  { code: 'fa', label: 'فارسی', rtl: true },
] as const;
const MAX_TARGETS = 6;

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[\s­\-‐]/g, '');
const shuffle = <T,>(a: T[]) => a.map((v) => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map(([, v]) => v);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postJson<T>(url: ApiPath, body: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const r = await postApi(url, body);
  const data = (await r.json().catch(() => ({}))) as T;
  return { ok: r.ok, status: r.status, data };
}
function event(name: string, props: Record<string, unknown>) {
  void fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, props }), keepalive: true }).catch(() => {});
}

/* ------------------------------------------------------------------ component */
export default function Game() {
  const [rounds, setRounds] = useState<Round[]>([]);
  const [phase, setPhase] = useState<Phase>('home');
  const [src, setSrc] = useState<Source | null>(null);
  const [vocab, setVocab] = useState<Vocab | null>(null);
  const [narr, setNarr] = useState<Narr | null>(null);
  const [score, setScore] = useState(0);
  const [bump, setBump] = useState(0);
  const [caption, setCaption] = useState<{ kicker: string; main: React.ReactNode; sub?: string; help?: string }>({ kicker: '', main: '' });
  const [choices, setChoices] = useState<{ text: string; state: '' | 'wrong' | 'right' }[]>([]);
  const [drawPct, setDrawPct] = useState(0);
  const [helpLang, setHelpLang] = useState<string | null>(null);
  const [mix, setMix] = useState(0);
  const [narrDone, setNarrDone] = useState(false);
  const [targets, setTargets] = useState<Target[]>([]);
  const [ti, setTi] = useState(0);
  const [selTile, setSelTile] = useState<string | null>(null);
  const [mic, setMic] = useState<MicState>('idle');
  const [heard, setHeard] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [snap, setSnap] = useState<{ photo: string; id: Identified | null; status: string; startedAt: number; err: string | null; articleGuess: Article | null }>({
    photo: '',
    id: null,
    status: '',
    startedAt: 0,
    err: null,
    articleGuess: null,
  });
  const [now, setNow] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [player, setPlayer] = useState('Gast');

  const boardEl = useRef<HTMLDivElement>(null);
  const board = useRef<kit.Board | null>(null);
  const drawCtl = useRef<kit.DrawController | null>(null);
  const narrH = useRef<NarrationHandle | null>(null);
  const listener = useRef<Listener | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const roundIdx = useRef(-1);
  const roundStart = useRef(0);
  const micRef = useRef<MicState>('idle');
  const setMicState = (m: MicState) => {
    micRef.current = m;
    setMic(m);
  };
  const downAt = useRef(0);
  const micTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest values for callbacks that outlive a render (VAD auto-end, timers).
  const phaseRef = useRef<Phase>('home');
  const srcRef = useRef<Source | null>(null);
  const choicesRef = useRef<{ text: string; state: '' | 'wrong' | 'right' }[]>([]);
  phaseRef.current = phase;
  srcRef.current = src;
  choicesRef.current = choices;
  const flow = useRef(0); // bumps on every new action; late async results from older actions are dropped
  const tgtRef = useRef<Target[]>([]);
  const tiRef = useRef(0);
  const resolving = useRef(false);
  const prefetched = useRef(new Map<string, Promise<{ svg: string; vocab: Vocab | null; narr: Narr | null }>>());

  const scoreRef = useRef(0);
  const [fact, setFact] = useState<{ de: string; en: string; source: { title: string; url: string } | null } | null>(null);
  const [leaders, setLeaders] = useState<{ player: string; best: number; words: number }[] | null>(null);
  const [demo, setDemo] = useState(false);
  const addScore = useCallback((n: number) => {
    scoreRef.current = Math.max(0, scoreRef.current + n);
    setScore(scoreRef.current);
    setBump((b) => b + 1);
  }, []);
  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    fetch('/rounds/index.json')
      .then((r) => r.json())
      .then((rs: Round[]) => setRounds(rs.filter((r) => r.kind === 'drawing')))
      .catch(() => setRounds([]));
    try {
      const p = localStorage.getItem('sw-player');
      if (p) setPlayer(p);
      else {
        const n = `Gast-${Math.floor(100 + Math.random() * 900)}`;
        localStorage.setItem('sw-player', n);
        setPlayer(n);
      }
    } catch {
      /* private mode */
    }
    fetch('/api/health')
      .then((r) => r.json())
      .then((h: { demoMode?: boolean }) => setDemo(!!h.demoMode))
      .catch(() => {});
  }, []);

  const renamePlayer = (name: string) => {
    const clean = name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 20);
    if (!clean) return;
    setPlayer(clean);
    try {
      localStorage.setItem('sw-player', clean);
    } catch {
      /* private mode */
    }
  };

  /* ---------- static round assets (curated rounds ship vocab + narration; prefetch N+1) ---------- */
  const loadRoundAssets = useCallback((r: Round) => {
    let p = prefetched.current.get(r.slug);
    if (!p) {
      p = (async () => {
        const [svg, vocab, narr] = await Promise.all([
          fetchAsset(r.svg).then((x) => x.text()),
          fetchAsset(`/rounds/${r.slug}.vocab.json`).then((x) => (x.ok ? (x.json() as Promise<Vocab>) : null)).catch(() => null),
          fetchAsset(`/rounds/${r.slug}.narration.json`).then((x) => (x.ok ? (x.json() as Promise<Narr>) : null)).catch(() => null),
        ]);
        if (narr?.audio) void fetchAsset(narr.audio).catch(() => {}); // warm audio cache
        return { svg, vocab, narr };
      })();
      prefetched.current.set(r.slug, p);
    }
    return p;
  }, []);

  const stopAll = () => {
    narrH.current?.stop();
    narrH.current = null;
    drawCtl.current?.cancel();
    drawCtl.current = null;
    listener.current?.cancel();
    listener.current = null;
    if (micTimer.current) clearTimeout(micTimer.current);
    setMicState('idle');
  };

  const resetRoundState = () => {
    setHelpLang(null);
    setMix(0);
    setNarrDone(false);
    setTargets([]);
    setTi(0);
    setSelTile(null);
    setHeard('');
    setFeedback(null);
    setChoices([]);
    setDrawPct(0);
    setFact(null);
    setLeaders(null);
  };

  /* ---------- curated round ---------- */
  const playRound = useCallback(
    async (idx?: number, opts: { skipGuess?: boolean } = {}) => {
      if (!rounds.length) return;
      flow.current++;
      sfx.unlock();
      stopAll();
      resetRoundState();
      // Continue where this browser left off; a first visit starts at a random round (not always the backpack).
      if (roundIdx.current < 0) {
        let last = Math.floor(Math.random() * rounds.length) - 1;
        try {
          const s = Number(localStorage.getItem('sw-last-round'));
          if (localStorage.getItem('sw-last-round') !== null && Number.isInteger(s)) last = s;
        } catch {
          /* private mode */
        }
        roundIdx.current = last;
      }
      const i = idx ?? (roundIdx.current + 1 + rounds.length) % rounds.length;
      roundIdx.current = i;
      try {
        localStorage.setItem('sw-last-round', String(i));
      } catch {
        /* private mode */
      }
      const r = rounds[i]!;
      const assets = await loadRoundAssets(r);
      setSrc({ svg: assets.svg, photo: r.photo, object: r.text, word: r.word, slug: r.slug, live: false });
      setVocab(assets.vocab);
      setNarr(assets.narr);
      const others = shuffle(rounds.filter((x) => x.slug !== r.slug && x.word).map((x) => x.word!)).slice(0, 2);
      setChoices(shuffle([r.word ?? r.text, ...others]).map((text) => ({ text, state: '' })));
      setCaption({ kicker: 'Beat 1 · Guess', main: 'Was ist das?', sub: 'Name it before it’s finished. Fewer lines, more points.' });
      roundStart.current = Date.now();
      event('round_start', { round: r.slug, mode: opts.skipGuess ? 'fallback' : 'curated', player });
      setPhase(opts.skipGuess ? 'learn' : 'guess');
      // Prefetch round N+1 while this one is played.
      void loadRoundAssets(rounds[(i + 1) % rounds.length]!);
    },
    [rounds, loadRoundAssets, player],
  );

  /** Demo shortcut: /?demo=espresso-machine (or ?demo=1) jumps straight into a known round for recordings and stage. */
  const demoStarted = useRef(false);
  useEffect(() => {
    if (demoStarted.current || !rounds.length) return;
    const want = new URLSearchParams(location.search).get('demo');
    if (!want) return;
    demoStarted.current = true;
    const slug = /^[a-z0-9-]{1,40}$/.test(want) && want !== '1' ? want : 'espresso-machine';
    const i = rounds.findIndex((r) => r.slug === slug);
    void playRound(i >= 0 ? i : 0);
  }, [rounds, playRound]);

  /* ---------- mount the board whenever a new source arrives ---------- */
  useEffect(() => {
    if (!src || !boardEl.current || (phase !== 'guess' && phase !== 'learn')) return;
    if (board.current && board.current.svg.isConnected && board.current.svg.parentElement === boardEl.current && boardEl.current.dataset.slug === src.slug) return;
    boardEl.current.dataset.slug = src.slug;
    const b = kit.mount(boardEl.current, src.svg);
    board.current = b;
    if (src.photo) kit.attachPhoto(b, src.photo);
    kit.hideLabels(b, b.parts, true);
    const slow = phase === 'guess';
    const ctl = kit.drawOn(b, { total: slow ? 14000 : 4500, fillAtEnd: slow, onStep: (k, n) => setDrawPct(Math.round(((k + 1) / n) * 100)) });
    drawCtl.current = ctl;
    void ctl.done.then(() => {
      setDrawPct(100);
      if (!slow) void beginLearn();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, phase]);

  /* ---------- Beat 1: guess ---------- */
  const answerGuess = (text: string) => {
    if (!src) return;
    const correct = text === (src.word ?? src.object);
    if (!correct) {
      sfx.wrong();
      setChoices((cs) => cs.map((c) => (c.text === text ? { ...c, state: 'wrong' } : c)));
      addScore(-10);
      return;
    }
    const prog = drawCtl.current?.progress() ?? 1;
    const pts = 50 + Math.round(150 * (1 - prog));
    sfx.correct();
    addScore(pts);
    setChoices((cs) => cs.map((c) => (c.text === text ? { ...c, state: 'right' } : c)));
    flash(`+${pts} · guessed at ${Math.round(prog * 100)}% drawn`);
    drawCtl.current?.finishNow();
    setTimeout(() => void beginLearn(), 700);
  };

  /* ---------- Beat 2: learn (narrated, synced highlights) ---------- */
  const itemFor = useCallback(
    (p: kit.Part, idx: number): VocabItem | null => {
      if (!vocab) return null;
      return vocab.items.find((it) => norm(it.label) === norm(p.name)) ?? vocab.items[idx] ?? null;
    },
    [vocab],
  );

  const ensureVocab = async (b: kit.Board, object: string): Promise<Vocab | null> => {
    if (vocab) return vocab;
    const labels = b.parts.map((p) => p.name).filter(Boolean).slice(0, 40);
    if (!labels.length) return null;
    setCaption({ kicker: 'Beat 2 · Learn', main: <span className="dots">Naming the parts</span>, sub: 'Gemini is adding der, die or das to every label.' });
    const r = await postJson<Vocab>('/api/vocab', { object, labels });
    if (r.ok && r.data.items) {
      setVocab(r.data);
      return r.data;
    }
    return null;
  };

  const ensureNarr = async (v: Vocab): Promise<Narr | null> => {
    if (narr) return narr;
    const spoken = v.items.filter((i) => i.article).slice(0, NARRATE_MAX);
    const r = await postJson<Narr>('/api/tts', { segments: [v.intro, ...spoken.map((i) => i.display)] });
    if (r.ok && r.data.audio) {
      const n = { ...r.data, labels: spoken.map((i) => i.label) };
      setNarr(n);
      return n;
    }
    return null;
  };

  const beginLearn = async () => {
    const b = board.current;
    if (!b || !src) return;
    setPhase('learn');
    setNarrDone(false);
    const v = await ensureVocab(b, src.object);
    const objectWord = v?.object.display ?? src.word ?? src.object;
    // Tavily-grounded "Wusstest du?" (cited), fetched in the background; absent if the flag/key is off.
    void postJson<{ enabled?: boolean; de?: string; en?: string; source?: { title: string; url: string } | null }>('/api/facts', { object: (v?.object.en || src.object).slice(0, 80) }).then((r) => {
      if (r.ok && r.data.enabled && r.data.de && board.current === b) setFact({ de: r.data.de, en: r.data.en ?? '', source: r.data.source ?? null });
    });
    setCaption({ kicker: 'Beat 2 · Learn', main: objectWord, sub: v?.object.en });
    if (v) {
      b.parts.forEach((p, i) => {
        const it = v.items.find((x) => norm(x.label) === norm(p.name)) ?? v.items[i];
        if (it?.article) kit.setLabelText(p, it.display);
      });
    }
    kit.showLabels(b);
    const n = v ? await ensureNarr(v) : null;
    const itemOf = (p: kit.Part, i: number) => (v ? (v.items.find((x) => norm(x.label) === norm(p.name)) ?? v.items[i] ?? null) : null);
    const spokenLabels = n?.labels ?? (v ? v.items.filter((i) => i.article).slice(0, NARRATE_MAX).map((i) => i.label) : b.parts.slice(0, NARRATE_MAX).map((p) => p.name));
    const onSeg = (k: number | null) => {
      if (k === null) return kit.highlight(b, null);
      if (k === 0) {
        kit.highlight(b, null);
        return setCaption({ kicker: 'Beat 2 · Learn', main: objectWord, sub: v?.intro });
      }
      const part = partByLabel(b, spokenLabels[k - 1]);
      if (!part) return;
      kit.highlight(b, part);
      const it = itemOf(part, b.parts.indexOf(part));
      setCaption({ kicker: `Part ${k} of ${spokenLabels.length}`, main: articleNode(it?.display ?? part.name, it?.article ?? ''), sub: it?.en });
    };
    if (n) {
      narrH.current = playNarration(n.audio, n.segments, onSeg);
      await narrH.current.done;
    } else {
      // No voice available: step through the parts visually.
      for (let k = 0; k <= spokenLabels.length; k++) {
        if (board.current !== b) return;
        onSeg(k);
        await sleep(k === 0 ? 1600 : 1100);
      }
      onSeg(null);
    }
    if (board.current !== b) return;
    setNarrDone(true);
    setCaption({ kicker: 'Beat 2 · Learn', main: objectWord, sub: 'Tap any part to hear it again. Ready? Let the labels fall.' });
  };

  const tapBoard = (e: React.MouseEvent) => {
    const b = board.current;
    if (!b) return;
    const p = kit.partAt(b, e.target);
    if (!p) return;
    const idx = b.parts.indexOf(p);
    const it = itemFor(p, idx);
    if (phase === 'learn') {
      kit.highlight(b, p);
      setCaption({ kicker: 'Learn', main: articleNode(it?.display ?? p.name, it?.article ?? ''), sub: it?.en, help: helpLang ? it?.tr?.[helpLang] : undefined });
      const k = narr ? narr.labels.findIndex((l) => norm(l) === norm(p.name)) : -1;
      if (narr && k >= 0 && narr.segments[k + 1]) playSegment(narr.audio, narr.segments[k + 1]!);
    }
  };

  const setHelp = (code: string | null) => {
    const b = board.current;
    if (!b) return;
    setHelpLang(code);
    const rtl = HELP.find((h) => h.code === code && 'rtl' in h);
    b.parts.forEach((p, i) => {
      const it = itemFor(p, i);
      if (code && it?.tr?.[code]) kit.setLabelText(p, it.tr[code]!, rtl ? 'rtl' : 'ltr');
      else if (it?.article) kit.setLabelText(p, it.display);
      else kit.resetLabelText(p);
    });
    if (code) event('help_language', { lang: code, round: src?.slug ?? '' });
  };

  /* ---------- Beat 3: win back ---------- */
  const startWinback = async () => {
    const b = board.current;
    if (!b || !vocab) return;
    narrH.current?.stop();
    setHelp(null);
    kit.highlight(b, null);
    const ts: Target[] = [];
    b.parts.forEach((p, i) => {
      const it = itemFor(p, i);
      if (it && it.article && p.components.length) ts.push({ part: p, item: it, tries: 0, done: false, ok: false });
    });
    // Quiz what was just taught first (the narrated parts), then top up from the rest.
    const taught = narr ? ts.filter((t) => narr.labels.some((l) => norm(l) === norm(t.part.name))) : [];
    // Demo mode (?demo=…): fixed order (as narrated) so stage runs and recordings are repeatable.
    const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');
    const mix = <T,>(a: T[]) => (demo ? a : shuffle(a));
    const chosen = [...mix(taught), ...mix(ts.filter((t) => !taught.includes(t)))].slice(0, MAX_TARGETS);
    if (chosen.length === 0) {
      // Nothing quizzable (e.g. a diagram): never a dead end, go straight to the results screen.
      flash('This picture has no parts to win back. Try a real object next!');
      tgtRef.current = [];
      setTargets([]);
      return void finishRound([]);
    }
    b.parts.forEach((p, i) => sfx.drop(i % 8));
    setCaption({ kicker: 'Beat 3 · Win them back', main: 'Oops.', sub: 'The labels fell off.' });
    await kit.dropLabels(b);
    // Keep the labels we're not quizzing visible, so the board stays readable.
    kit.showLabels(b, b.parts.filter((p) => !chosen.some((t) => t.part === p)), 0);
    tgtRef.current = chosen;
    tiRef.current = 0;
    setTargets(chosen);
    setTi(0);
    setPhase('winback');
    focusTarget(chosen, 0);
  };

  const focusTarget = (ts: Target[], k: number) => {
    const b = board.current;
    const t = ts[k];
    if (!b || !t) return;
    kit.highlight(b, t.part);
    setSelTile(null);
    setHeard('');
    setCaption({ kicker: `Word ${k + 1} of ${ts.length}`, main: 'Was ist das?', sub: 'Hold the mic and say it with der, die or das. Or tap a word, then its article.' });
  };

  const tiles = useMemo(() => shuffle(targets.map((t) => t.item.noun)), [targets.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolveTarget = async (correctNoun: boolean, correctArticle: boolean, said: string) => {
    const t = tgtRef.current[tiRef.current];
    const b = board.current;
    if (!t || !b || t.done || resolving.current) return;
    resolving.current = true;
    try {
      await resolveInner(t, b, correctNoun, correctArticle, said);
    } finally {
      resolving.current = false;
    }
  };
  const resolveInner = async (t: Target, b: kit.Board, correctNoun: boolean, correctArticle: boolean, said: string) => {
    t.tries++;
    if (correctNoun && correctArticle) {
      sfx.correct();
      const pts = t.tries === 1 ? 100 : 50;
      addScore(pts);
      setFeedback({ text: `Richtig! ${t.item.display} · +${pts}`, good: true });
      await flyTile(t.item.noun, t.part);
      await kit.restoreLabel(b, t.part, t.item.display);
      t.done = true;
      t.ok = true;
      nextTarget();
    } else if (t.tries >= 2) {
      sfx.wrong();
      setFeedback({ text: `It’s “${t.item.display}”. You’ll get it next time.`, good: false });
      await kit.restoreLabel(b, t.part, t.item.display);
      t.done = true;
      await sleep(1100);
      nextTarget();
    } else {
      sfx.wrong();
      setFeedback({
        text: correctNoun ? `Right word, wrong article. ${said ? `(“${said}”)` : ''} Try again!` : 'Not quite. Look at the glowing part and try again.',
        good: false,
      });
    }
  };

  /** Never stuck on a word: reveal it, no points, move on. */
  const skipTarget = async () => {
    const t = tgtRef.current[tiRef.current];
    const b = board.current;
    if (!t || !b || t.done || resolving.current) return;
    resolving.current = true;
    try {
      setFeedback({ text: `It’s “${t.item.display}”.`, good: false });
      event('answer_tap', { round: src?.slug ?? '', target: t.item.label, expected: t.item.display, noun_ok: false, article_ok: false, picked_article: 'skip', player });
      await kit.restoreLabel(b, t.part, t.item.display);
      t.done = true;
      await sleep(700);
      nextTarget();
    } finally {
      resolving.current = false;
    }
  };

  const nextTarget = () => {
    const ts = tgtRef.current;
    setTargets([...ts]);
    const k = ts.findIndex((t) => !t.done);
    if (k < 0) return void finishRound(ts);
    tiRef.current = k;
    setTi(k);
    setTimeout(() => focusTarget(ts, k), 500);
  };

  const finishRound = async (ts: Target[]) => {
    const b = board.current;
    setPhase('done');
    sfx.win();
    if (b) {
      kit.highlight(b, null);
      kit.showLabels(b);
    }
    const right = ts.filter((t) => t.ok).length;
    if (ts.length === 0) setCaption({ kicker: 'Round complete', main: vocab?.object.display ?? src?.word ?? 'Fertig!', sub: 'Snap a real object to play the full game.' });
    else
      setCaption({
        kicker: 'Round complete',
        main: `${right} / ${ts.length} words won back`,
        sub: right === ts.length ? (ts.every((t) => t.tries === 1) ? 'Perfekt! Every article right first time.' : 'All won back!') : 'The ones you missed come back next time.',
      });
    event('round_end', { round: src?.slug ?? '', player, right, total: ts.length, ms: Date.now() - roundStart.current, score: scoreRef.current });
    // ClickHouse leaderboard (after a beat, so this round's async insert is visible).
    setTimeout(() => {
      fetch('/api/leaderboard')
        .then((r) => r.json())
        .then((j: { enabled?: boolean; rows?: { player: string; best: number; words: number }[] }) => j.enabled && setLeaders(j.rows ?? []))
        .catch(() => {});
    }, 1200);
  };

  /** Vector-only: blank every label in place, print drawing + word bank as a worksheet, then restore. */
  const printWorksheet = () => {
    const b = board.current;
    if (!b) return;
    kit.highlight(b, null);
    const restore: (() => void)[] = [];
    b.parts.forEach((p, i) => {
      const it = itemFor(p, i);
      kit.setLabelText(p, `_____ ${'_'.repeat(Math.min(16, Math.max(8, (it?.noun ?? p.name).length)))}`);
      restore.push(() => (it?.article ? kit.setLabelText(p, it.display) : kit.resetLabelText(p)));
    });
    kit.showLabels(b, b.parts, 0);
    document.body.classList.add('printing');
    const done = () => {
      document.body.classList.remove('printing');
      restore.forEach((f) => f());
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    event('round_start', { round: src?.slug ?? '', mode: 'worksheet', player });
    setTimeout(() => window.print(), 50);
  };

  const tapTile = (noun: string) => setSelTile(noun);
  const tapArticle = (a: Article) => {
    const t = tgtRef.current[tiRef.current];
    if (!t || !selTile) return;
    const nounOk = selTile === t.item.noun;
    const artOk = a === t.item.article;
    event('answer_tap', { round: src?.slug ?? '', target: t.item.label, expected: t.item.display, noun_ok: nounOk, article_ok: artOk, picked_article: a, player });
    void resolveTarget(nounOk, artOk, `${a} ${selTile}`);
  };

  /*
   * Mic: tap-to-talk OR hold-to-talk.
   *  - press while idle → start (asks permission the first time; that can take seconds)
   *  - release after a long hold → stop; a quick tap (or releasing while it's still starting) keeps listening
   *  - press again, ~1 s of silence (Gradium semantic VAD), or 12 s → stop and judge
   */
  const micPress = async () => {
    downAt.current = Date.now();
    if (micRef.current === 'listening') return void micFinish();
    if (micRef.current !== 'idle' || busy) return;
    sfx.unlock();
    setHeard('');
    setFeedback(null);
    setMicState('starting');
    try {
      const l = await listen({ onPartial: setHeard, onAutoEnd: () => void micFinish(), language: phaseRef.current === 'say' ? 'any' : 'de', keywords: expectedWords() });
      if ((micRef.current as MicState) !== 'starting') return l.cancel(); // round changed meanwhile
      listener.current = l;
      setMicState('listening');
      micTimer.current = setTimeout(() => void micFinish(), 12_000);
      // Held through the start-up and already released? Stay in tap mode: keep listening.
    } catch (e) {
      setMicState('idle');
      const name = (e as Error).name;
      flash(name === 'NotAllowedError' ? 'Microphone is blocked. Allow it in the address bar, or tap the words instead.' : 'Microphone not available. Tap the words instead.');
    }
  };
  /** Words we expect to hear right now, boosted in Gradium STT. */
  const expectedWords = (): string[] => {
    const ph = phaseRef.current;
    if (ph === 'guess') return choicesRef.current.map((c) => c.text);
    if (ph === 'winback') return ['der', 'die', 'das', ...tgtRef.current.map((t) => t.item.display)];
    return [];
  };
  const micRelease = () => {
    if (micRef.current === 'listening' && Date.now() - downAt.current > 600) void micFinish();
  };
  const micFinish = async () => {
    const l = listener.current;
    if (!l || micRef.current !== 'listening') return;
    listener.current = null;
    if (micTimer.current) clearTimeout(micTimer.current);
    setMicState('busy');
    const text = (await l.stop()).trim();
    setHeard(text);
    setMicState('idle');
    if (!text) return flash('I didn’t catch that. Tap the mic, then speak.');
    const ph = phaseRef.current;
    if (ph === 'guess') return judgeGuess(text);
    if (ph === 'say') return void onSay(text);
    const t = tgtRef.current[tiRef.current];
    if (!t || t.done) return;
    setBusy(true);
    const r = await postJson<{ nounCorrect: boolean; articleCorrect: boolean; feedback: string }>('/api/judge', {
      heard: text,
      target: { label: t.item.label, display: t.item.display },
      candidates: tgtRef.current.map((x) => ({ label: x.item.label, display: x.item.display })),
      round: srcRef.current?.slug ?? '',
      player,
    });
    setBusy(false);
    if (!r.ok) return flash('Judge unavailable. Tap the words instead.');
    void resolveTarget(r.data.nounCorrect, r.data.articleCorrect, text);
  };
  const judgeGuess = (text: string) => {
    const h = norm(text);
    const hit = choicesRef.current.find((c) => {
      const noun = norm(c.text.replace(/^(der|die|das)\s+/i, ''));
      return h.includes(noun) || noun.includes(h);
    });
    if (hit) answerGuess(hit.text);
    else {
      sfx.wrong();
      flash(`Heard “${text}”. Not it. Try again!`);
    }
  };

  /* ---------- snap your own ---------- */
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const my = ++flow.current;
    sfx.unlock();
    stopAll();
    resetRoundState();
    let photo = '';
    try {
      photo = await prepareImage(f);
    } catch (e) {
      return flash((e as Error).message);
    }
    setVocab(null);
    setNarr(null);
    setSrc(null);
    board.current = null;
    setSnap({ photo, id: null, status: 'Tracing your photo', startedAt: Date.now(), err: null, articleGuess: null });
    setCaption({ kicker: 'Snap', main: <span className="dots">Looking</span>, sub: 'Espresso is drawing it. Gemini is naming it.' });
    setPhase('snap');
    roundStart.current = Date.now();
    event('round_start', { round: 'snap', mode: 'snap', player });

    const idP = postJson<Identified>('/api/identify', { image: photo }).then((r) => {
      if (flow.current !== my) return null;
      if (r.ok && r.data.display) {
        setSnap((s) => ({ ...s, id: r.data }));
        setCaption({ kicker: 'While it draws…', main: r.data.tease || `Ist das ${r.data.display}?`, sub: `Quick: der, die or das ${r.data.noun}?` });
        return r.data;
      }
      return null;
    });
    const drawP = postJson<{ svg?: string; photo?: string | null; error?: string; message?: string; suggestions?: string[] }>('/api/draw', {
      image: photo,
      labels: true,
      language: 'de',
      priority: true,
    });
    const [id, d] = await Promise.all([idP, drawP]);
    if (flow.current !== my) return; // user moved on while it drew
    if (!d.ok || !d.data.svg) {
      // F13 down or slow: if Gemini recognised something we've drawn before, play that instead of a dead end.
      const k = id ? matchRound(rounds, id) : -1;
      if (k >= 0 && d.data.error !== 'unsupported_request') {
        flash(`Live drawing is busy, so here’s ${id!.display} we drew earlier.`);
        return void playRound(k, { skipGuess: true });
      }
      const msg =
        d.data.error === 'unsupported_request'
          ? 'Couldn’t draw that. Try one object on a plain background.'
          : d.data.error === 'demo_miss'
            ? 'Demo mode is on: live drawing is paused. Play a ready round!'
            : 'The drawing service is busy. Play a ready round meanwhile?';
      setSnap((s) => ({ ...s, err: msg }));
      setCaption({ kicker: 'Snap', main: 'Hmm.', sub: msg });
      return;
    }
    const object = id?.request ?? 'an everyday object';
    setSrc({ svg: d.data.svg, photo: null, object, word: id?.display ?? null, slug: `snap-${Date.now()}`, live: true });
    setPhase('learn');
  };

  /* ---------- say what to draw: messy speech → Gemini → precise F13 request ---------- */
  const onSay = async (spoken: string) => {
    const text = spoken.trim();
    if (!text) return;
    const my = ++flow.current;
    setBusy(true);
    const s = await postJson<{ ok: boolean; request: string; labels: boolean; kind: string; say: string; display: string; article: Article; noun: string }>('/api/shape', { speech: text });
    setBusy(false);
    if (flow.current !== my) return;
    if (!s.ok || !s.data.ok) {
      sfx.wrong();
      return flash('I couldn’t find something to draw in that. Try “Zeichne einen Toaster”.');
    }
    stopAll();
    resetRoundState();
    setVocab(null);
    setNarr(null);
    setSrc(null);
    board.current = null;
    const id: Identified = { display: s.data.display, article: s.data.article, noun: s.data.noun, en: s.data.request, request: s.data.request, drawable: true, tease: s.data.say, distractors: [] };
    setSnap({ photo: '', id: s.data.article ? id : null, status: '', startedAt: Date.now(), err: null, articleGuess: null });
    setCaption({ kicker: `“${text.slice(0, 60)}”`, main: s.data.say || 'Okay!', sub: s.data.article ? `Quick: der, die or das ${s.data.noun}?` : `Drawing: ${s.data.request}` });
    setPhase('snap');
    roundStart.current = Date.now();
    event('round_start', { round: 'say', mode: 'say', player });
    const d = await postJson<{ svg?: string; error?: string }>('/api/draw', { text: s.data.request, labels: true, language: 'de', priority: true });
    if (flow.current !== my) return;
    if (!d.ok || !d.data.svg) {
      const k = matchRound(rounds, id);
      if (k >= 0 && d.data.error !== 'unsupported_request') {
        flash(`Live drawing is busy, so here’s one we drew earlier.`);
        return void playRound(k, { skipGuess: true });
      }
      setSnap((x) => ({ ...x, err: 'The drawing service is busy. Play a ready round meanwhile?' }));
      return;
    }
    setSrc({ svg: d.data.svg, photo: null, object: s.data.request, word: s.data.display || null, slug: `say-${Date.now()}`, live: true });
    setPhase('learn');
  };

  const guessSnapArticle = (a: Article) => {
    const id = snap.id;
    if (!id || snap.articleGuess) return;
    setSnap((s) => ({ ...s, articleGuess: a }));
    if (a === id.article) {
      sfx.correct();
      addScore(50);
      flash(`+50 · ${id.display}`);
    } else {
      sfx.wrong();
      flash(`It’s ${id.display}`);
    }
  };

  useEffect(() => {
    if (phase !== 'snap') return;
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, [phase]);

  const goHome = () => {
    flow.current++;
    stopAll();
    board.current = null;
    setPhase('home');
  };

  /* ------------------------------------------------------------------ render */
  const t = targets[ti];
  const elapsed = snap.startedAt ? Math.round(((now || Date.now()) - snap.startedAt) / 1000) : 0;

  return (
    <div className="g-app">
      <header className="g-top">
        <button className="g-logo" onClick={goHome} aria-label="Strichwort home">
          <i /> Strichwort
        </button>
        <div className="g-row">
          {demo && (
            <span className="chip" title="Live drawing paused; everything plays from the pre-warmed cache">
              demo mode
            </span>
          )}
          <button
            className="g-kicker btn-ghost"
            style={{ textTransform: 'none', border: 0, background: 'none' }}
            title="Change your leaderboard name"
            onClick={() => {
              const n = prompt('Your name for the leaderboard', player);
              if (n) renamePlayer(n);
            }}
          >
            {player} ✎
          </button>
          <span key={bump} className={`g-score ${bump ? 'bump' : ''}`} aria-live="polite">
            {score} pts
          </span>
        </div>
      </header>

      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e.target.files?.[0])} />

      {phase === 'home' ? (
        <Home
          rounds={rounds}
          onSnap={() => fileRef.current?.click()}
          onPlay={(i) => void playRound(i)}
          onSay={() => {
            sfx.unlock();
            resetRoundState();
            setCaption({ kicker: 'Say it', main: 'Was soll ich zeichnen?', sub: 'Hold the mic and say any object, in any language. Gemini turns it into a drawing request.' });
            setPhase('say');
          }}
        />
      ) : (
        <main className="g-main">
          <section className="g-stage">
            {phase === 'say' ? (
              <div className="snapwrap g-board">
                <div className="say-card">
                  <span className="g-kicker">Say what to draw</span>
                  <p>“Zeichne mir einen Toaster”</p>
                  <p>“a vintage Dutch bicycle”</p>
                  <p>“so ein Ding zum Kaffeemachen”</p>
                </div>
              </div>
            ) : phase === 'snap' ? (
              <div className="snapwrap g-board">
                {snap.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={snap.photo} alt="Your photo" />
                ) : (
                  <div className="say-card" aria-hidden>
                    <svg viewBox="0 0 200 140" width="60%">
                      <rect x="1" y="1" width="198" height="138" fill="none" stroke="#000" strokeWidth="1" />
                      <path d="M20 110 C 60 20, 140 20, 180 110" fill="none" stroke="#000" strokeWidth="1" className="sketch" />
                    </svg>
                  </div>
                )}
                {!snap.err && <div className="scan" />}
              </div>
            ) : (
              <div ref={boardEl} className="sk-board g-board" onClick={tapBoard} />
            )}
          </section>

          <aside className="g-panel">
            <div className="g-kicker">{caption.kicker}</div>
            <h2 className="g-big">{caption.main}</h2>
            {caption.sub && <p className="g-sub">{caption.sub}</p>}
            {caption.help && <p className="g-help">{caption.help}</p>}

            {phase === 'snap' && (
              <>
                {snap.id && !snap.err && (
                  <div className="g-articles" aria-label="Guess the article">
                    {(['der', 'die', 'das'] as Article[]).map((a) => (
                      <button key={a} onClick={() => guessSnapArticle(a)} style={snap.articleGuess === a ? { background: a === snap.id!.article ? 'var(--yellow)' : 'var(--bg)' } : undefined}>
                        {a}
                      </button>
                    ))}
                  </div>
                )}
                {!snap.err ? (
                  <p className="g-sub mono">
                    Drawing · {elapsed}s {elapsed > 20 ? '· detailed drawings take up to a minute' : ''}
                  </p>
                ) : null}
                {!snap.err && elapsed > 30 && (
                  <div className="g-row">
                    <button className="btn" onClick={() => void playRound()}>
                      Play a ready round meanwhile
                    </button>
                  </div>
                )}
                {snap.err && (
                  <div className="g-row">
                    <button className="btn btn-primary" onClick={() => void playRound()}>
                      Play a ready round
                    </button>
                    <button className="btn" onClick={() => fileRef.current?.click()}>
                      Try another photo
                    </button>
                  </div>
                )}
              </>
            )}

            {phase === 'say' && (
              <>
                <MicRow mic={mic} heard={busy ? 'Gemini is working out what to draw…' : heard} onDown={micPress} onUp={micRelease} />
                <form
                  className="g-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = new FormData(e.currentTarget).get('say');
                    if (typeof v === 'string') void onSay(v);
                  }}
                >
                  <input name="say" className="g-choice" style={{ flex: 1, minWidth: 0 }} placeholder="…or type it" maxLength={300} aria-label="Type what to draw" />
                  <button className="btn btn-primary" disabled={busy}>
                    Draw
                  </button>
                </form>
              </>
            )}

            {phase === 'guess' && (
              <>
                <div className="progress" aria-hidden>
                  <i style={{ width: `${drawPct}%` }} />
                </div>
                <div className="g-choices">
                  {choices.map((c) => (
                    <button key={c.text} className={`g-choice ${c.state}`} onClick={() => answerGuess(c.text)}>
                      {articleNode(c.text, (c.text.split(' ')[0] as Article) ?? '')}
                    </button>
                  ))}
                </div>
                <MicRow mic={mic} heard={heard} onDown={micPress} onUp={micRelease} />
              </>
            )}

            {phase === 'learn' && (
              <>
                {src?.photo && (
                  <label className="photo-toggle">
                    Drawing
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={mix}
                      onChange={(e) => {
                        setMix(+e.target.value);
                        if (board.current) kit.setPhotoMix(board.current, +e.target.value);
                      }}
                    />
                    Photo
                  </label>
                )}
                {vocab && (
                  <div className="chips" aria-label="Show labels in my language">
                    <button className={`chip ${helpLang === null ? 'on' : ''}`} onClick={() => setHelp(null)}>
                      DE
                    </button>
                    {HELP.map((h) => (
                      <button key={h.code} className={`chip ${helpLang === h.code ? 'on' : ''}`} onClick={() => setHelp(h.code)}>
                        {h.label}
                      </button>
                    ))}
                  </div>
                )}
                {fact && (
                  <div className="fact">
                    <span className="g-kicker">Wusstest du?</span>
                    <p>{fact.de}</p>
                    <p className="g-sub" style={{ fontSize: 14 }}>
                      {fact.en}
                      {fact.source && (
                        <>
                          {' · '}
                          <a href={fact.source.url} target="_blank" rel="noopener noreferrer nofollow">
                            source: {new URL(fact.source.url).hostname.replace(/^www\./, '')}
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                )}
                <div className="g-row">
                  <button className={`btn ${narrDone ? 'btn-yellow' : ''}`} disabled={!vocab} onClick={() => void startWinback()}>
                    Let the labels fall ↓
                  </button>
                  {narr && (
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        const b = board.current;
                        if (!b) return;
                        narrH.current = playNarration(narr.audio, narr.segments, (k) => {
                          if (k === null || k === 0) return kit.highlight(b, null);
                          const p = partByLabel(b, narr.labels[k - 1]);
                          if (p) kit.highlight(b, p);
                        });
                      }}
                    >
                      ↻ Replay voice
                    </button>
                  )}
                </div>
              </>
            )}

            {phase === 'winback' && t && (
              <>
                <div className="g-tray" aria-label="Fallen words">
                  {tiles.map((n) => {
                    const done = targets.some((x) => x.item.noun === n && x.done);
                    return (
                      <button key={n} className={`tile ${selTile === n ? 'sel' : ''} ${done ? 'done' : ''}`} onClick={() => tapTile(n)} data-noun={n}>
                        {n}
                      </button>
                    );
                  })}
                </div>
                {selTile && (
                  <div className="g-articles">
                    {(['der', 'die', 'das'] as Article[]).map((a) => (
                      <button key={a} onClick={() => tapArticle(a)}>
                        {a}
                      </button>
                    ))}
                  </div>
                )}
                <MicRow mic={mic} heard={busy ? 'Checking…' : heard} onDown={micPress} onUp={micRelease} />
                {feedback && <div className={`feedback ${feedback.good ? 'good' : 'bad'}`}>{feedback.text}</div>}
                <div>
                  <button className="btn btn-ghost" style={{ padding: '6px 0', fontSize: 14 }} onClick={() => void skipTarget()}>
                    Skip this one · show me →
                  </button>
                </div>
              </>
            )}

            {phase === 'done' && (
              <>
                <div className="result-list">
                  {targets.map((x) => (
                    <div key={x.item.label}>
                      <span>{articleNode(x.item.display, x.item.article)}</span>
                      <span>{x.ok ? '✓' : '·'}</span>
                    </div>
                  ))}
                </div>
                {leaders && leaders.length > 0 && (
                  <div>
                    <span className="g-kicker">Leaderboard · live from ClickHouse</span>
                    <table className="tbl">
                      <tbody>
                        {leaders.slice(0, 5).map((l, i) => (
                          <tr key={l.player} style={l.player === player ? { background: 'var(--yellow)' } : undefined}>
                            <td className="mono">{i + 1}</td>
                            <td>{l.player}</td>
                            <td className="mono">{l.best} pts</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="g-row">
                  <button className="btn btn-primary" onClick={() => void playRound()}>
                    Next object →
                  </button>
                  <button className="btn btn-yellow" onClick={() => fileRef.current?.click()}>
                    Snap your own
                  </button>
                  <button className="btn btn-ghost" onClick={printWorksheet}>
                    🖨 Print worksheet
                  </button>
                </div>
                <div className="print-only worksheet-bank">
                  <h3>{vocab?.object.display ?? src?.word ?? ''}: write the word with der, die or das</h3>
                  <p>{shuffle((vocab?.items ?? []).map((i) => i.noun)).join(' · ')}</p>
                  <p className="worksheet-foot">Strichwort · drawn by F13 Espresso</p>
                </div>
              </>
            )}
          </aside>
        </main>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );

  /* fly a tile from the tray to its label's spot on the drawing */
  async function flyTile(noun: string, part: kit.Part) {
    const from = document.querySelector<HTMLElement>(`.tile[data-noun="${CSS.escape(noun)}"]`)?.getBoundingClientRect();
    const to = part.textEls[0]?.getBoundingClientRect();
    if (!from || !to) return;
    const el = document.createElement('div');
    el.className = 'tile-fly';
    el.textContent = noun;
    el.style.left = `${from.left}px`;
    el.style.top = `${from.top}px`;
    document.body.appendChild(el);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const fly = el.animate(
      [
        { transform: 'translate(0,0) scale(1)' },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(1.15)`, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(.6)`, opacity: 0.2 },
      ],
      { duration: 650, easing: 'cubic-bezier(.3,.7,.3,1)' },
    );
    await Promise.race([fly.finished.catch(() => {}), sleep(1200)]);
    el.remove();
    sfx.pop();
  }
}

function matchRound(rounds: Round[], id: Identified): number {
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !['the', 'and', 'with', 'pair'].includes(w)));
  const want = new Set([...words(id.en), ...words(id.request), ...words(id.noun)]);
  let best = -1;
  let bestScore = 0;
  rounds.forEach((r, i) => {
    const have = new Set([...words(r.text), ...words(r.word ?? '')]);
    const score = [...want].filter((w) => have.has(w)).length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

function partByLabel(b: kit.Board, label: string | undefined): kit.Part | null {
  if (!label) return null;
  return b.parts.find((p) => norm(p.name) === norm(label)) ?? null;
}

function articleNode(display: string, article: Article | string) {
  const a = (article || '').toLowerCase();
  if (a && display.toLowerCase().startsWith(`${a} `)) {
    return (
      <>
        <b>{display.slice(0, a.length)}</b>
        {display.slice(a.length)}
      </>
    );
  }
  return display;
}

const MIC_LABEL: Record<MicState, string> = { idle: 'tap to speak', starting: 'starting…', listening: 'tap when done', busy: 'checking…' };
const MIC_HINT: Record<MicState, string> = {
  idle: 'Tap the mic and say it (or hold it while you speak).',
  starting: 'Starting the microphone… allow it if your browser asks.',
  listening: 'Listening… say it now. It stops when you pause.',
  busy: '',
};

function MicRow({ mic, heard, onDown, onUp }: { mic: MicState; heard: string; onDown: () => void; onUp: () => void }) {
  return (
    <div className="g-row" style={{ gap: 16, flexWrap: 'nowrap' }}>
      <button
        type="button"
        className={`mic ${mic === 'listening' ? 'on' : ''} ${mic === 'starting' ? 'starting' : ''}`}
        aria-pressed={mic === 'listening'}
        aria-label={mic === 'listening' ? 'Stop listening' : 'Speak your answer'}
        disabled={mic === 'busy'}
        onPointerDown={(e) => {
          e.preventDefault();
          onDown();
        }}
        onPointerUp={onUp}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            onDown();
          }
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <rect x="9" y="3" width="6" height="12" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
        {MIC_LABEL[mic]}
      </button>
      <div className="heard" aria-live="polite">
        {heard ? `“${heard}”` : <span className="mic-hint">{MIC_HINT[mic]}</span>}
      </div>
    </div>
  );
}

/**
 * Live hero: a real F13 drawing draws itself, gets its articles, names a few parts, then drops its labels. Looping.
 * The 10-second "what is this?" answer for a first-time visitor.
 */
function Hero() {
  const el = useRef<HTMLDivElement>(null);
  const [cap, setCap] = useState('');
  useEffect(() => {
    let alive = true;
    const slugs = ['espresso-machine', 'headphones', 'bicycle', 'kettle'];
    (async () => {
      for (let k = 0; alive; k++) {
        const slug = slugs[k % slugs.length]!;
        const [svg, vocab] = await Promise.all([
          fetchAsset(`/rounds/${slug}.svg`).then((r) => r.text()),
          fetchAsset(`/rounds/${slug}.vocab.json`).then((r) => (r.ok ? (r.json() as Promise<Vocab>) : null)).catch(() => null),
        ]);
        if (!alive || !el.current) return;
        const b = kit.mount(el.current, svg);
        kit.hideLabels(b, b.parts, true);
        setCap('');
        await kit.drawOn(b, { total: 3200 }).done;
        if (!alive) return;
        const itemOf = (p: kit.Part, i: number) => vocab?.items.find((x) => norm(x.label) === norm(p.name)) ?? vocab?.items[i];
        b.parts.forEach((p, i) => {
          const it = itemOf(p, i);
          if (it?.article) kit.setLabelText(p, it.display);
        });
        kit.showLabels(b, b.parts, 25);
        setCap(vocab?.object.display ?? '');
        await sleep(1200);
        for (const p of shuffle(b.parts.filter((x) => x.components.length)).slice(0, 3)) {
          if (!alive) return;
          kit.highlight(b, p);
          setCap(itemOf(p, b.parts.indexOf(p))?.display ?? p.name);
          await sleep(1300);
        }
        if (!alive) return;
        kit.highlight(b, null);
        setCap('… and then the labels fall off.');
        await kit.dropLabels(b);
        await sleep(1600);
      }
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="hero" aria-hidden>
      <div ref={el} className="sk-board hero-board" />
      {cap && <div className="hero-cap">{cap}</div>}
    </div>
  );
}

function Home({ rounds, onSnap, onPlay, onSay }:{ rounds: Round[]; onSnap: () => void; onPlay: (i?: number) => void; onSay: () => void }) {
  return (
    <main className="home">
      <div className="home-top">
      <div className="home-copy">
      <div>
        <p className="g-kicker">For everyone who can point at it but can’t name it</p>
        <h1>
          Strich<span>wort</span>
        </h1>
      </div>
      <p className="lede">Snap anything. It draws itself, a voice names every part in German, then the labels fall off and you win them back by saying them, with der, die or das.</p>
      <div className="ctas">
        <button className="btn btn-yellow" onClick={onSnap}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          Snap something
        </button>
        <button className="btn" onClick={() => onPlay()} disabled={!rounds.length}>
          Play a ready round
        </button>
        <button className="btn btn-ghost" onClick={onSay}>
          🎙 Say what to draw
        </button>
        <a className="btn btn-ghost" href="/host">
          👩‍🏫 Teacher view
        </a>
      </div>
      </div>
      <Hero />
      </div>
      <div className="how">
        <div>
          <b>1 · Guess</b>It draws itself line by line. Name it early for more points.
        </div>
        <div>
          <b>2 · Learn</b>A voice names each part as it lights up.
        </div>
        <div>
          <b>3 · Win back</b>The labels fall off. Say them back with the right article.
        </div>
      </div>
      <p className="g-sub" style={{ fontSize: 14 }}>
        Teacher? <a href="/host">Open the class view</a> (two-step login).
      </p>
      {rounds.length > 0 && (
        <div className="strip">
          {rounds.map((r, i) => (
            <button key={r.slug} onClick={() => onPlay(i)}>
              {/* Seeded F13 SVGs rendered as <img>: scripts can't run in image context. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.svg} alt="" loading="lazy" className="mystery" />
              <i className="q" aria-hidden>
                ?
              </i>
              <span>Runde {i + 1}</span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
