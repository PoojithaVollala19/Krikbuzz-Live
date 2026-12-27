export default function ScoreStrip({ match, connectionState, onNavigate }) {
  if (!match) return null;

  return (
    <div className="score-strip" role="region" aria-label="Live score summary">
      <div className="score-strip__main">
        <span className="score-strip__team">{match.battingTeam}</span>
        <strong className="score-strip__digits">
          {match.runs}/{match.wickets}
        </strong>
        <span className="score-strip__overs">({match.overs} ov)</span>
        <span className="score-strip__crr">
          CRR {Number(match.runRate || 0).toFixed(2)}
        </span>
      </div>

      <div className="score-strip__right">
        <span className={`live-pill live-pill--compact live-pill--${connectionState}`}>
          <span className="live-pill__dot" aria-hidden="true" />
          {connectionState === 'live' ? 'LIVE' : 'SYNC'}
        </span>
        <a
          href="/match"
          className="btn-ghost-sm"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/match');
          }}
        >
          Live Centre
        </a>
      </div>
    </div>
  );
}
