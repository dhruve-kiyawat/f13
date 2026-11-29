'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as kit from '@/lib/svg-kit';

type Missed = { expected: string; tries: number; misses: number; article_misses: number };
type Confusion = { truth: string; said: string; n: number };
type Latency = { api: string; calls: number; p50: number; p95: number; error_rate: number };
type Leader = { player: string; best: number; words: number; rounds: number };
type Data = {
  enabled: boolean;
  error?: string;
  missed?: Missed[];
  confusion?: Confusion[];
  latency?: Latency[];
  langs?: { lang: string; n: number }[];
  totals?: { rounds: number; answers: number; words_won: number; players: number };
  leaders?: Leader[];
  at?: string;
};

const ARTS = ['der', 'die', 'das'] as const;
const LANG_NAMES: Record<string, string> = { en: 'English', ar: 'Arabic', uk: 'Ukrainian', tr: 'Turkish', fa: 'Persian', ru: 'Russian', es: 'Spanish', hi: 'Hindi' };

export default function Dashboard({ clickhouse, demo = false }: { clickhouse: boolean; demo?: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [chart, setChart] = useState<'idle' | 'drawing' | 'done' | 'error'>('idle');
  const chartRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await fetch('/api/insights', { cache: 'no-store' });
    if (r.status === 401) return location.reload();
    setD((await r.json()) as Data);
  }, []);
  useEffect(() => {
    void load();
    const iv = setInterval(() => void load(), 5000);
    return () => clearInterval(iv);
  }, [load]);

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.reload();
  };

  /** The class's hardest words, drawn as a vector chart by F13 itself from live ClickHouse numbers. */
  const drawWithEspresso = async () => {
    const rows = (d?.missed ?? []).slice(0, 6);
    if (!rows.length) return;
    setChart('drawing');
    const text = `bar chart of the German words my class missed most this week (number of misses): ${rows.map((r) => `${r.expected} ${r.misses}`).join(', ')}`;
    const r = await fetch('/api/draw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    const j = (await r.json()) as { svg?: string };
    if (!r.ok || !j.svg || !chartRef.current) return setChart('error');
    setChart('done');
    // Wait one frame so the container is visible (getBBox needs layout), then draw it on and bring it into view.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    if (!chartRef.current) return;
    const b = kit.mount(chartRef.current, j.svg);
    chartRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    void kit.drawOn(b, { total: 2500 }).done;
  };

  if (!clickhouse || d?.enabled === false)
    return (
      <main className="home">
        <h1 style={{ fontSize: 48 }}>Insights</h1>
        <p className="g-sub">ClickHouse is not configured on this deployment, so there is no class data yet.</p>
        <button className="btn" onClick={logout}>
          Log out
        </button>
      </main>
    );
  if (!d) return <main className="home"><p className="g-sub dots">Loading class data</p></main>;
  if (d.error) return <main className="home"><p className="g-sub">Class data is temporarily unavailable. Retrying…</p></main>;

  const t = d.totals!;
  const maxMiss = Math.max(1, ...(d.missed ?? []).map((m) => m.misses));
  const conf = new Map((d.confusion ?? []).map((c) => [`${c.truth}|${c.said}`, c.n]));
  const maxConf = Math.max(1, ...(d.confusion ?? []).map((c) => c.n));
  const maxLang = Math.max(1, ...(d.langs ?? []).map((l) => l.n));

  return (
    <main className="dash">
      <div className="dash-head">
        <div>
          <p className="g-kicker">Live from ClickHouse · refreshes every 5 s{demo ? ' · demo access (30 min)' : ''}</p>
          <h1>Class insights</h1>
        </div>
        <button className="btn" onClick={logout}>
          Log out
        </button>
      </div>

      <section className="tiles">
        <Tile label="Rounds played" value={t.rounds} />
        <Tile label="Answers" value={t.answers} />
        <Tile label="Words won back" value={t.words_won} />
        <Tile label="Learners" value={t.players} />
      </section>

      <section className="dash-grid">
        <div className="card">
          <h2>Most-missed words</h2>
          <p className="g-sub">Misses out of tries · the dark part is “right word, wrong article”</p>
          {(d.missed ?? []).length === 0 ? (
            <p className="empty">No misses yet. Play a round!</p>
          ) : (
            <div className="hbars" role="table" aria-label="Most-missed words">
              {d.missed!.map((m) => (
                <div className="hbar" role="row" key={m.expected} title={`${m.expected}: ${m.misses} misses of ${m.tries} tries (${m.article_misses} article mistakes)`}>
                  <span role="cell" className="hbar-label">
                    {m.expected}
                  </span>
                  <span role="cell" className="hbar-track">
                    <i style={{ width: `${(m.misses / maxMiss) * 100}%` }}>
                      <b style={{ width: `${(m.article_misses / Math.max(1, m.misses)) * 100}%` }} />
                    </i>
                  </span>
                  <span role="cell" className="hbar-val mono">
                    {m.misses}/{m.tries}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="g-row" style={{ marginTop: 12 }}>
            <button className="btn btn-yellow" onClick={drawWithEspresso} disabled={chart === 'drawing' || !(d.missed ?? []).length}>
              {chart === 'drawing' ? 'F13 is drawing it… (~15 s)' : 'Let F13 draw this chart'}
            </button>
          </div>
          <p className="g-sub" style={{ fontSize: 13, marginTop: 6 }}>
            Sends these live numbers to F13’s Espresso model, which draws a printable vector chart for your class.
          </p>
          {chart === 'done' && (
            <p className="drawn-caption">
              <b>Drawn just now by F13 Espresso</b> from the ClickHouse numbers above.
            </p>
          )}
          <div ref={chartRef} className="sk-board" style={{ marginTop: 4, display: chart === 'done' ? 'block' : 'none', aspectRatio: '1.6', border: 'var(--hair)', background: 'var(--paper)' }} />
          {chart === 'error' && <p className="feedback bad">F13 couldn’t draw it right now. Try again in a moment.</p>}
        </div>

        <div className="card">
          <h2>der · die · das confusion</h2>
          <p className="g-sub">Right noun, which article did they say? Diagonal = correct.</p>
          <table className="heat" aria-label="Article confusion matrix">
            <thead>
              <tr>
                <th>correct ↓ / said →</th>
                {ARTS.map((a) => (
                  <th key={a}>{a}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ARTS.map((truth) => (
                <tr key={truth}>
                  <th>{truth}</th>
                  {ARTS.map((said) => {
                    const n = conf.get(`${truth}|${said}`) ?? 0;
                    const a = n / maxConf;
                    return (
                      <td key={said} title={`correct “${truth}”, said “${said}”: ${n}`} style={{ background: `rgba(0,0,0,${0.06 + a * 0.84})`, color: a > 0.45 ? '#fff' : '#000' }} className={truth === said ? 'diag' : ''}>
                        {n}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <h2 style={{ marginTop: 24 }}>Help languages used</h2>
          {(d.langs ?? []).length === 0 ? (
            <p className="empty">Nobody has switched labels to their own language yet.</p>
          ) : (
            <div className="hbars">
              {d.langs!.map((l) => (
                <div className="hbar" key={l.lang} title={`${LANG_NAMES[l.lang] ?? l.lang}: ${l.n}`}>
                  <span className="hbar-label">{LANG_NAMES[l.lang] ?? l.lang}</span>
                  <span className="hbar-track">
                    <i style={{ width: `${(l.n / maxLang) * 100}%` }} />
                  </span>
                  <span className="hbar-val mono">{l.n}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>API health</h2>
          <p className="g-sub">Live calls only (cache hits excluded)</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>API</th>
                <th>calls</th>
                <th>p50</th>
                <th>p95</th>
                <th>errors</th>
              </tr>
            </thead>
            <tbody>
              {(d.latency ?? []).map((l) => (
                <tr key={l.api}>
                  <td>{l.api}</td>
                  <td className="mono">{l.calls}</td>
                  <td className="mono">{(l.p50 / 1000).toFixed(1)} s</td>
                  <td className="mono">{(l.p95 / 1000).toFixed(1)} s</td>
                  <td className="mono">{(l.error_rate * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Leaderboard</h2>
          <table className="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Learner</th>
                <th>best</th>
                <th>words</th>
              </tr>
            </thead>
            <tbody>
              {(d.leaders ?? []).map((l, i) => (
                <tr key={l.player}>
                  <td className="mono">{i + 1}</td>
                  <td>{l.player}</td>
                  <td className="mono">{l.best}</td>
                  <td className="mono">{l.words}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="tile-stat">
      <span className="g-kicker">{label}</span>
      <strong className="mono">{value}</strong>
    </div>
  );
}
