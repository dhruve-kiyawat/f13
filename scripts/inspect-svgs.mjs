// Structural survey of seeded F13 SVGs (feeds svg-kit design). Usage: node scripts/inspect-svgs.mjs
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
for (const dir of ['rounds', 'lab']) {
  const d = path.join(ROOT, 'public', dir);
  const files = (await readdir(d)).filter((f) => f.endsWith('.svg'));
  for (const f of files) {
    const s = await readFile(path.join(d, f), 'utf8');
    const meta = JSON.parse(await readFile(path.join(d, f.replace('.svg', '.json')), 'utf8'));
    const count = (re) => (s.match(re) || []).length;
    const comps = count(/<g id="component-\d+"/g);
    const comments = [...s.matchAll(/<!--([^-]*)-->/g)].map((m) => m[1]);
    const texts = count(/<text\b/g);
    const leaders = count(/<path d="M[\d.\-]+ [\d.\-]+L[\d.\-]+ [\d.\-]+" \/>/g);
    const circles = count(/<circle\b/g);
    const rects = count(/<rect\b/g);
    const paths = count(/<path\b/g);
    const groupsWithId = [...new Set([...s.matchAll(/<g id="([a-z-]+)/g)].map((m) => m[1]))].slice(0, 6);
    const head = s.slice(0, 140).replace(/\n/g, ' ');
    console.log(`${meta.kind.padEnd(8)} ${f.padEnd(24)} comps=${comps} comments=${comments.length} uniqNames=${new Set(comments).size} texts=${texts} leaders~${leaders} circles=${circles} rects=${rects} paths=${paths} ids=${groupsWithId.join(',')} ${s.length > 200000 ? 'BIG' : ''}`);
    if (process.argv[2] === f) console.log(head, '\n', comments.slice(0, 20));
  }
}
