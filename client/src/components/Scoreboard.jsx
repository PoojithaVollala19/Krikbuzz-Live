import { useEffect, useRef, useState } from 'react';

function formatBallChip(ball) {
  if (ball.isWicket) return { label: 'W', kind: 'wicket', text: 'Wicket' };
  if (ball.extraType === 'wide') {
    const label = ball.totalRuns > 1 ? `${ball.totalRuns}Wd` : 'Wd';
    return { label, kind: 'extra', text: `Wide ${ball.totalRuns}` };
  }
  if (ball.extraType === 'noball') {
    const label = ball.runsOffBat > 0 ? `Nb+${ball.runsOffBat}` : 'Nb';
    return { label, kind: 'extra', text: `No ball ${ball.totalRuns}` };
  }
  if (ball.extraType === 'bye') {
    return { label: `B${ball.extras}`, kind: 'extra', text: `${ball.extras} bye` };
  }
  if (ball.extraType === 'legbye') {
    return { label: `Lb${ball.extras}`, kind: 'extra', text: `${ball.extras} leg bye` };
  }
  if (ball.isFour) return { label: '4', kind: 'four', text: 'Four' };
  if (ball.isSix) return { label: '6', kind: 'six', text: 'Six' };
  return { label: String(ball.runsOffBat), kind: 'normal', text: `${ball.runsOffBat} runs` };
}

export default function Scoreboard({
  match,
  balls,
  connectionState,
  selectedBallSeq,
  onSelectBall,
  selectedPlayer,
  onSelectPlayer,
}) {
  const [eventBanner, setEventBanner] = useState(null);
  const initialSeqRef = useRef(balls[0]?.seq ?? null);
  const lastBannerSeqRef = useRef(balls[0]?.seq ?? null);

  const latestBall = balls[0];

  useEffect(() => {
    if (!latestBall) return;
    if (initialSeqRef.current === latestBall.seq && lastBannerSeqRef.current === latestBall.seq) {
      return;
    }
    if (lastBannerSeqRef.current === latestBall.seq) return;
    lastBannerSeqRef.current = latestBall.seq;

    let nextBanner = null;
    if (latestBall.isWicket) {
      nextBanner = {
        kind: 'wicket',
        tag: 'WICKET',
        text: `${latestBall.bowler} dismisses ${latestBall.playerOut || latestBall.batsman}`,
      };
    } else if (latestBall.isSix) {
      nextBanner = {
        kind: 'six',
        tag: 'SIX',
        text: `${latestBall.batsman} launches ${latestBall.bowler} for 6`,
      };
    } else if (latestBall.isFour) {
      nextBanner = {
        kind: 'four',
        tag: 'FOUR',
        text: `${latestBall.batsman} sends ${latestBall.bowler} for 4`,
      };
    }

    if (!nextBanner) return;
    setEventBanner({ ...nextBanner, seq: latestBall.seq });
    const timer = setTimeout(() => {
      setEventBanner((prev) => (prev && prev.seq === latestBall.seq ? null : prev));
    }, 2200);

    return () => clearTimeout(timer);
  }, [latestBall]);

  const currentOver =
    match.currentOver || (latestBall ? latestBall.over : Math.floor((match.legalBalls || 0) / 6) + 1);

  const thisOverBalls = balls
    .filter(
      (b) =>
        b.loopNum === match.loopNum &&
        b.innings === match.currentInnings &&
        b.over === currentOver
    )
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const isChase = match.currentInnings === 2 && match.target !== null;
  const runsNeeded = isChase ? Math.max(0, match.target - match.runs) : null;
  const ballsLeft = isChase
    ? Math.max(0, (match.oversLimit || 20) * 6 - (match.legalBalls || 0))
    : null;

  const badgeLabel =
    connectionState === 'live'
      ? 'LIVE'
      : connectionState === 'reconnecting'
        ? 'RECONNECTING'
        : 'CONNECTING';

  const striker = match.batters?.striker;
  const nonStriker = match.batters?.nonStriker;
  const bowler = match.bowler;

  return (
    <section className="wood-scoreboard" aria-labelledby="match-title">
      <div className="wood-scoreboard__head">
        <div>
          <p className="wood-kicker">
            {match.format} • INNINGS {match.currentInnings} • LOOP {match.loopNum}
          </p>
          <h2 id="match-title" className="wood-title">
            {match.teamHome} vs {match.teamAway}
          </h2>
        </div>

        <span className={`live-pill live-pill--${connectionState}`} role="status" aria-live="polite">
          <span className="live-pill__dot" aria-hidden="true" />
          {badgeLabel}
        </span>
      </div>

      {eventBanner && (
        <div
          key={eventBanner.seq}
          className={`event-banner event-banner--${eventBanner.kind}`}
          role="status"
          aria-live="polite"
        >
          <span className="event-banner__tag">{eventBanner.tag}</span>
          <span>{eventBanner.text}</span>
        </div>
      )}

      {/* Wooden Manual Scoreboard Flipping Number Tiles */}
      <div className="wood-tiles-row" aria-live="polite">
        <div className="wood-score-main">
          <span className="wood-batting-plaque">{match.battingTeam}</span>
          <div className="flip-pair">
            <span key={`mr-${match.runs}`} className="flip-tile flip-tile--xl">
              {String(match.runs).padStart(2, '0')}
            </span>
            <span className="flip-slash">/</span>
            <span key={`mw-${match.wickets}`} className="flip-tile flip-tile--xl">
              {match.wickets}
            </span>
          </div>
        </div>

        <div className="wood-meta-tiles">
          <div className="tile-group">
            <span className="tile-caption">OVERS</span>
            <span key={`mo-${match.overs}`} className="flip-tile flip-tile--sm">
              {match.overs}/{match.oversLimit}
            </span>
          </div>
          <div className="tile-group">
            <span className="tile-caption">CRR</span>
            <span className="flip-tile flip-tile--sm">
              {Number(match.runRate || 0).toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {isChase && match.status !== 'completed' && (
        <div className="wood-strip" role="status">
          <span>Target <strong>{match.target}</strong></span>
          <span>Need <strong>{runsNeeded}</strong> off <strong>{ballsLeft}</strong> balls</span>
        </div>
      )}

      {match.status === 'innings_break' && (
        <div className="wood-strip wood-strip--yellow" role="status">
          Innings Break • Target set: <strong>{match.target}</strong>
        </div>
      )}

      {match.status === 'completed' && match.resultText && (
        <div className="wood-strip wood-strip--green" role="status">
          {match.resultText}
        </div>
      )}

      <div className="crease-grid">
        <div className="crease-box">
          <span className="wood-kicker">Batters (tap for figures)</span>
          <div className="crease-rows">
            {striker ? (
              <button
                type="button"
                className={`crease-btn${
                  selectedPlayer?.name === striker.name && selectedPlayer?.role === 'batter'
                    ? ' crease-btn--active'
                    : ''
                }`}
                onClick={() => onSelectPlayer?.({ role: 'batter', name: striker.name })}
              >
                <span className="crease-name">{striker.name}*</span>
                <span className="crease-stat">
                  {striker.runs} ({striker.balls})
                </span>
              </button>
            ) : (
              <p className="wood-muted">Waiting for batters…</p>
            )}
            {nonStriker && (
              <button
                type="button"
                className={`crease-btn${
                  selectedPlayer?.name === nonStriker.name && selectedPlayer?.role === 'batter'
                    ? ' crease-btn--active'
                    : ''
                }`}
                onClick={() => onSelectPlayer?.({ role: 'batter', name: nonStriker.name })}
              >
                <span className="crease-name">{nonStriker.name}</span>
                <span className="crease-stat">
                  {nonStriker.runs} ({nonStriker.balls})
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="crease-box">
          <span className="wood-kicker">Bowler (tap for figures)</span>
          {bowler ? (
            <button
              type="button"
              className={`crease-btn${
                selectedPlayer?.name === bowler.name && selectedPlayer?.role === 'bowler'
                  ? ' crease-btn--active'
                  : ''
              }`}
              onClick={() => onSelectPlayer?.({ role: 'bowler', name: bowler.name })}
            >
              <span className="crease-name">{bowler.name}</span>
              <span className="crease-stat">
                {bowler.overs}-{bowler.runs}-{bowler.wickets}
              </span>
            </button>
          ) : (
            <p className="wood-muted">Waiting for bowler…</p>
          )}
        </div>
      </div>

      {/* "This over" as cricket balls */}
      <div className="this-over">
        <span className="wood-kicker">Over {currentOver} — tap a ball for details</span>
        {thisOverBalls.length === 0 ? (
          <span className="wood-muted">No deliveries yet</span>
        ) : (
          <ul className="cricket-over-list" aria-label={`Balls in over ${currentOver}`}>
            {thisOverBalls.map((b) => {
              const chip = formatBallChip(b);
              const isSelected = selectedBallSeq === b.seq;
              return (
                <li key={b.seq}>
                  <button
                    type="button"
                    className={`cball cball--${chip.kind}${isSelected ? ' cball--selected' : ''}`}
                    aria-label={`${b.over}.${b.ball}: ${chip.text}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectBall?.(b)}
                  >
                    <span className="cball__seam" aria-hidden="true" />
                    <span className="cball__val">{chip.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
