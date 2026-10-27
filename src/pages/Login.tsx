import { useState, type FormEvent } from 'react';
import { loginMobile, loginMobileVerify, saveSession, sendOtpEmail, sessionFromVerifyResponse, verifyOtpEmail } from '../auth';
import type { Session } from '../types';

type Channel = 'email' | 'mobile';

/** OTP sign-in by email or mobile: the same flow Lighthouse Pro uses. */
export function Login({ onSignedIn, notice }: { onSignedIn: (s: Session) => void; notice?: string }) {
  const [channel, setChannel] = useState<Channel>('email');
  const [contact, setContact] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); } finally { setBusy(false); }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (!sent) {
        await (channel === 'email' ? sendOtpEmail(contact.trim()) : loginMobile(contact.trim()));
        setSent(true);
        return;
      }
      const res = await (channel === 'email' ? verifyOtpEmail(contact.trim(), otp.trim()) : loginMobileVerify(contact.trim(), otp.trim()));
      const session = sessionFromVerifyResponse(res);
      saveSession(session);
      onSignedIn(session);
    });
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand" style={{ padding: 0, border: 0 }}>
          <div className="logo"><Star /></div>
          <div><b style={{ color: 'var(--ink)' }}>Northstar Metrics</b><span style={{ color: 'var(--mut)' }}>Alyve Health</span></div>
        </div>
        <h1>Sign in</h1>
        <p>{sent ? `Enter the code we sent to ${contact}.` : 'We will send a one-time code to verify it is you.'}</p>
        {notice && <div className="err">{notice}</div>}
        {!sent && (
          <div className="seg" style={{ marginBottom: 12 }}>
            {(['email', 'mobile'] as const).map((c) => (
              <button key={c} type="button" className={c === channel ? 'on' : ''} onClick={() => { setChannel(c); setContact(''); }}>{c === 'email' ? 'Email' : 'Mobile'}</button>
            ))}
          </div>
        )}
        <input type={channel === 'email' ? 'email' : 'tel'} required disabled={sent} placeholder={channel === 'email' ? 'you@company.com' : 'Mobile number'} value={contact} onChange={(e) => setContact(e.target.value)} />
        {sent && <input type="text" inputMode="numeric" required autoFocus placeholder="One-time code" value={otp} onChange={(e) => setOtp(e.target.value)} />}
        {error && <div className="err">{error}</div>}
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Please wait…' : sent ? 'Verify and sign in' : 'Send code'}</button>
        {sent && <button type="button" className="link" onClick={() => { setSent(false); setOtp(''); setError(null); }}>Use a different {channel}</button>}
      </form>
    </div>
  );
}

export function Star() {
  return (
    <svg width="20" height="20" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 8l6 16.4L55 25.6 41.4 36l4.8 17L32 43.6 17.8 53l4.8-17L9 25.6l17-1.2z" fill="#1e1b4b" />
    </svg>
  );
}
