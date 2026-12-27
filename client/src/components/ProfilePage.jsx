import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api/client';
import AuthBar from './AuthBar';

export default function ProfilePage({ user, onAuthChange, match, leaderboard, onNavigate }) {
  const [predictions, setPredictions] = useState([]);
  const [loadingPreds, setLoadingPreds] = useState(false);
  const [predsError, setPredsError] = useState(null);

  const matchId = match?.id || 'demo';

  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    let cancelled = false;
    setLoadingPreds(true);
    setPredsError(null);
    apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`)
      .then((data) => {
        if (!cancelled) {
          setPredictions(Array.isArray(data.predictions) ? data.predictions : []);
        }
      })
      .catch((err) => {
        if (!cancelled) setPredsError(err.message || 'Could not load prediction history');
      })
      .finally(() => {
        if (!cancelled) setLoadingPreds(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, matchId, match?.loopNum, match?.legalBalls]);

  const myStats = useMemo(() => {
    if (!user || !Array.isArray(leaderboard)) return null;
    return leaderboard.find((row) => row.userId === user.id) || null;
  }, [user, leaderboard]);

  return (
    <section className="page-shell page-enter" aria-label="Account and profile">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Fan Account &amp; Stats</p>
          <h2 className="page-title">Profile &amp; Standing</h2>
        </div>
        {user && (
          <a
            href="/predict"
            className="btn-secondary"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/predict');
            }}
          >
            Open Predictions
          </a>
        )}
      </header>

      <div className="profile-layout">
        <div className="profile-auth-column">
          <AuthBar user={user} onAuthChange={onAuthChange} />

          {user && (
            <div className="broadcast-panel profile-summary-panel">
              <div className="panel-header-inline">
                <h3 className="panel-title">Season Snapshot</h3>
                <span className="role-pill">{user.role}</span>
              </div>

              <div className="profile-metrics-grid">
                <div className="metric-tile">
                  <span className="metric-label">Current Rank</span>
                  <strong className="metric-value">
                    {myStats ? `#${myStats.rank}` : '—'}
                  </strong>
                </div>
                <div className="metric-tile">
                  <span className="metric-label">Total Points</span>
                  <strong className="metric-value">
                    {myStats ? myStats.points : 0}
                  </strong>
                </div>
                <div className="metric-tile">
                  <span className="metric-label">Exact Calls</span>
                  <strong className="metric-value">
                    {myStats ? `${myStats.correct}/${myStats.total}` : '0/0'}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="broadcast-panel profile-history-column">
          <div className="panel-header-inline">
            <h3 className="panel-title">Prediction History</h3>
            <span className="panel-meta">
              {user ? `${predictions.length} entries` : 'Sign in required'}
            </span>
          </div>

          {!user ? (
            <div className="state-banner">
              <p>
                Sign in or create a free fan account on the left to track your over-by-over predictions and climb the match leaderboard.
              </p>
            </div>
          ) : loadingPreds && predictions.length === 0 ? (
            <div className="skeleton-list" aria-busy="true">
              <div className="skeleton-row" />
              <div className="skeleton-row" />
              <div className="skeleton-row" />
            </div>
          ) : predsError ? (
            <p className="error-text" role="alert">{predsError}</p>
          ) : predictions.length === 0 ? (
            <div className="state-banner">
              <p>No predictions placed yet for this match.</p>
              <a
                href="/predict"
                className="btn-primary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/predict');
                }}
              >
                Make Your First Pick
              </a>
            </div>
          ) : (
            <ul className="history-list">
              {predictions.map((p) => {
                const settled = p.points !== null && p.points !== undefined;
                return (
                  <li key={p.id} className="history-item">
                    <div>
                      <strong className="history-title">
                        Loop #{p.loopNum} · Innings {p.innings} · Over {p.over}
                      </strong>
                      <span className="history-sub">
                        Picked <strong>{p.bucket}</strong> runs
                        {p.actualRuns != null ? ` · Actual ${p.actualRuns} runs` : ''}
                      </span>
                    </div>
                    <span
                      className={`points-badge ${
                        !settled
                          ? 'is-pending'
                          : p.points === 10
                            ? 'is-exact'
                            : p.points > 0
                              ? 'is-near'
                              : 'is-miss'
                      }`}
                    >
                      {settled ? `${p.points} pts` : 'Pending'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
