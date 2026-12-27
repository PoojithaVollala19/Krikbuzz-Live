import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, getStoredAuth, setUnauthorizedHandler } from './api/client';
import { useMatchSocket } from './hooks/useMatchSocket';
import CinematicIntro from './components/CinematicIntro';
import HomePage from './components/HomePage';
import MatchPage from './components/MatchPage';
import MatchesPage from './components/MatchesPage';
import ScoreStrip from './components/ScoreStrip';
import PredictPanel from './components/PredictPanel';
import LeaderboardPanel from './components/LeaderboardPanel';
import ChatPanel from './components/ChatPanel';
import AskPanel from './components/AskPanel';
import ScorecardPanel from './components/ScorecardPanel';
import ProfilePage from './components/ProfilePage';
import MatchSummaryModal from './components/MatchSummaryModal';

const NAV_ITEMS = [
  { path: '/', label: 'Home', shortLabel: 'Home' },
  { path: '/match', label: 'Live Centre', shortLabel: 'Live' },
  { path: '/matches', label: 'Matches', shortLabel: 'Matches' },
  { path: '/predict', label: 'Predictions', shortLabel: 'Predict' },
  { path: '/leaderboard', label: 'Leaderboard', shortLabel: 'Ranks' },
  { path: '/chat', label: 'Fan Zone', shortLabel: 'Chat' },
  { path: '/ask', label: 'Ask Match', shortLabel: 'Ask' },
  { path: '/scorecard', label: 'Scorecard', shortLabel: 'Card' },
  { path: '/profile', label: 'Profile', shortLabel: 'Profile' },
];

const MOBILE_PRIMARY_PATHS = ['/', '/match', '/predict', '/chat'];
const VALID_PATHS = new Set(NAV_ITEMS.map((n) => n.path));
const INTRO_STORAGE_KEY = 'kb_intro_seen_v1';

function normalizePath(pathname) {
  if (!pathname || pathname === '/') return '/';
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  return VALID_PATHS.has(cleaned) ? cleaned : '/';
}

function NavIcon({ path }) {
  switch (path) {
    case '/':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z" />
        </svg>
      );
    case '/match':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="3.5" />
          <path d="M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13" />
        </svg>
      );
    case '/matches':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M8 10h8M8 14h5" />
        </svg>
      );
    case '/predict':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case '/leaderboard':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 20V11M12 20V5M18 20v-7" />
        </svg>
      );
    case '/chat':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 5h16v11H8l-4 3V5z" />
        </svg>
      );
    case '/ask':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01" />
        </svg>
      );
    case '/scorecard':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    case '/profile':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      );
    default:
      return null;
  }
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    return document.documentElement.getAttribute('data-theme') || 'dark';
  });
  const [showIntro, setShowIntro] = useState(() => {
    try {
      return sessionStorage.getItem(INTRO_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currentPath, setCurrentPath] = useState(() =>
    normalizePath(window.location.pathname)
  );
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [summaryLoop, setSummaryLoop] = useState(null);
  const [predictionToast, setPredictionToast] = useState(null);

  const lastSummaryLoopRef = useRef(null);
  const seenScoredPredIdsRef = useRef(null);

  // Persistent single WebSocket above all pages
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
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0b1116' : '#f7f4ec');
    }
  }, [theme]);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
      setMobileMenuOpen(false);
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
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  }, []);

  function finishIntro(goToMatch = false) {
    try {
      sessionStorage.setItem(INTRO_STORAGE_KEY, '1');
    } catch (_) {}
    setShowIntro(false);
    if (goToMatch) {
      navigate('/match');
    }
  }

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('kb_theme', next);
    } catch (_) {}
  }

  // Open Match Summary modal when a match finishes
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

  // Prediction scored toast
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
        const scored = preds.filter(
          (p) => p.points !== null && p.points !== undefined
        );

        if (seenScoredPredIdsRef.current === null) {
          seenScoredPredIdsRef.current = new Set(scored.map((p) => p.id));
          return;
        }

        const newlyScored = scored.find(
          (p) => !seenScoredPredIdsRef.current.has(p.id)
        );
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

  const showScoreStrip =
    currentPath !== '/' &&
    currentPath !== '/match' &&
    currentPath !== '/matches';

  const requiresLiveMatch =
    currentPath === '/match' ||
    currentPath === '/predict' ||
    currentPath === '/chat' ||
    currentPath === '/ask' ||
    currentPath === '/scorecard';

  const isDrawerRouteActive = !MOBILE_PRIMARY_PATHS.includes(currentPath);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      {showIntro && (
        <CinematicIntro
          onEnter={() => finishIntro(true)}
          onSkip={() => finishIntro(false)}
        />
      )}

      {/* Top Broadcast Header */}
      <header className="broadcast-header">
        <div className="broadcast-header__inner">
          <a
            href="/"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span className="brand-ball" aria-hidden="true" />
            <span className="brand-wordmark">
              KRIKBUZZ <span className="brand-wordmark__accent">LIVE</span>
            </span>
          </a>

          {/* Desktop Navigation */}
          <nav className="desktop-nav" aria-label="Primary navigation">
            <ul className="desktop-nav__list">
              {NAV_ITEMS.filter((item) => item.path !== '/profile').map((item) => {
                const isActive = currentPath === item.path;
                return (
                  <li key={item.path}>
                    <a
                      href={item.path}
                      aria-current={isActive ? 'page' : undefined}
                      className={`desktop-nav__link${isActive ? ' is-active' : ''}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(item.path);
                      }}
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'Daylight Arena light' : 'Night Stadium dark'} theme`}
            >
              <span className="theme-dot" aria-hidden="true" />
              <span className="theme-toggle-text">
                {theme === 'dark' ? 'Night Stadium' : 'Daylight Arena'}
              </span>
            </button>

            <a
              href="/profile"
              aria-current={currentPath === '/profile' ? 'page' : undefined}
              className={`profile-pill-btn${currentPath === '/profile' ? ' is-active' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                navigate('/profile');
              }}
            >
              <NavIcon path="/profile" />
              <span>{auth.user ? auth.user.name : 'Sign In'}</span>
            </a>
          </div>
        </div>
      </header>

      {predictionToast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{predictionToast.text}</span>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setPredictionToast(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <main id="main-content" className="app-main" tabIndex={-1}>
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
            balls={balls}
            leaderboard={leaderboard}
            connectionState={connectionState}
            loading={loading}
            error={error}
            retry={retry}
            onNavigate={navigate}
          />
        )}

        {currentPath === '/matches' && (
          <MatchesPage liveMatch={match} onNavigate={navigate} />
        )}

        {currentPath === '/leaderboard' && (
          <LeaderboardPanel
            leaderboard={leaderboard}
            currentUser={auth.user}
          />
        )}

        {currentPath === '/profile' && (
          <ProfilePage
            user={auth.user}
            onAuthChange={setAuth}
            match={match}
            leaderboard={leaderboard}
            onNavigate={navigate}
          />
        )}

        {requiresLiveMatch && loading && (
          <section className="page-shell">
            <div className="skeleton-card" aria-busy="true" aria-label="Loading live match" />
          </section>
        )}

        {requiresLiveMatch && !loading && error && (
          <section className="page-shell">
            <div className="state-banner state-banner--error" role="alert">
              <p>Could not connect to match: {error}</p>
              <button type="button" className="btn-primary" onClick={retry}>
                Retry
              </button>
            </div>
          </section>
        )}

        {requiresLiveMatch && !loading && !error && match && (
          <>
            {currentPath === '/match' && (
              <MatchPage
                match={match}
                balls={balls}
                connectionState={connectionState}
                onNavigate={navigate}
              />
            )}
            {currentPath === '/predict' && (
              <PredictPanel
                match={match}
                user={auth.user}
                leaderboard={leaderboard}
                onNavigate={navigate}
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
                onNavigate={navigate}
              />
            )}
            {currentPath === '/ask' && <AskPanel matchId={match.id} />}
            {currentPath === '/scorecard' && <ScorecardPanel match={match} />}
          </>
        )}
      </main>

      {/* Mobile Drawer Menu for secondary pages */}
      {mobileMenuOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        >
          <nav
            className="mobile-drawer"
            aria-label="More pages"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-drawer__head">
              <strong>All Matchday Sections</strong>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setMobileMenuOpen(false)}
              >
                Close
              </button>
            </div>

            <ul className="mobile-drawer__list">
              {NAV_ITEMS.map((item) => {
                const isActive = currentPath === item.path;
                return (
                  <li key={item.path}>
                    <a
                      href={item.path}
                      aria-current={isActive ? 'page' : undefined}
                      className={`mobile-drawer__link${isActive ? ' is-active' : ''}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(item.path);
                      }}
                    >
                      <NavIcon path={item.path} />
                      <span>{item.label}</span>
                    </a>
                  </li>
                );
              })}
            </ul>

            <div className="mobile-drawer__footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowIntro(true);
                }}
              >
                Replay Stadium Intro
              </button>
            </div>
          </nav>
        </div>
      )}

      {/* Compact Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.filter((item) => MOBILE_PRIMARY_PATHS.includes(item.path)).map(
          (item) => {
            const isActive = currentPath === item.path;
            return (
              <a
                key={item.path}
                href={item.path}
                aria-current={isActive ? 'page' : undefined}
                className={`mobile-bottom-nav__item${isActive ? ' is-active' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(item.path);
                }}
              >
                <NavIcon path={item.path} />
                <span>{item.shortLabel}</span>
              </a>
            );
          }
        )}

        <button
          type="button"
          className={`mobile-bottom-nav__item${
            isDrawerRouteActive || mobileMenuOpen ? ' is-active' : ''
          }`}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span>More</span>
        </button>
      </nav>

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
