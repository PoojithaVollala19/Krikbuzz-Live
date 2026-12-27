import TeamCrest from './TeamCrest';

export default function HomePage({
  match,
  balls,
  leaderboard,
  connectionState,
  loading,
  error,
  retry,
  onNavigate,
}) {
  const handleLink = (path) => (e) => {
    e.preventDefault();
    onNavigate(path);
  };

  const recentHighlights = balls.slice(0, 4);
  const topLeader = leaderboard[0] || null;

  return (
    <div className="home-editorial">
      {/* Cinematic Featured Match Hero */}
      <section className="hero-broadcast" aria-labelledby="home-featured-heading">
        <div className="hero-broadcast__turf" aria-hidden="true" />

        <div className="hero-broadcast__content">
          <div className="hero-broadcast__meta">
            <span className="broadcast-pill">
              <span className={`live-dot live-dot--${connectionState}`} aria-hidden="true" />
              {connectionState === 'live'
                ? 'ON AIR • LIVE'
                : connectionState === 'reconnecting'
                  ? 'RECONNECTING'
                  : 'CONNECTING'}
            </span>
            <span className="hero-format">
              {match ? `${match.format} • Innings ${match.currentInnings} • Loop #${match.loopNum}` : 'T20 MATCH CENTRE'}
            </span>
          </div>

          <div className="hero-matchup">
            <div className="hero-team">
              <TeamCrest team={match?.teamHome || 'India'} size={44} />
              <div>
                <h2 id="home-featured-heading" className="hero-team-name">
                  {match?.teamHome || 'India'}
                </h2>
                <span className="hero-team-role">
                  {match?.battingTeam === match?.teamHome ? 'Batting' : 'Bowling'}
                </span>
              </div>
            </div>

            <span className="hero-vs">VS</span>

            <div className="hero-team hero-team--right">
              <div>
                <h2 className="hero-team-name">{match?.teamAway || 'Australia'}</h2>
                <span className="hero-team-role">
                  {match?.battingTeam === match?.teamAway ? 'Batting' : 'Bowling'}
                </span>
              </div>
              <TeamCrest team={match?.teamAway || 'Australia'} size={44} />
            </div>
          </div>

          {loading ? (
            <div className="skeleton-row" aria-busy="true">
              <div className="skeleton skeleton--lg" />
              <div className="skeleton skeleton--sm" />
            </div>
          ) : error ? (
            <div className="inline-alert" role="alert">
              <span>{error}</span>
              <button type="button" className="btn btn-lime btn-sm" onClick={retry}>
                Retry
              </button>
            </div>
          ) : (
            match && (
              <div className="hero-score-strip" aria-live="polite">
                <div>
                  <span className="hero-batting-label">{match.battingTeam}</span>
                  <div className="hero-digits-group">
                    <strong className="hero-score-digits">
                      {match.runs}/{match.wickets}
                    </strong>
                    <span className="hero-overs">
                      ({match.overs}/{match.oversLimit} ov)
                    </span>
                  </div>
                </div>
                <div className="hero-rate-box">
                  <span className="micro-label">CRR</span>
                  <strong className="hero-rate">{Number(match.runRate || 0).toFixed(2)}</strong>
                </div>
              </div>
            )
          )}

          {match?.currentInnings === 2 && match?.target && match?.status !== 'completed' && (
            <p className="hero-chase-line">
              Target {match.target} • Need{' '}
              <strong>{Math.max(0, match.target - match.runs)}</strong> off{' '}
              <strong>{Math.max(0, (match.oversLimit || 20) * 6 - (match.legalBalls || 0))}</strong>{' '}
              balls
            </p>
          )}

          <div className="hero-actions">
            <a href="/match" onClick={handleLink('/match')} className="btn btn-lime btn-hero">
              Watch Live Centre
            </a>
            <a href="/predict" onClick={handleLink('/predict')} className="btn btn-outline-hero">
              Predict Over
            </a>
            <a href="/matches" onClick={handleLink('/matches')} className="btn btn-outline-hero">
              All Matches
            </a>
          </div>
        </div>
      </section>

      {/* Editorial Grid: Recent Deliveries + Fan Pulse + Quick Links */}
      <div className="home-grid">
        <section className="panel" aria-labelledby="home-recent-heading">
          <div className="panel__head">
            <h2 id="home-recent-heading" className="panel__title">
              Latest Deliveries
            </h2>
            <a href="/match" onClick={handleLink('/match')} className="text-link">
              Full Feed &rarr;
            </a>
          </div>

          {recentHighlights.length === 0 ? (
            <p className="muted-copy">Waiting for deliveries to arrive…</p>
          ) : (
            <ul className="mini-feed">
              {recentHighlights.map((b) => (
                <li key={b.seq} className="mini-feed__item">
                  <span className="mini-feed__over">
                    {b.over}.{b.ball}
                  </span>
                  <div className="mini-feed__body">
                    <strong>
                      {b.bowler} to {b.batsman}
                    </strong>
                    <p>{b.commentary || `${b.totalRuns} runs`}</p>
                  </div>
                  <span
                    className={`event-chip ${
                      b.isWicket
                        ? 'event-chip--wicket'
                        : b.isSix
                          ? 'event-chip--six'
                          : b.isFour
                            ? 'event-chip--four'
                            : ''
                    }`}
                  >
                    {b.isWicket ? 'W' : b.totalRuns}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="home-hub-heading">
          <div className="panel__head">
            <h2 id="home-hub-heading" className="panel__title">
              Matchday Hubs
            </h2>
            {topLeader && (
              <span className="leader-chip">
                Leader: {topLeader.name} ({topLeader.points} pts)
              </span>
            )}
          </div>

          <div className="hub-links">
            <a href="/predict" onClick={handleLink('/predict')} className="hub-tile">
              <span className="hub-tile__tag">M4</span>
              <strong>Predictions</strong>
              <span>Call the next over runs bucket</span>
            </a>
            <a href="/leaderboard" onClick={handleLink('/leaderboard')} className="hub-tile">
              <span className="hub-tile__tag">TOP 3</span>
              <strong>Leaderboard</strong>
              <span>Live fan podium &amp; rankings</span>
            </a>
            <a href="/chat" onClick={handleLink('/chat')} className="hub-tile">
              <span className="hub-tile__tag">LIVE</span>
              <strong>Fan Zone</strong>
              <span>Real-time moderated match chat</span>
            </a>
            <a href="/ask" onClick={handleLink('/ask')} className="hub-tile">
              <span className="hub-tile__tag">AI</span>
              <strong>Ask Match</strong>
              <span>Data-grounded Q&amp;A assistant</span>
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
