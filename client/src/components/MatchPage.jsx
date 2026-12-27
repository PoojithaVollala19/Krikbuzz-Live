import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import Scoreboard from './Scoreboard';
import BallFeed from './BallFeed';

export default function MatchPage({ match, balls, connectionState, onNavigate }) {
  const [selectedBall, setSelectedBall] = useState(null);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [playerStats, setPlayerStats] = useState(null);
  const [loadingPlayer, setLoadingPlayer] = useState(false);

  const activeBall = selectedBall
    ? balls.find((b) => b.seq === selectedBall.seq) || selectedBall
    : null;

  useEffect(() => {
    if (!selectedPlayer || !match) {
      setPlayerStats(null);
      return;
    }

    let cancelled = false;
    setLoadingPlayer(true);

    apiFetch(
      `/api/matches/${encodeURIComponent(match.id)}/scorecard?loop=${match.loopNum}`,
      { token: null }
    )
      .then((data) => {
        if (cancelled) return;
        const inningsList = data.innings || [];
        const currentInn =
          inningsList.find((i) => i.innings === match.currentInnings) ||
          inningsList[inningsList.length - 1];

        let found = null;
        if (currentInn) {
          if (selectedPlayer.role === 'batter') {
            found = currentInn.batters.find((b) => b.name === selectedPlayer.name) || null;
          } else {
            found = currentInn.bowlers.find((b) => b.name === selectedPlayer.name) || null;
          }
        }
        setPlayerStats(found);
      })
      .catch(() => {
        if (!cancelled) setPlayerStats(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPlayer(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPlayer, match]);

  function handleSelectBall(ball) {
    setSelectedBall((prev) => (prev && prev.seq === ball.seq ? null : ball));
  }

  function handleSelectPlayer(player) {
    setSelectedPlayer((prev) =>
      prev && prev.name === player.name && prev.role === player.role ? null : player
    );
  }

  return (
    <div className="live-centre-layout page-enter">
      <div className="live-centre-main">
        <Scoreboard
          match={match}
          balls={balls}
          connectionState={connectionState}
          selectedBallSeq={activeBall?.seq ?? null}
          onSelectBall={handleSelectBall}
          selectedPlayer={selectedPlayer}
          onSelectPlayer={handleSelectPlayer}
        />

        <div className="live-centre-shortcuts">
          <a
            href="/scorecard"
            className="btn-secondary"
            onClick={(e) => {
              e.preventDefault();
              onNavigate?.('/scorecard');
            }}
          >
            Full Scorecard &rarr;
          </a>
          <a
            href="/predict"
            className="btn-primary"
            onClick={(e) => {
              e.preventDefault();
              onNavigate?.('/predict');
            }}
          >
            Predict Next Over
          </a>
          <a
            href="/ask"
            className="btn-ghost"
            onClick={(e) => {
              e.preventDefault();
              onNavigate?.('/ask');
            }}
          >
            Ask Match AI
          </a>
        </div>

        {activeBall && (
          <section className="broadcast-panel inspector-card" aria-label="Selected ball details">
            <div className="panel-header-inline">
              <h3 className="panel-title">
                Ball {activeBall.over}.{activeBall.ball} · Innings {activeBall.innings} (#
                {activeBall.seq})
              </h3>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setSelectedBall(null)}
              >
                Close
              </button>
            </div>
            <dl className="inspector-dl">
              <div>
                <dt>Bowler</dt>
                <dd>{activeBall.bowler}</dd>
              </div>
              <div>
                <dt>Batter</dt>
                <dd>{activeBall.batsman}</dd>
              </div>
              <div>
                <dt>Non-striker</dt>
                <dd>{activeBall.nonStriker}</dd>
              </div>
              <div>
                <dt>Runs</dt>
                <dd>
                  {activeBall.totalRuns} (bat {activeBall.runsOffBat}, ext {activeBall.extras}
                  {activeBall.extraType ? ` ${activeBall.extraType}` : ''})
                </dd>
              </div>
              <div>
                <dt>Score after ball</dt>
                <dd>
                  {activeBall.scoreRuns}/{activeBall.scoreWickets} ({activeBall.overs} ov)
                </dd>
              </div>
              {activeBall.isWicket && (
                <div>
                  <dt>Wicket</dt>
                  <dd>
                    {activeBall.playerOut || activeBall.batsman} ({activeBall.wicketType || 'out'})
                  </dd>
                </div>
              )}
            </dl>
            {activeBall.commentary && (
              <p className="inspector-comm">{activeBall.commentary}</p>
            )}
          </section>
        )}

        {selectedPlayer && (
          <section className="broadcast-panel inspector-card" aria-label="Selected player figures">
            <div className="panel-header-inline">
              <h3 className="panel-title">
                {selectedPlayer.name} ({selectedPlayer.role})
              </h3>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setSelectedPlayer(null)}
              >
                Close
              </button>
            </div>
            {loadingPlayer && !playerStats ? (
              <p className="panel-sub">Loading figures…</p>
            ) : !playerStats ? (
              <p className="panel-sub">No completed deliveries recorded yet in this innings.</p>
            ) : selectedPlayer.role === 'batter' ? (
              <dl className="inspector-dl">
                <div>
                  <dt>Runs</dt>
                  <dd>{playerStats.runs}</dd>
                </div>
                <div>
                  <dt>Balls</dt>
                  <dd>{playerStats.balls}</dd>
                </div>
                <div>
                  <dt>4s / 6s</dt>
                  <dd>
                    {playerStats.fours} / {playerStats.sixes}
                  </dd>
                </div>
                <div>
                  <dt>Strike rate</dt>
                  <dd>{Number(playerStats.strikeRate || 0).toFixed(1)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{playerStats.dismissal}</dd>
                </div>
              </dl>
            ) : (
              <dl className="inspector-dl">
                <div>
                  <dt>Overs</dt>
                  <dd>{playerStats.overs}</dd>
                </div>
                <div>
                  <dt>Runs</dt>
                  <dd>{playerStats.runs}</dd>
                </div>
                <div>
                  <dt>Wickets</dt>
                  <dd>{playerStats.wickets}</dd>
                </div>
                <div>
                  <dt>Economy</dt>
                  <dd>{Number(playerStats.economy || 0).toFixed(2)}</dd>
                </div>
              </dl>
            )}
          </section>
        )}
      </div>

      <div className="live-centre-feed">
        <BallFeed
          balls={balls}
          selectedBallSeq={activeBall?.seq ?? null}
          onSelectBall={handleSelectBall}
        />
      </div>
    </div>
  );
}
