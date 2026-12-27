export default function ScoreStrip({ match, connectionState, onNavigate }) {
  if (!match) return null;

  return (
    <div className="score-strip" role="region" aria-label="Live score summary">
      <div className="score-strip__main">
        <span className="score-strip__team">{match.battingTeam}</span>
        <strong className="digits-sm">
          {match.runs}/{match.wickets}
        </strong>
        <span className="score-strip__overs">({match.overs})</span>
        <span className="score-strip__crr">CRR {Number(match.runRate || 0).toFixed(2)}</span>
      </div>

      <div className="score-strip__right">
        <span className={`live-tag live-tag--${connectionState}`}>
          <span className="live-tag__dot" aria-hidden="true" />
          {connectionState === 'live' ? 'LIVE' : 'SYNC'}
        </span>
        <a
          href="/match"
          className="score-strip__link"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/match');
          }}
        >
          Match
        </a>
      </div>
    </div>
  );
}
