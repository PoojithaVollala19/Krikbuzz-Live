import { useEffect, useRef, useState } from 'react';
import { getStoredAuth, setUnauthorizedHandler } from './api/client';
import { useMatchSocket } from './hooks/useMatchSocket';
import IntroOverlay from './components/IntroOverlay';
import AuthBar from './components/AuthBar';
import Scoreboard from './components/Scoreboard';
import BallFeed from './components/BallFeed';
import PredictPanel from './components/PredictPanel';
import LeaderboardPanel from './components/LeaderboardPanel';
import ChatPanel from './components/ChatPanel';
import AskPanel from './components/AskPanel';
import ScorecardPanel from './components/ScorecardPanel';
import MatchSummaryModal from './components/MatchSummaryModal';

const INTRO_SESSION_KEY = 'kb_intro_seen';

const TABS = [
  { id: 'feed', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
  { id: 'scorecard', label: 'Scorecard' },
];

function TabIcon({ id }) {
  switch (id) {
    case 'feed':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" />
        </svg>
      );
    case 'predict':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'leaderboard':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 20V10M12 20V4M18 20v-7" />
        </svg>
      );
    case 'chat':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 5h16v11H7l-3 3V5z" />
        </svg>
      );
    case 'ask':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01" />
        </svg>
      );
    case 'scorecard':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    default:
      return null;
  }
}

export default function App() {
  const [showIntro, setShowIntro] = useState(() => {
    try {
      return sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
    } catch (_) {
      return false;
    }
  });
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [activeTab, setActiveTab] = useState('feed');
  const [summaryLoop, setSummaryLoop] = useState(null);
  const lastSummaryLoopRef = useRef(null);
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
    if (
      match &&
      match.status === 'completed' &&
      lastSummaryLoopRef.current !== match.loopNum
    ) {
      lastSummaryLoopRef.current = match.loopNum;
      setSummaryLoop(match.loopNum);
    }
  }, [match]);

  function dismissIntro() {
    try {
      sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch (_) {}
    setShowIntro(false);
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to match centre
      </a>

      {showIntro && <IntroOverlay onDismiss={dismissIntro} />}

      <header className="app-header">
        <div className="app-header__inner">
          <h1 className="brand">Krikbuzz Live</h1>
          <span className="brand-sub">Night Stadium</span>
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

            <nav className="tabs-nav" aria-label="Match sections">
              <div className="tabs-bar" role="tablist">
                {TABS.map((tab) => (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls={`panel-${tab.id}`}
                    className={`tab-btn${activeTab === tab.id ? ' tab-btn--active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <TabIcon id={tab.id} />
                    <span className="tab-btn__label">{tab.label}</span>
                  </button>
                ))}
              </div>
            </nav>

            <div
              key={activeTab}
              id={`panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              className="tab-panel"
            >
              {activeTab === 'feed' && <BallFeed balls={balls} />}
              {activeTab === 'predict' && (
                <PredictPanel
                  match={match}
                  user={auth.user}
                  leaderboard={leaderboard}
                />
              )}
              {activeTab === 'leaderboard' && (
                <LeaderboardPanel
                  leaderboard={leaderboard}
                  currentUser={auth.user}
                />
              )}
              {activeTab === 'chat' && (
                <ChatPanel
                  matchId={match.id}
                  messages={chatMessages}
                  chatError={chatError}
                  onReloadChat={reloadChat}
                  user={auth.user}
                  loadingMatch={loading}
                />
              )}
              {activeTab === 'ask' && <AskPanel matchId={match.id} />}
              {activeTab === 'scorecard' && <ScorecardPanel match={match} />}
            </div>
          </>
        )}
      </main>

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
