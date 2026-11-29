'use client';

import { useEffect, useRef, useState } from 'react';

type Step = 'password' | 'code';

export default function HostLogin({ twofa }: { twofa: boolean }) {
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  const post = async (url: string, body: unknown) => {
    setBusy(true);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { ok: r.ok, status: r.status, j: (await r.json().catch(() => ({}))) as Record<string, unknown> };
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/login', { password });
    if (!r.ok) return setMsg({ text: String(r.j.message ?? 'That didn’t work.'), bad: true });
    setPassword('');
    if (r.j.step === 'done') return location.reload();
    setTo(String(r.j.to ?? ''));
    setExpiresAt(Date.now() + Number(r.j.expiresInSec ?? 300) * 1000);
    setResendAt(Date.now() + Number(r.j.resendInSec ?? 30) * 1000);
    setStep('code');
    setMsg({ text: `We sent a 6-digit code by SMS to ${r.j.to}.`, bad: false });
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await post('/api/auth/verify', { code });
    if (r.ok) {
      setMsg({ text: 'Access granted.', bad: false });
      return setTimeout(() => location.reload(), 500);
    }
    setCode('');
    if (r.status === 410 || r.status === 429) {
      setStep('password');
      return setMsg({ text: String(r.j.message ?? 'Log in again.'), bad: true });
    }
    setMsg({ text: `${r.j.message ?? 'Wrong code.'}${r.j.attemptsLeft !== undefined ? ` ${r.j.attemptsLeft} attempts left.` : ''}`, bad: true });
  };

  const callMe = async () => {
    const r = await post('/api/auth/resend', {});
    if (r.ok) {
      setResendAt(Date.now() + 30_000);
      setMsg({ text: `Calling ${to} now. Listen for the code.`, bad: false });
    } else setMsg({ text: String(r.j.message ?? 'Try again shortly.'), bad: true });
  };

  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <main className="home" style={{ maxWidth: 520 }}>
      <div>
        <p className="g-kicker">Teacher view · two-step login</p>
        <h1 style={{ fontSize: 'clamp(40px, 7vw, 72px)' }}>{step === 'password' ? 'Sign in' : 'Check your phone'}</h1>
      </div>
      {!twofa && <p className="g-sub">Two-factor login is not configured on this deployment.</p>}
      {step === 'password' ? (
        <form onSubmit={submitPassword} className="g-choices">
          <label className="g-kicker" htmlFor="pw">
            Password
          </label>
          <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="g-choice" required maxLength={200} />
          <button className="btn btn-primary" disabled={busy || !password}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      ) : (
        <form onSubmit={submitCode} className="g-choices">
          <label className="g-kicker" htmlFor="code">
            6-digit code · expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </label>
          <input
            id="code"
            ref={codeRef}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{4,10}"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="g-choice mono"
            style={{ fontSize: 32, letterSpacing: '0.3em', textAlign: 'center' }}
            required
          />
          <button className="btn btn-primary" disabled={busy || code.length < 4 || left === 0}>
            {busy ? 'Verifying…' : 'Verify'}
          </button>
          <button type="button" className="btn" onClick={callMe} disabled={busy || resendIn > 0}>
            {resendIn > 0 ? `No SMS? Call me instead (${resendIn}s)` : 'No SMS? Call me instead'}
          </button>
        </form>
      )}
      {msg && (
        <p className={`feedback ${msg.bad ? 'bad' : 'good'}`} role="status">
          {msg.text}
        </p>
      )}
    </main>
  );
}
