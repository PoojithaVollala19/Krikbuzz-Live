import { useState } from 'react';
import { apiFetch, clearStoredAuth, saveStoredAuth } from '../api/client';

export default function AuthBar({ user, onAuthChange }) {
  const [mode, setMode] = useState(null); // null | 'login' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function openMode(nextMode) {
    setMode((prev) => (prev === nextMode ? null : nextMode));
    setError('');
  }

  function handleLogout() {
    clearStoredAuth();
    onAuthChange({ token: null, user: null });
    setMode(null);
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Please enter your name.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? { email: trimmedEmail, password, name: name.trim() }
          : { email: trimmedEmail, password };

      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: payload,
        token: null,
      });

      saveStoredAuth(data.token, data.user);
      onAuthChange({ token: data.token, user: data.user });
      setMode(null);
      setPassword('');
      setName('');
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (user) {
    return (
      <section className="card auth-bar" aria-label="Account">
        <div className="auth-bar__row">
          <p className="auth-status">
            Signed in as <strong>{user.name}</strong>{' '}
            <span className="role-tag">{user.role}</span>
          </p>
          <button type="button" className="btn-secondary" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card auth-bar" aria-label="Account">
      <div className="auth-bar__row">
        <p className="auth-status muted">Watching as guest</p>
        <div className="auth-actions">
          <button
            type="button"
            className="btn-secondary"
            aria-expanded={mode === 'login'}
            onClick={() => openMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            className="btn-primary"
            aria-expanded={mode === 'signup'}
            onClick={() => openMode('signup')}
          >
            Sign up
          </button>
        </div>
      </div>

      {mode && (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-form__header">
            <h2 className="section-title">
              {mode === 'signup' ? 'Create account' : 'Log in'}
            </h2>
            <button
              type="button"
              className="btn-link"
              onClick={() => openMode(mode === 'signup' ? 'login' : 'signup')}
            >
              {mode === 'signup' ? 'Have an account? Log in' : 'New here? Sign up'}
            </button>
          </div>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          {mode === 'signup' && (
            <div className="auth-field">
              <label htmlFor="auth-name">Name</label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="auth-password">Password</label>
            <span id="auth-password-hint" className="field-hint">
              At least 8 characters
            </span>
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={8}
              aria-describedby="auth-password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <div className="auth-form__actions">
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Log in'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => openMode(mode)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
