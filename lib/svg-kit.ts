/**
 * svg-kit: treats an F13 Espresso SVG as a live, structured object.
 *
 * Drawings from F13 look like:
 *   <g id="component-N" data-component-id="N"><g fill=…><!--Part name--><path …/></g></g>   (parts, painter's order)
 *   <g fill="none" stroke="#fff" …><path d="M lx ly L ax ay"/>…</g>                          (leader halos)
 *   <g fill="none" stroke="#2b2b2b" …><path d="M lx ly L ax ay"/>…</g>                       (leaders: label → anchor)
 *   <g><circle cx=ax cy=ay/>…</g>                                                             (anchor dots)
 *   <g font-family=…><text x y text-anchor="middle">Label</text>…</g>                         (labels, may wrap into 2 <text>)
 * Diagrams/charts/maps have no components; they are indexed generically (text blocks only).
 *
 * Client-only. Every SVG is sanitised with DOMPurify before it touches the page.
 */
import DOMPurify from 'dompurify';

export type Pt = { x: number; y: number };
export type Component = { el: SVGGElement; id: string; name: string | null; geoms: SVGGeometryElement[] };
export type Part = {
  id: string;
  name: string;
  lines: string[];
  textEls: SVGTextElement[];
  leaders: SVGPathElement[];
  dots: SVGCircleElement[];
  anchor: Pt | null;
  labelAt: Pt;
  components: Component[];
};
export type Board = {
  svg: SVGSVGElement;
  kind: 'drawing' | 'generic';
  viewBox: { x: number; y: number; w: number; h: number };
  components: Component[];
  parts: Part[];
  /** Leaders/dots/texts not matched to any part (kept so hide/show is complete). */
  chrome: SVGElement[];
  photo: SVGImageElement | null;
};

const SVGNS = 'http://www.w3.org/2000/svg';
const LEADER_RE = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*L\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*$/;

/* ------------------------------------------------------------------ parse & mount */

/** Part names live in comments inside each component; DOMPurify may drop comments, so read them from an inert parse first. */
function componentNames(raw: string): Map<string, string> {
  const names = new Map<string, string>();
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return names;
  doc.querySelectorAll('g[data-component-id]').forEach((g) => {
    const walker = doc.createTreeWalker(g, NodeFilter.SHOW_COMMENT);
    const c = walker.nextNode();
    const id = g.getAttribute('data-component-id');
    if (c && id) names.set(id, (c.nodeValue ?? '').trim());
  });
  return names;
}

export function sanitize(raw: string): DocumentFragment {
  return DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject', 'script', 'style', 'a', 'use', 'image', 'animate', 'set', 'animateMotion', 'animateTransform', 'iframe'],
    FORBID_ATTR: ['href', 'xlink:href', 'onload', 'onclick', 'onerror'],
    RETURN_DOM_FRAGMENT: true,
  }) as unknown as DocumentFragment;
}

export function mount(container: HTMLElement, raw: string): Board {
  const names = componentNames(raw);
  const frag = sanitize(raw);
  const svg = frag.querySelector('svg');
  if (!svg) throw new Error('No SVG in response');
  container.replaceChildren(svg);
  svg.classList.add('sk-svg');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const vb = svg.viewBox.baseVal;
  const viewBox = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };

  const components: Component[] = [...svg.querySelectorAll<SVGGElement>('g[data-component-id]')].map((el) => {
    const id = el.getAttribute('data-component-id') ?? '';
    el.classList.add('sk-comp');
    return { el, id, name: names.get(id) ?? null, geoms: [...el.querySelectorAll<SVGGeometryElement>('path,circle,ellipse,rect,polygon,polyline,line')] };
  });
  const inComponent = (n: Element) => !!n.closest('g[data-component-id]');

  const texts = [...svg.querySelectorAll<SVGTextElement>('text')].filter((t) => !inComponent(t));
  texts.forEach((t) => t.classList.add('sk-label'));

  // Leaders: single-segment paths outside components. Halo + ink share the same d.
  const leaderMap = new Map<string, { start: Pt; end: Pt; els: SVGPathElement[] }>();
  for (const p of svg.querySelectorAll<SVGPathElement>('path')) {
    if (inComponent(p)) continue;
    const m = LEADER_RE.exec(p.getAttribute('d') ?? '');
    if (!m) continue;
    const d = p.getAttribute('d')!;
    const e = leaderMap.get(d) ?? { start: { x: +m[1]!, y: +m[2]! }, end: { x: +m[3]!, y: +m[4]! }, els: [] };
    e.els.push(p);
    p.classList.add('sk-leader');
    leaderMap.set(d, e);
  }
  const dots = [...svg.querySelectorAll<SVGCircleElement>('circle')].filter((c) => !inComponent(c));
  const leaders = [...leaderMap.values()];
  const kind: Board['kind'] = components.length > 0 ? 'drawing' : 'generic';
  if (kind === 'drawing') dots.forEach((c) => c.classList.add('sk-dot'));

  // Merge wrapped label lines: consecutive <text> with same x & anchor and a line-height gap.
  const blocks: SVGTextElement[][] = [];
  for (const t of texts) {
    const prev = blocks.at(-1)?.at(-1);
    if (prev) {
      const fs = parseFloat(prev.getAttribute('font-size') || prev.closest('[font-size]')?.getAttribute('font-size') || '20');
      const sameX = Math.abs(+(prev.getAttribute('x') ?? 0) - +(t.getAttribute('x') ?? 0)) < 0.6;
      const sameAnchor = (prev.getAttribute('text-anchor') ?? '') === (t.getAttribute('text-anchor') ?? '');
      const dy = +(t.getAttribute('y') ?? 0) - +(prev.getAttribute('y') ?? 0);
      if (sameX && sameAnchor && dy > 0 && dy < fs * 1.7) {
        blocks.at(-1)!.push(t);
        continue;
      }
    }
    blocks.push([t]);
  }

  const parts: Part[] = [];
  const usedLeaders = new Set<number>();
  blocks.forEach((block, bi) => {
    const box = unionBBox(block);
    let best = -1;
    let bestD = Infinity;
    leaders.forEach((l, li) => {
      const d = pointRectDist(l.start, box);
      if (d < bestD) {
        bestD = d;
        best = li;
      }
    });
    const fs = parseFloat(block[0]!.closest('[font-size]')?.getAttribute('font-size') || '20');
    const leader = best >= 0 && bestD < fs * 4 && kind === 'drawing' ? leaders[best]! : null;
    if (leader) usedLeaders.add(best);
    const lines = block.map((t) => (t.textContent ?? '').trim());
    const name = joinLines(lines);
    const anchor = leader?.end ?? null;
    const partDots = anchor ? dots.filter((c) => Math.abs(+c.getAttribute('cx')! - anchor.x) < 0.6 && Math.abs(+c.getAttribute('cy')! - anchor.y) < 0.6) : [];
    parts.push({
      id: `p${bi}`,
      name,
      lines,
      textEls: block,
      leaders: leader?.els ?? [],
      dots: partDots,
      anchor,
      labelAt: leader?.start ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      components: [],
    });
  });

  // Bind parts to components: by name first, then by the anchor point lying inside a shape.
  const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[\s­\-‐]/g, '');
  for (const part of parts) {
    if (kind !== 'drawing') break;
    const n = norm(part.name);
    part.components = components.filter((c) => c.name && norm(c.name) === n);
    if (part.components.length === 0 && part.anchor) {
      const hit = [...components].reverse().find((c) => c.geoms.some((g) => safeInFill(g, part.anchor!)));
      if (hit) part.components = [hit];
    }
    if (part.components.length === 0 && part.anchor) {
      let best: Component | null = null;
      let bestD = Infinity;
      for (const c of components) {
        const d = pointRectDist(part.anchor, c.el.getBBox());
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best) part.components = [best];
    }
    part.components.forEach((c) => c.el.setAttribute('data-part', part.id));
    part.textEls.forEach((t) => t.setAttribute('data-part', part.id));
  }

  const chrome: SVGElement[] = [
    ...leaders.filter((_, i) => !usedLeaders.has(i)).flatMap((l) => l.els),
    ...(kind === 'drawing' ? dots.filter((d) => !parts.some((p) => p.dots.includes(d))) : []),
  ];

  return { svg, kind, viewBox, components, parts, chrome, photo: null };
}

/* ------------------------------------------------------------------ geometry helpers */

function unionBBox(els: SVGGraphicsElement[]): DOMRect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const e of els) {
    const b = e.getBBox();
    // Empty <text> (e.g. 2nd line after re-labelling) reports a 0×0 box at the origin; it must not stretch the union.
    if (b.width === 0 && b.height === 0) continue;
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.width);
    y2 = Math.max(y2, b.y + b.height);
  }
  if (!Number.isFinite(x1)) return new DOMRect(0, 0, 0, 0);
  return new DOMRect(x1, y1, x2 - x1, y2 - y1);
}
function pointRectDist(p: Pt, r: { x: number; y: number; width: number; height: number }) {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  return Math.hypot(dx, dy);
}
function safeInFill(g: SVGGeometryElement, p: Pt) {
  try {
    return g.isPointInFill(new DOMPoint(p.x, p.y));
  } catch {
    return false;
  }
}
function joinLines(lines: string[]) {
  return lines.reduce((acc, l) => (acc === '' ? l : acc.endsWith('-') ? acc.slice(0, -1) + l : `${acc} ${l}`), '');
}
export function partEls(p: Part): SVGElement[] {
  return [...p.textEls, ...p.leaders, ...p.dots];
}

/* ------------------------------------------------------------------ animation */

/**
 * Wait for animations, but never forever: if frames stop (background tab, hidden view, browser quirk)
 * the game flow still continues on a timer. Callers then cancel/settle the final state themselves.
 */
const settle = (ps: Promise<unknown>[], ms: number) => Promise.race([Promise.allSettled(ps), new Promise((r) => setTimeout(r, ms))]);

const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type DrawController = { done: Promise<void>; finishNow(): void; cancel(): void; progress(): number };

/**
 * Draw-on: each component's outline is traced as a hairline, then its fill fades in.
 * `total` ms across all components (painter's order). Labels stay hidden; call showLabels after.
 */
export function drawOn(board: Board, opts: { total?: number; onStep?: (i: number, n: number) => void; fillAtEnd?: boolean } = {}): DrawController {
  const items = board.kind === 'drawing' ? board.components.map((c) => c.geoms) : [genericShapes(board)];
  const n = items.length;
  const total = reduceMotion() ? 300 : (opts.total ?? Math.min(9000, 900 + n * 160));
  const per = n > 0 ? total / n : total;
  const hair = board.viewBox.w / 650;
  const anims: Animation[] = [];
  let finished = 0;
  let cancelled = false;

  board.svg.classList.add('sk-drawing');
  items.forEach((geoms, i) => {
    geoms.forEach((g) => {
      let len = 0;
      try {
        len = g.getTotalLength();
      } catch {
        len = 0;
      }
      if (!len || !Number.isFinite(len)) len = 2000;
      const s = g.style;
      s.stroke = '#111';
      s.strokeWidth = String(hair);
      s.strokeDasharray = `${len}`;
      s.strokeDashoffset = `${len}`;
      s.fillOpacity = '0';
      const delay = i * per;
      const trace = Math.max(per * 2.5, 450);
      anims.push(g.animate([{ strokeDashoffset: `${len}` }, { strokeDashoffset: '0' }], { duration: trace, delay, easing: 'cubic-bezier(.6,.1,.3,1)', fill: 'forwards' }));
      // Default: each part fills right after its outline. fillAtEnd: a pure line drawing first (harder to guess).
      if (!opts.fillAtEnd) anims.push(g.animate([{ fillOpacity: 0 }, { fillOpacity: 1 }], { duration: 500, delay: delay + trace * 0.75, easing: 'ease-out', fill: 'forwards' }));
    });
  });

  const cleanup = () => {
    anims.forEach((a) => a.cancel());
    items.flat().forEach((g) => {
      const s = g.style;
      s.removeProperty('stroke');
      s.removeProperty('stroke-width');
      s.removeProperty('stroke-dasharray');
      s.removeProperty('stroke-dashoffset');
      s.removeProperty('fill-opacity');
    });
    board.svg.classList.remove('sk-drawing');
  };

  const done = (async () => {
    if (anims.length === 0) return cleanup();
    let lastStep = -1;
    const tick = () => {
      if (cancelled) return;
      const t = anims[0]?.currentTime;
      const step = typeof t === 'number' ? Math.min(n - 1, Math.floor(t / per)) : 0;
      if (step !== lastStep) {
        lastStep = step;
        opts.onStep?.(step, n);
      }
      if (finished < anims.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    await settle(anims.map((a) => a.finished.then(() => finished++).catch(() => finished++)), total + 3000);
    if (opts.fillAtEnd && !cancelled) {
      // The whole drawing floods with its fills at once, and the hairlines fade out.
      const flood = items.flat().map((g) => g.animate([{ fillOpacity: 0, strokeOpacity: 1 }, { fillOpacity: 1, strokeOpacity: 0 }], { duration: 650, easing: 'ease-out', fill: 'forwards' }));
      await settle(flood.map((a) => a.finished), 1500);
      flood.forEach((a) => a.cancel());
    }
    cleanup();
  })();

  return {
    done,
    finishNow: () => anims.forEach((a) => a.finish()),
    cancel: () => {
      cancelled = true;
      cleanup();
    },
    progress: () => {
      const t = anims[0]?.currentTime;
      return typeof t === 'number' ? Math.min(1, t / total) : 1;
    },
  };
}

function genericShapes(board: Board): SVGGeometryElement[] {
  return [...board.svg.querySelectorAll<SVGGeometryElement>('path,circle,ellipse,rect,polygon,polyline,line')].filter(
    (g) => !g.classList.contains('sk-leader'),
  );
}

/* ------------------------------------------------------------------ labels */

/** instant: skip the fade (use right after mount, so labels never flash and spoil a guess). */
export function hideLabels(board: Board, which: Part[] = board.parts, instant = false) {
  if (instant) board.svg.classList.add('sk-instant');
  for (const p of which) partEls(p).forEach((e) => e.classList.add('sk-hidden'));
  if (which === board.parts) board.chrome.forEach((e) => e.classList.add('sk-hidden'));
  if (instant) {
    void board.svg.getBoundingClientRect(); // commit the hidden state before transitions come back
    requestAnimationFrame(() => board.svg.classList.remove('sk-instant'));
  }
}
export function showLabels(board: Board, which: Part[] = board.parts, stagger = 60) {
  which.forEach((p, i) => {
    partEls(p).forEach((e) => {
      e.classList.remove('sk-hidden');
      if (!reduceMotion()) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: i * stagger, fill: 'backwards' });
    });
  });
  if (which === board.parts) board.chrome.forEach((e) => e.classList.remove('sk-hidden'));
}

/** Labels fall off the drawing like leaves; resolves when gone (they end hidden). */
export async function dropLabels(board: Board, which: Part[] = board.parts): Promise<void> {
  const bottom = board.viewBox.y + board.viewBox.h;
  const anims: Promise<unknown>[] = [];
  which.forEach((p, i) => {
    const fall = bottom - p.labelAt.y + board.viewBox.h * 0.15;
    const spin = (i % 2 ? 1 : -1) * (10 + ((i * 37) % 25));
    const drift = ((i * 53) % 80) - 40;
    p.textEls.forEach((t) => {
      if (reduceMotion()) return;
      anims.push(
        t.animate(
          [
            { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
            { transform: `translate(${drift * 0.3}px,-12px) rotate(${spin * 0.2}deg)`, opacity: 1, offset: 0.15 },
            { transform: `translate(${drift}px,${fall}px) rotate(${spin}deg)`, opacity: 0 },
          ],
          { duration: 1100 + (i % 5) * 120, delay: i * 70, easing: 'cubic-bezier(.4,0,.8,.6)' },
        ).finished,
      );
    });
    [...p.leaders, ...p.dots].forEach((e) => anims.push(e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: i * 70 }).finished));
  });
  await settle(anims, 1200 + which.length * 70 + 1500);
  hideLabels(board, which);
}

/** Bring one label home: the leader re-draws from label to anchor, then the text pops in. */
export async function restoreLabel(board: Board, part: Part, text?: string): Promise<void> {
  if (text) setLabelText(part, text);
  partEls(part).forEach((e) => e.classList.remove('sk-hidden'));
  if (reduceMotion()) return;
  const anims: Promise<unknown>[] = [];
  part.leaders.forEach((l) => {
    const len = l.getTotalLength();
    anims.push(l.animate([{ strokeDasharray: `${len}`, strokeDashoffset: `${len}` }, { strokeDasharray: `${len}`, strokeDashoffset: '0' }], { duration: 380, easing: 'ease-out' }).finished);
  });
  part.dots.forEach((d) => anims.push(d.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.8)' }, { transform: 'scale(1)' }], { duration: 420, delay: 300 }).finished));
  part.textEls.forEach((t) =>
    anims.push(t.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, easing: 'ease-out' }).finished),
  );
  await settle(anims, 1500);
}

/** Swap a label's words in place (e.g. to the learner's own language), keeping position; RTL aware. */
export function setLabelText(part: Part, text: string, dir: 'ltr' | 'rtl' = 'ltr') {
  part.textEls.forEach((t, i) => {
    t.textContent = i === 0 ? text : '';
    t.setAttribute('direction', dir);
    t.style.unicodeBidi = dir === 'rtl' ? 'plaintext' : '';
  });
}
export function resetLabelText(part: Part) {
  part.textEls.forEach((t, i) => {
    t.textContent = part.lines[i] ?? '';
    t.removeAttribute('direction');
    t.style.unicodeBidi = '';
  });
}

/* ------------------------------------------------------------------ highlight & colour */

/** Light up one part (its shapes + label) and dim the rest. null clears. */
export function highlight(board: Board, part: Part | null) {
  board.svg.querySelectorAll('.sk-on').forEach((e) => e.classList.remove('sk-on'));
  board.svg.querySelectorAll('.sk-marker').forEach((e) => e.remove());
  board.svg.classList.toggle('sk-focus', !!part);
  if (!part) return;
  part.components.forEach((c) => c.el.classList.add('sk-on'));
  partEls(part).forEach((e) => e.classList.add('sk-on'));
  // Yellow marker behind the label text, like a highlighter pen.
  if (part.textEls.length && !part.textEls[0]!.classList.contains('sk-hidden')) {
    const box = unionBBox(part.textEls);
    if (box.width === 0) return;
    const pad = box.height * 0.18;
    const r = document.createElementNS(SVGNS, 'rect');
    r.setAttribute('x', String(box.x - pad));
    r.setAttribute('y', String(box.y - pad * 0.5));
    r.setAttribute('width', String(box.width + pad * 2));
    r.setAttribute('height', String(box.height + pad));
    r.setAttribute('class', 'sk-marker');
    part.textEls[0]!.parentNode!.insertBefore(r, part.textEls[0]!);
  }
}

export function recolor(part: Part, color: string | null) {
  part.components.forEach((c) =>
    c.geoms.forEach((g) => {
      if (color) g.style.fill = color;
      else g.style.removeProperty('fill');
    }),
  );
}

/** Find the part under a click (shape or label). */
export function partAt(board: Board, target: EventTarget | null): Part | null {
  const el = (target as Element | null)?.closest?.('[data-part]');
  const id = el?.getAttribute('data-part');
  return id ? (board.parts.find((p) => p.id === id) ?? null) : null;
}

/* ------------------------------------------------------------------ photo */

/** Lay the pixel-aligned photo (photo: true) under the drawing; it spans the full viewBox. */
export function attachPhoto(board: Board, src: string) {
  board.photo?.remove();
  const img = document.createElementNS(SVGNS, 'image');
  img.setAttribute('href', src);
  img.setAttribute('x', String(board.viewBox.x));
  img.setAttribute('y', String(board.viewBox.y));
  img.setAttribute('width', String(board.viewBox.w));
  img.setAttribute('height', String(board.viewBox.h));
  img.setAttribute('preserveAspectRatio', 'none');
  img.setAttribute('class', 'sk-photo');
  img.style.opacity = '0';
  board.svg.insertBefore(img, board.svg.firstChild);
  board.photo = img;
}

/** 0 = pure drawing, 1 = pure photo (labels stay on top). */
export function setPhotoMix(board: Board, v: number) {
  if (!board.photo) return;
  board.photo.style.opacity = String(v);
  board.components.forEach((c) => (c.el.style.opacity = String(1 - v * 0.92)));
}
