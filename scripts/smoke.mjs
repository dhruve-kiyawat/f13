// Smoke test for a running deployment. Usage: node scripts/smoke.mjs https://your-app.vercel.app
// Checks pages, security headers, F13 key health, a cached draw, Gemini, Gradium, auth gates and input rejection.
const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
let fails = 0;
const check = (name, ok, extra = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const t = async (fn) => {
  const t0 = Date.now();
  const r = await fn();
  return [r, Date.now() - t0];
};
const post = (p, body) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const [home] = await t(() => fetch(BASE + '/'));
check('home 200', home.status === 200);
const csp = home.headers.get('content-security-policy') || '';
check('CSP nonce + strict-dynamic', /nonce-/.test(csp) && /strict-dynamic/.test(csp));
check('no unsafe-eval in prod', !/unsafe-eval/.test(csp) || BASE.includes('localhost'));
check('HSTS', !!home.headers.get('strict-transport-security'));
check('X-Frame-Options DENY', home.headers.get('x-frame-options') === 'DENY');
check('nosniff', home.headers.get('x-content-type-options') === 'nosniff');
check('no X-Powered-By', !home.headers.get('x-powered-by'));

const health = await (await fetch(BASE + '/api/health?probe=1')).json();
check('F13 key valid (GET /models)', health.f13 === 'ok', `f13=${health.f13} demo=${health.demoMode} features=${JSON.stringify(health.features)}`);

const rounds = await (await fetch(BASE + '/rounds/index.json')).json();
check('curated rounds manifest', Array.isArray(rounds) && rounds.length >= 10, `${rounds.length} rounds`);
const narr = await fetch(BASE + '/rounds/espresso-machine.narration.json');
check('curated narration served', narr.status === 200);

const [draw, drawMs] = await t(() => post('/api/draw', { text: 'a red bicycle', labels: true, language: 'en' }));
const dj = await draw.json();
check('draw from seeded cache', draw.status === 200 && dj.svg?.startsWith('<svg'), `${drawMs} ms, cached=${dj.cached}`);

const [voc, vocMs] = await t(() => post('/api/vocab', { object: 'a teapot', labels: ['Deckel', 'Ausguss', 'Griff'] }));
const vj = await voc.json();
check('Gemini vocab (articles)', voc.status === 200 && vj.items?.every((i) => ['der', 'die', 'das'].includes(i.article)), `${vocMs} ms → ${vj.items?.map((i) => i.display).join(', ')}`);

const [judge, judgeMs] = await t(() => post('/api/judge', { heard: 'der Deckel', target: { label: 'Deckel', display: 'der Deckel' }, candidates: [] }));
check('judge', judge.status === 200 && (await judge.json()).articleCorrect === true, `${judgeMs} ms`);

const tok = await fetch(BASE + '/api/voice/token', { method: 'POST' });
check('Gradium STT token minted', tok.status === 200 && !!(await tok.json()).token);

const [tts, ttsMs] = await t(() => post('/api/tts', { segments: ['Das ist ein Test.', 'der Deckel'] }));
const tj = await tts.json();
check('Gradium TTS + timings', tts.status === 200 && tj.segments?.length === 2, `${ttsMs} ms, ${tj.duration?.toFixed?.(1)} s audio`);

check('insights locked without 2FA session', (await fetch(BASE + '/api/insights')).status === 401);
check('reject 8001 chars', (await post('/api/draw', { text: 'x'.repeat(8001) })).status === 400);
check('reject non-image upload', (await post('/api/draw', { image: 'data:image/png;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') })).status === 400);
check('reject unknown fields', (await post('/api/draw', { text: 'a cat', tools: [] })).status === 400);
const lb = await (await fetch(BASE + '/api/leaderboard')).json();
check('leaderboard endpoint', lb.enabled === false || Array.isArray(lb.rows), `clickhouse=${lb.enabled}`);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
