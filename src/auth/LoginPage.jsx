import { useState } from 'react';
import { useAuth } from './AuthProvider';
import { LOGO_DATA_URI } from '../brand';
import { Button, Field, Notice } from '../components/ui';
import { friendlyError } from '../api/errors';

export default function LoginPage() {
  const { signIn, sendReset } = useAuth();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signin') {
        const { error: err } = await signIn(email.trim(), password);
        if (err) throw err;
      } else {
        const { error: err } = await sendReset(email.trim());
        if (err) throw err;
        setSent(true);
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <img src={LOGO_DATA_URI} alt="" className="auth-logo" />
        <h1>DENHAM ELECTRICAL</h1>
        <p>Job sheets &amp; installation records</p>
      </div>
      <form className="auth-card" onSubmit={submit} noValidate>
        <h2>{mode === 'signin' ? 'Sign in' : 'Reset your password'}</h2>
        {mode === 'reset' && !sent && <p className="muted">Enter your email and we'll send you a link to set a new password.</p>}
        {error && <Notice tone="danger">{error}</Notice>}
        {sent ? (
          <Notice tone="success" title="Check your email">If an account exists for {email}, a reset link is on its way.</Notice>
        ) : (
          <>
            <Field label="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={setEmail} required autoFocus />
            {mode === 'signin' && (
              <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} required />
            )}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="btn-block">
              {mode === 'signin' ? 'Sign in' : 'Send reset link'}
            </Button>
          </>
        )}
        <button type="button" className="link-btn center" onClick={() => { setMode(mode === 'signin' ? 'reset' : 'signin'); setSent(false); setError(''); }}>
          {mode === 'signin' ? 'Forgot your password?' : 'Back to sign in'}
        </button>
      </form>
      <p className="auth-foot">Accounts are created by the office. Contact your administrator if you need access.</p>
    </div>
  );
}

export function SetPasswordPage() {
  const { setPassword } = useAuth();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (pw.length < 8) { setError('Use at least 8 characters.'); return; }
    if (pw !== pw2) { setError("The passwords don't match."); return; }
    setBusy(true);
    const { error: err } = await setPassword(pw);
    setBusy(false);
    if (err) setError(friendlyError(err));
  }

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <img src={LOGO_DATA_URI} alt="" className="auth-logo" />
        <h1>DENHAM ELECTRICAL</h1>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <h2>Set your password</h2>
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="New password" type="password" autoComplete="new-password" value={pw} onChange={setPw} required hint="At least 8 characters" />
        <Field label="Confirm password" type="password" autoComplete="new-password" value={pw2} onChange={setPw2} required />
        <Button type="submit" variant="primary" size="lg" loading={busy} className="btn-block">Save password</Button>
      </form>
    </div>
  );
}
