import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { USE_MOCK_API } from '../api/client';
import { DEMO_ACCOUNT } from '../api/mock/accounts';
import { useAuth } from '../auth/AuthContext';
import { PRODUCT_NAME } from '../constants';
import type { LoginLocationState } from '../types';

export function Login() {
  const { status, signIn } = useAuth();
  const location = useLocation();
  const from = (location.state as LoginLocationState | null)?.from ?? '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `Sign in · ${PRODUCT_NAME} Admin`;
  }, []);

  if (status === 'signed-in') return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await signIn({ email: email.trim(), password });
      // AuthContext now reports signed-in, and the redirect above takes over.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again.');
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setEmail(DEMO_ACCOUNT.email);
    setPassword(DEMO_ACCOUNT.password);
    setError(null);
  };

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={submit} noValidate>
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">LnF</span>
          <span className="auth-brand-name">{PRODUCT_NAME} Admin</span>
        </div>
        <h1 className="auth-title">Sign in</h1>
        <p className="auth-sub">Use your venue admin account to see your lost &amp; found dashboard.</p>

        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
            required
            autoFocus
          />
        </label>

        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            required
          />
        </label>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>

        {USE_MOCK_API && (
          <div className="demo-hint">
            <p>
              Demo mode: sign in as <strong>{DEMO_ACCOUNT.email}</strong> with password{' '}
              <strong>{DEMO_ACCOUNT.password}</strong>.
            </p>
            <button type="button" className="link-btn" onClick={fillDemo} disabled={submitting}>
              Fill in demo account
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
