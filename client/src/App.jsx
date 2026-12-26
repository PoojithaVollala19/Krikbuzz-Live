import { useEffect, useState } from 'react';
import { getStoredAuth, setUnauthorizedHandler } from './api/client';
import { useMatchSocket } from './hooks/useMatchSocket';
import AuthBar from './components/AuthBar';
import Scoreboard from './components/Scoreboard';
import BallFeed from './components/BallFeed';

export default function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const { match, balls, connectionState, loading, error, retry } = useMatchSocket('demo');

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuth({ token: null, user: null });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to match centre
      </a>

      <header className="app-header">
        <div className="app-header__inner">
          <h1 className="brand">Krikbuzz Live</h1>
          <span className="brand-sub">Real-time Match Centre</span>
        </div>
      </header>

      <main id="main-content" className="app-main" tabIndex={-1}>
        <AuthBar user={auth.user} onAuthChange={setAuth} />

        {loading && (
          <div className="card state-card" role="status" aria-live="polite">
            <p className="state-title">Loading live match…</p>
            <p className="muted">Fetching latest score and recent deliveries.</p>
          </div>
        )}

        {!loading && error && (
          <div className="card state-card state-card--error" role="alert">
            <p className="state-title">Could not connect to match</p>
            <p className="state-detail">{error}</p>
            <button type="button" className="btn-retry" onClick={retry}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && match && (
          <>
            <Scoreboard
              match={match}
              balls={balls}
              connectionState={connectionState}
            />
            <BallFeed balls={balls} />
          </>
        )}
      </main>
    </div>
  );
}
