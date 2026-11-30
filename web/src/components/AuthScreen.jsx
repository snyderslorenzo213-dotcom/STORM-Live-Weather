import React, { useState } from 'react';
import Avatar from './Avatar';
import { useApp } from '../state/AppContext';

export default function AuthScreen() {
  const { login, register, toast } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '', displayName: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await login(form.email.trim(), form.password);
        toast('Welcome back.', 'ok');
      } else {
        await register({ email: form.email.trim(), password: form.password, displayName: form.displayName.trim() || 'Friend' });
        toast('Your private EVA account is ready.', 'ok');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <section className="auth-art">
        <div className="avatar-glow" style={{ inset: '18%' }} />
        <div className="auth-art-inner">
          <div className="row" style={{ gap: 12 }}>
            <div className="brand-mark" />
            <div>
              <div className="brand-name" style={{ fontSize: 20 }}>EVA</div>
              <div className="brand-sub">Personal AI Companion</div>
            </div>
          </div>
          <div className="hero-avatar">
            <Avatar state="idle" size={330} appearance={{}} />
          </div>
          <h1 className="h1" style={{ fontSize: 34 }}>
            She remembers,
            <br />
            <em style={{ fontStyle: 'normal', background: 'linear-gradient(100deg,#d8b4fe,#7dd3fc)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
              reasons and listens.
            </em>
          </h1>
          <p className="soft" style={{ maxWidth: 420 }}>
            Cloud intelligence now, offline models when you install one. Your conversations, memories and files stay private to your account.
          </p>
        </div>
      </section>

      <section className="auth-panel">
        <div style={{ maxWidth: 380, width: '100%', margin: '0 auto' }}>
          <div className="eyebrow">{mode === 'login' ? 'Sign in' : 'Create account'}</div>
          <h2 className="h1" style={{ fontSize: 28, marginTop: 6 }}>
            {mode === 'login' ? 'Welcome back' : 'Meet EVA'}
          </h2>
          <p className="soft small" style={{ marginTop: 6 }}>
            {mode === 'login' ? 'Your private space for conversations and memory.' : 'One account, your data only. No sharing, no tracking.'}
          </p>

          <form className="auth-form" onSubmit={submit}>
            {mode === 'register' ? (
              <div className="field">
                <label htmlFor="name">Your name</label>
                <input
                  id="name"
                  className="input"
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  placeholder="How should EVA address you?"
                  autoComplete="name"
                />
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />
            </div>

            {error ? <div className="notice bad">{error}</div> : null}

            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create my account'}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>
                New here?{' '}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode('register')} style={{ padding: 0 }}>
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode('login')} style={{ padding: 0 }}>
                  Sign in
                </button>
              </>
            )}
          </div>

          <p className="tiny muted" style={{ marginTop: 26 }}>
            Passwords are hashed with bcrypt. Sessions use httpOnly cookies. API keys are encrypted at rest and never sent to the browser.
          </p>
        </div>
      </section>
    </div>
  );
}
