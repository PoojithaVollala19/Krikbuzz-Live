import { useEffect, useState } from 'react';
import { getStoredAuth, setUnauthorizedHandler } from './api/client';
import { useMatchSocket } from './hooks/useMatchSocket';
import AuthBar from './components/AuthBar';
import Scoreboard from './components/Scoreboard';
import BallFeed from './components/BallFeed';
import PredictPanel from './components/PredictPanel';
import LeaderboardPanel from './components/LeaderboardPanel';
import ChatPanel from './components/ChatPanel';
import AskPanel from './components/AskPanel';

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Ranks' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

export default function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [activeTab, setActiveTab] = useState('feed');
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

            <div className="tabs-bar" role="tablist" aria-label="Match sections">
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
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              id={`panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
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
            </div>
          </>
        )}
      </main>
    </div>
  );
}
