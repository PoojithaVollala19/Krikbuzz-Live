function describeResult(ball) {
  if (ball.isWicket) {
    const method = ball.wicketType ? ` (${ball.wicketType})` : '';
    return {
      badge: 'W',
      badgeKind: 'wicket',
      detail: `WICKET • ${ball.playerOut || ball.batsman} out${method}`,
    };
  }
  if (ball.extraType === 'wide') {
    return {
      badge: 'WD',
      badgeKind: 'extra',
      detail: `Wide • ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`,
    };
  }
  if (ball.extraType === 'noball') {
    const batPart = ball.runsOffBat > 0 ? ` + ${ball.runsOffBat}` : '';
    return {
      badge: 'NB',
      badgeKind: 'extra',
      detail: `No ball${batPart} (${ball.totalRuns} total)`,
    };
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return {
      badge: ball.extraType === 'bye' ? 'B' : 'LB',
      badgeKind: 'extra',
      detail: `${ball.extras} ${label}${ball.extras === 1 ? '' : 's'}`,
    };
  }
  if (ball.isFour) {
    return { badge: '4', badgeKind: 'four', detail: 'FOUR • 4 runs' };
  }
  if (ball.isSix) {
    return { badge: '6', badgeKind: 'six', detail: 'SIX • 6 runs' };
  }
  if (ball.runsOffBat === 0) {
    return { badge: '•', badgeKind: 'dot', detail: 'Dot ball • No run' };
  }
  return {
    badge: String(ball.runsOffBat),
    badgeKind: 'run',
    detail: `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'}`,
  };
}

export default function BallFeed({ balls, selectedBallSeq, onSelectBall }) {
  return (
    <section className="broadcast-panel feed-card" aria-labelledby="feed-heading">
      <div className="panel-header-inline">
        <div>
          <h2 id="feed-heading" className="panel-title">
            Ball-by-Ball Commentary
          </h2>
          <p className="panel-sub">Select any delivery to inspect match context</p>
        </div>
        <span className="panel-meta">{balls.length} deliveries</span>
      </div>

      {balls.length === 0 ? (
        <div className="state-banner" role="status">
          <p>No deliveries yet for this innings. Waiting for the next ball…</p>
        </div>
      ) : (
        <div className="feed-scroll">
          <ol className="ball-list" id="ball-feed">
            {balls.map((ball, idx) => {
              const outcome = describeResult(ball);
              const isSelected = selectedBallSeq === ball.seq;
              const isOverCap = ball.isLegal && ball.ball === 6;
              return (
                <li
                  key={ball.seq}
                  className={idx === 0 ? 'ball-item-newest' : undefined}
                >
                  {isOverCap && (
                    <div className="over-divider">
                      <span>End of Over {ball.over}</span>
                      <span>
                        {ball.scoreRuns}/{ball.scoreWickets}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className={`ball-row ball-row--${outcome.badgeKind}${
                      isSelected ? ' ball-row--selected' : ''
                    }`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectBall?.(ball)}
                  >
                    <div className="ball-row__left">
                      <span className="ball-over">
                        {ball.over}.{ball.ball}
                      </span>
                      <span className={`outcome-badge outcome-badge--${outcome.badgeKind}`}>
                        {outcome.badge}
                      </span>
                    </div>

                    <div className="ball-row__body">
                      <p className="ball-matchup">
                        {ball.bowler} to {ball.batsman}
                      </p>
                      <p className="ball-result">{outcome.detail}</p>
                      {ball.commentary && (
                        <p className="ball-commentary">{ball.commentary}</p>
                      )}
                    </div>

                    <span className="ball-score-snap">
                      {ball.scoreRuns}/{ball.scoreWickets}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
