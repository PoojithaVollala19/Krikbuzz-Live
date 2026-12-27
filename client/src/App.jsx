import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, getStoredAuth, setUnauthorizedHandler } from './api/client';
import { useMatchSocket } from './hooks/useMatchSocket';
import AuthBar from './components/AuthBar';
import HomePage from './components/HomePage';
import MatchPage from './components/MatchPage';
import ScoreStrip from './components/ScoreStrip';
import PredictPanel from './components/PredictPanel';
import LeaderboardPanel from './components/LeaderboardPanel';
import ChatPanel from './components/ChatPanel';
import AskPanel from './components/AskPanel';
import ScorecardPanel from './components/ScorecardPanel';
import MatchSummaryModal from './components/MatchSummaryModal';

const NAV_ITEMS = [
  { path: '/', shortLabel: 'Home', label: 'Home' },
  { path: '/match', shortLabel: 'Match', label: 'Match Centre' },
  { path: '/predict', shortLabel: 'Predict', label: 'Predict' },
  { path: '/leaderboard', shortLabel: 'Ranks', label: 'Leaderboard' },
  { path: '/chat', shortLabel: 'Chat', label: 'Fan Chat' },
  { path: '/ask', shortLabel: 'Ask', label: 'Ask Match' },
  { path: '/scorecard', shortLabel: 'Card', label: 'Scorecard' },
];

const VALID_PATHS = new Set(NAV_ITEMS.map((n) => n.path));

function normalizePath(pathname) {
  if (!pathname || pathname === '/') return '/';
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  return VALID_PATHS.has(cleaned) ? cleaned : '/';
}

function NavIcon({ path }) {
  switch (path) {
    case '/':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z" />
        </svg>
      );
    case '/match':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" />
        </svg>
      );
    case '/predict':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case '/leaderboard':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 20V10M12 20V4M18 20v-7" />
        </svg>
      );
    case '/chat':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 5h16v11H7l-3 3V5z" />
        </svg>
      );
    case '/ask':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01" />
        </svg>
      );
    case '/scorecard':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="1" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    default:
      return null;
  }
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    return document.documentElement.getAttribute('data-theme') || 'light';
  });
  const [currentPath, setCurrentPath] = useState(() =>
    normalizePath(window.location.pathname)
  );
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [summaryLoop, setSummaryLoop] = useState(null);
  const [predictionToast, setPredictionToast] = useState(null);

  const lastSummaryLoopRef = useRef(null);
  const seenScoredPredIdsRef = useRef(null);

  // Single persistent WebSocket connection kept above all pages
  const {
    match,
    balls,
    leaderboard,
    chatMessages,
    chatError,
    reloadChat,
    connectionState,
    loading,
    error,
    retry,
  } = useMatchSocket('demo');

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuth({ token: null, user: null });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath) => {
    const normalized = normalizePath(nextPath);
    if (window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setCurrentPath(normalized);
    window.scrollTo(0, 0);
  }, []);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('kb_theme', next);
    } catch (_) {}
  }

  // Show Match Summary modal when a match ends
  useEffect(() => {
    if (
      match &&
      match.status === 'completed' &&
      lastSummaryLoopRef.current !== match.loopNum
    ) {
      lastSummaryLoopRef.current = match.loopNum;
      setSummaryLoop(match.loopNum);
    }
  }, [match]);

  // Show toast when any of the logged-in user's predictions gets scored
  useEffect(() => {
    if (!auth.user) {
      seenScoredPredIdsRef.current = null;
      return;
    }

    let cancelled = false;
    apiFetch('/api/matches/demo/predictions')
      .then((data) => {
        if (cancelled) return;
        const preds = data.predictions || [];
        const scored = preds.filter((p) => p.points !== null && p.points !== undefined);

        if (seenScoredPredIdsRef.current === null) {
          seenScoredPredIdsRef.current = new Set(scored.map((p) => p.id));
          return;
        }

        const newlyScored = scored.find((p) => !seenScoredPredIdsRef.current.has(p.id));
        for (const p of scored) {
          seenScoredPredIdsRef.current.add(p.id);
        }

        if (newlyScored) {
          const text =
            newlyScored.actualRuns === null
              ? `Prediction scored (Inn ${newlyScored.innings} Ov ${newlyScored.over}): Over skipped • +0 pts`
              : `Prediction scored (Inn ${newlyScored.innings} Ov ${newlyScored.over}): Actual ${newlyScored.actualRuns} (${newlyScored.actualBucket}) • +${newlyScored.points} pts`;
          setPredictionToast({ id: newlyScored.id, text });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [auth.user, leaderboard]);

  useEffect(() => {
    if (!predictionToast) return;
    const t = setTimeout(() => setPredictionToast(null), 5000);
    return () => clearTimeout(t);
  }, [predictionToast]);

  const showScoreStrip = currentPath !== '/' && currentPath !== '/match';

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <header className="app-header">
        <div className="app-header__inner">
          <a
            href="/"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span className="brand-mark" aria-hidden="true" />
            <h1 className="brand">Krikbuzz Live</h1>
          </a>

          <div className="header-right">
            <button
              type="button"
              className="btn btn-theme"
              onClick={toggleTheme}
            >
              {theme === 'dark' ? 'Day Match' : 'Night Match'}
            </button>
          </div>
        </div>
      </header>

      {predictionToast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{predictionToast.text}</span>
          <button
            type="button"
            className="btn btn-outline btn-xs"
            onClick={() => setPredictionToast(null)}
          >
            Close
          </button>
        </div>
      )}

      <div className="app-body">
        <nav className="app-nav" aria-label="Primary navigation">
          <ul className="nav-list">
            {NAV_ITEMS.map((item) => {
              const isActive = currentPath === item.path;
              return (
                <li key={item.path}>
                  <a
                    href={item.path}
                    aria-current={isActive ? 'page' : undefined}
                    className={`nav-link${isActive ? ' nav-link--active' : ''}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(item.path);
                    }}
                  >
                    <NavIcon path={item.path} />
                    <span className="nav-label-short">{item.shortLabel}</span>
                    <span className="nav-label-full">{item.label}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <main id="main-content" className="app-main" tabIndex={-1}>
          {currentPath !== '/' && <AuthBar user={auth.user} onAuthChange={setAuth} />}

          {showScoreStrip && (
            <ScoreStrip
              match={match}
              connectionState={connectionState}
              onNavigate={navigate}
            />
          )}

          {currentPath === '/' && (
            <HomePage
              match={match}
              connectionState={connectionState}
              loading={loading}
              error={error}
              retry={retry}
              onNavigate={navigate}
            />
          )}

          {currentPath !== '/' && loading && (
            <div className="sb-card state-card" role="status" aria-live="polite">
              <p className="state-title">Loading live match…</p>
              <p className="sb-muted">Fetching latest scorebook and deliveries.</p>
            </div>
          )}

          {currentPath !== '/' && !loading && error && (
            <div className="sb-card state-card state-card--error" role="alert">
              <p className="state-title">Could not connect to match</p>
              <p className="state-detail">{error}</p>
              <button type="button" className="btn btn-accent" onClick={retry}>
                Retry
              </button>
            </div>
          )}

          {currentPath !== '/' && !loading && !error && match && (
            <div key={currentPath} className="page-view">
              {currentPath === '/match' && (
                <MatchPage
                  match={match}
                  balls={balls}
                  connectionState={connectionState}
                />
              )}
              {currentPath === '/predict' && (
                <PredictPanel
                  match={match}
                  user={auth.user}
                  leaderboard={leaderboard}
                />
              )}
              {currentPath === '/leaderboard' && (
                <LeaderboardPanel
                  leaderboard={leaderboard}
                  currentUser={auth.user}
                />
              )}
              {currentPath === '/chat' && (
                <ChatPanel
                  matchId={match.id}
                  messages={chatMessages}
                  chatError={chatError}
                  onReloadChat={reloadChat}
                  user={auth.user}
                  loadingMatch={loading}
                />
              )}
              {currentPath === '/ask' && <AskPanel matchId={match.id} />}
              {currentPath === '/scorecard' && <ScorecardPanel match={match} />}
            </div>
          )}
        </main>
      </div>

      {summaryLoop !== null && match && (
        <MatchSummaryModal
          matchId={match.id}
          loopNum={summaryLoop}
          onClose={() => setSummaryLoop(null)}
        />
      )}
    </div>
  );
}
