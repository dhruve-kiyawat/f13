'use client';

/**
 * svg-kit test bench: loads every seeded F13 response, indexes it, and shows what svg-kit found.
 * Each card reports components / parts / parts bound to shapes, so regressions are visible at a glance.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import * as kit from '@/lib/svg-kit';
import { fetchAsset } from '@/lib/client/assets';

type Item = { slug: string; kind: string; word: string | null; text: string; language: string; svg: string; photo: string | null; latencyMs: number };
type Stats = { comps: number; parts: number; bound: number; withAnchor: number; names: string[]; error?: string };

export default function Lab() {
  const [items, setItems] = useState<Item[]>([]);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  useEffect(() => {
    Promise.all(['/rounds/index.json', '/lab/index.json'].map((u) => fetchAsset(u).then((r) => r.json() as Promise<Item[]>))).then(([a, b]) =>
      setItems([...(a ?? []), ...(b ?? [])]),
    );
  }, []);
  const report = useCallback((slug: string, s: Stats) => setStats((p) => ({ ...p, [slug]: s })), []);
  const all = Object.values(stats);
  const drawings = items.filter((i) => i.kind === 'drawing').map((i) => stats[i.slug]).filter(Boolean) as Stats[];
  const totalParts = drawings.reduce((a, s) => a + s.parts, 0);
  const totalBound = drawings.reduce((a, s) => a + s.bound, 0);

  return (
    <main style={{ padding: 24 }}>
      <p className="eyebrow">svg-kit lab</p>
      <h1 style={{ margin: '4px 0 8px', fontWeight: 500, letterSpacing: '-0.02em' }}>Every seeded F13 response, indexed live</h1>
      <p id="lab-summary" className="mono" style={{ color: 'var(--ink-2)' }}>
        {all.length}/{items.length} indexed · errors {all.filter((s) => s.error).length} · drawing parts bound to shapes {totalBound}/{totalParts}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
        {items.map((it) => (
          <Card key={it.slug} item={it} onStats={report} />
        ))}
      </div>
    </main>
  );
}

function Card({ item, onStats }: { item: Item; onStats: (slug: string, s: Stats) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const board = useRef<kit.Board | null>(null);
  const [s, setS] = useState<Stats | null>(null);
  const [mix, setMix] = useState(0);
  const [i, setI] = useState(-1);

  useEffect(() => {
    let alive = true;
    fetchAsset(item.svg)
      .then((r) => r.text())
      .then((raw) => {
        if (!alive || !ref.current) return;
        try {
          const b = kit.mount(ref.current, raw);
          board.current = b;
          if (item.photo) kit.attachPhoto(b, item.photo);
          const st: Stats = {
            comps: b.components.length,
            parts: b.parts.length,
            bound: b.parts.filter((p) => p.components.length > 0).length,
            withAnchor: b.parts.filter((p) => p.anchor).length,
            names: b.parts.map((p) => p.name),
          };
          setS(st);
          onStats(item.slug, st);
        } catch (e) {
          const st = { comps: 0, parts: 0, bound: 0, withAnchor: 0, names: [], error: String(e) };
          setS(st);
          onStats(item.slug, st);
        }
      });
    return () => {
      alive = false;
    };
  }, [item, onStats]);

  const b = () => board.current;
  return (
    <section data-slug={item.slug} style={{ border: 'var(--hair)', background: 'var(--paper)', padding: 12 }}>
      <div className="eyebrow">
        {item.kind} · {item.language} · {(item.latencyMs / 1000).toFixed(1)} s
      </div>
      <div style={{ fontSize: 14, margin: '2px 0 8px' }}>{item.text}</div>
      <div
        ref={ref}
        className="sk-board"
        style={{ aspectRatio: '1.2', background: 'var(--paper)' }}
        onClick={(e) => {
          const p = b() && kit.partAt(b()!, e.target);
          if (b()) kit.highlight(b()!, p ?? null);
        }}
      />
      {s && (
        <div className="mono" style={{ fontSize: 12, color: s.error ? 'var(--bad)' : 'var(--ink-2)', marginTop: 6 }}>
          {s.error ?? `comps ${s.comps} · parts ${s.parts} · bound ${s.bound} · anchors ${s.withAnchor}`}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => b() && kit.drawOn(b()!, {})}>
          drawOn
        </button>
        <button
          className="btn"
          style={{ padding: '4px 10px', fontSize: 12 }}
          onClick={() => {
            const bb = b();
            if (!bb || !bb.parts.length) return;
            const n = (i + 1) % bb.parts.length;
            setI(n);
            kit.highlight(bb, bb.parts[n]!);
          }}
        >
          next part
        </button>
        <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => b() && kit.dropLabels(b()!)}>
          drop
        </button>
        <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => b() && kit.showLabels(b()!)}>
          show
        </button>
        {item.photo && (
          <input
            aria-label="photo mix"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={mix}
            onChange={(e) => {
              setMix(+e.target.value);
              if (b()) kit.setPhotoMix(b()!, +e.target.value);
            }}
          />
        )}
      </div>
      {i >= 0 && b() && <div style={{ marginTop: 6, fontSize: 13 }}>→ {b()!.parts[i]?.name}</div>}
    </section>
  );
}
