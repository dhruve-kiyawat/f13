'use client';

import { useEffect, useRef, useState } from 'react';
import { postApi, type ApiPath } from '@/lib/client/assets';

type Step = 'access' | 'phone' | 'code';

/**
 * Two-factor login, one path for everyone:
 *  1. Access code (something you know): the teacher password, or the published demo code for judges.
 *  2. Your phone (something you have): Vonage Verify SMS, voice-call fallback.
 *  3. The code from the SMS. Only then is a session issued.
 */
export default function HostLogin({ twofa, demoCode }: { twofa: boolean; demoCode: string }) {
  const [step, setStep] = useState<Step>('access');
  const [access, setAccess] = useState('');
  const [phone, setPhone] = useState('+49');
  const [code, setCode] = useState('');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const codeRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
    if (step === 'phone') phoneRef.current?.focus();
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

  const submitAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/login', { password: access });
    if (!r.ok) return setMsg({ text: String(r.j.message ?? 'That code didn’t work.'), bad: true });
    setAccess('');
    if (r.j.step === 'done') return location.reload();
    setStep('phone');
  };
  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await post('/api/auth/phone', { phone: phone.replace(/[\s()-]/g, '') });
    if (r.status === 401) {
      setStep('access');
      return setMsg({ text: String(r.j.message ?? 'Enter the access code first.'), bad: true });
    }
    if (!r.ok) return setMsg({ text: String(r.j.message ?? 'Could not send a code.'), bad: true });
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
      setStep('access');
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
  const n = step === 'access' ? 1 : step === 'phone' ? 2 : 3;

  return (
    <main className="home" style={{ maxWidth: 560 }}>
      <div>
        <p className="g-kicker">Teacher view · two-step login · step {n} of 3</p>
        <h1 style={{ fontSize: 'clamp(40px, 7vw, 72px)' }}>{step === 'access' ? 'Sign in' : step === 'phone' ? 'Your phone' : 'Check your phone'}</h1>
      </div>

      {step === 'access' && (
        <form onSubmit={submitAccess} className="g-choices">
          <label className="g-kicker" htmlFor="access">
            Access code
          </label>
          <input id="access" type="password" autoComplete="current-password" value={access} onChange={(e) => setAccess(e.target.value)} className="g-choice" required maxLength={200} />
          {demoCode && (
            <p className="g-sub" style={{ fontSize: 15 }}>
              Judges: the demo access code is <b className="mono">{demoCode}</b>. Next you’ll verify your own phone by SMS.
            </p>
          )}
          <button className="btn btn-primary" disabled={busy || !access}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      )}

      {step === 'phone' && (
        <form onSubmit={submitPhone} className="g-choices">
          <label className="g-kicker" htmlFor="phone">
            Your phone number (international format)
          </label>
          <input id="phone" ref={phoneRef} type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="g-choice" required maxLength={20} placeholder="+49 151 2345678" />
          <button className="btn btn-primary" disabled={busy || phone.replace(/\D/g, '').length < 8}>
            {busy ? 'Sending…' : 'Text me a code'}
          </button>
          <p className="g-sub" style={{ fontSize: 14 }}>
            Vonage Verify: SMS first, then a voice call if it doesn’t arrive. Your number is only used to send this code.
          </p>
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
        </form>
      )}
      {!twofa && <p className="g-sub">Two-factor login is not configured on this deployment.</p>}
      {msg && (
        <p className={`feedback ${msg.bad ? 'bad' : 'good'}`} role="status">
          {msg.text}
        </p>
      )}
    </main>
  );
}
