'use client';

import { useEffect, useRef, useState } from 'react';
import { postApi, type ApiPath } from '@/lib/client/assets';

type Mode = 'demo' | 'phone' | 'teacher';
type Step = 'start' | 'code';

/**
 * Three ways in:
 *  - Demo code (judges, on stage): the published demo code → 30-min demo session.
 *  - Use my phone: real Vonage Verify SMS (→ voice) to *your* number → 30-min demo session.
 *  - Teacher login: password + SMS to the registered teacher phone → 4-h host session.
 */
export default function HostLogin({ twofa, demoCode }: { twofa: boolean; demoCode: string }) {
  const [mode, setMode] = useState<Mode>(demoCode ? 'demo' : 'phone');
  const [step, setStep] = useState<Step>('start');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('+49');
  const [demo, setDemo] = useState(demoCode);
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

  const post = async (url: ApiPath, body: unknown) => {
    setBusy(true);
    try {
      const r = await postApi(url, body);
      return { ok: r.ok, status: r.status, j: (await r.json().catch(() => ({}))) as Record<string, unknown> };
    } finally {
      setBusy(false);
    }
  };

  const toCodeStep = (j: Record<string, unknown>) => {
    setTo(String(j.to ?? ''));
    setExpiresAt(Date.now() + Number(j.expiresInSec ?? 300) * 1000);
    setResendAt(Date.now() + Number(j.resendInSec ?? 30) * 1000);
    setStep('code');
    setMsg({ text: `We sent a 6-digit code by SMS to ${j.to}.`, bad: false });
  };

  const submitDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/demo', { code: demo });
    if (r.ok) return location.reload();
    setMsg({ text: String(r.j.message ?? 'That didn’t work.'), bad: true });
  };
  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/phone', { phone: phone.replace(/[\s()-]/g, '') });
    if (!r.ok) return setMsg({ text: String(r.j.message ?? 'Could not send a code.'), bad: true });
    toCodeStep(r.j);
  };
  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/login', { password });
    if (!r.ok) return setMsg({ text: String(r.j.message ?? 'That didn’t work.'), bad: true });
    setPassword('');
    if (r.j.step === 'done') return location.reload();
    toCodeStep(r.j);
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
      setStep('start');
      return setMsg({ text: String(r.j.message ?? 'Start again.'), bad: true });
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
  const tabs: { id: Mode; label: string; hint: string }[] = [
    ...(demoCode ? [{ id: 'demo' as Mode, label: 'Demo code', hint: 'Fastest, for judges' }] : []),
    { id: 'phone', label: 'Use my phone', hint: 'Real SMS 2FA, any phone' },
    { id: 'teacher', label: 'Teacher login', hint: 'Password + teacher’s phone' },
  ];

  return (
    <main className="home" style={{ maxWidth: 560 }}>
      <div>
        <p className="g-kicker">Teacher view · two-step login</p>
        <h1 style={{ fontSize: 'clamp(40px, 7vw, 72px)' }}>{step === 'start' ? 'Sign in' : 'Check your phone'}</h1>
      </div>

      {step === 'start' && (
        <div className="login-tabs" role="tablist" aria-label="How do you want to sign in?">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={mode === t.id} className={`login-tab ${mode === t.id ? 'on' : ''}`} onClick={() => { setMode(t.id); setMsg(null); }}>
              <b>{t.label}</b>
              <span>{t.hint}</span>
            </button>
          ))}
        </div>
      )}

      {step === 'start' && mode === 'demo' && (
        <form onSubmit={submitDemo} className="g-choices">
          <label className="g-kicker" htmlFor="demo">
            Demo code
          </label>
          <input id="demo" inputMode="numeric" maxLength={20} value={demo} onChange={(e) => setDemo(e.target.value)} className="g-choice mono" style={{ fontSize: 28, letterSpacing: '0.3em', textAlign: 'center' }} />
          <button className="btn btn-yellow" disabled={busy || !demo}>
            {busy ? 'Checking…' : 'Open the demo class view'}
          </button>
          <p className="g-sub" style={{ fontSize: 14 }}>
            Demo access is a 30-minute session for judges. Want to see the real two-step login? Choose “Use my phone”.
          </p>
        </form>
      )}

      {step === 'start' && mode === 'phone' && (
        <form onSubmit={submitPhone} className="g-choices">
          <label className="g-kicker" htmlFor="phone">
            Your phone number (international format)
          </label>
          <input id="phone" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="g-choice" required maxLength={20} placeholder="+49 151 2345678" />
          <button className="btn btn-primary" disabled={busy || !twofa || phone.replace(/\D/g, '').length < 8}>
            {busy ? 'Sending…' : 'Text me a code'}
          </button>
          <p className="g-sub" style={{ fontSize: 14 }}>
            Real Vonage Verify: SMS first, a voice call if it doesn’t arrive. Your number is only used to send this code.
          </p>
        </form>
      )}

      {step === 'start' && mode === 'teacher' && (
        <form onSubmit={submitPassword} className="g-choices">
          <label className="g-kicker" htmlFor="pw">
            Password
          </label>
          <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="g-choice" required maxLength={200} />
          <button className="btn btn-primary" disabled={busy || !password}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      )}

      {step === 'code' && (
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
          <button type="button" className="btn btn-ghost" onClick={() => { setStep('start'); setMsg(null); }}>
            ← Use a different option
          </button>
        </form>
      )}
      {!twofa && mode !== 'demo' && step === 'start' && <p className="g-sub">Two-factor login is not configured on this deployment.</p>}
      {msg && (
        <p className={`feedback ${msg.bad ? 'bad' : 'good'}`} role="status">
          {msg.text}
        </p>
      )}
    </main>
  );
}
