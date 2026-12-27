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

function teamCode(name) {
  if (!name) return 'TM';
  return name.slice(0, 3).toUpperCase();
}

export default function Scoreboard({ match, balls, connectionState }) {
  const [eventBanner, setEventBanner] = useState(null);
  const initialSeqRef = useRef(balls[0]?.seq ?? null);
  const lastBannerSeqRef = useRef(balls[0]?.seq ?? null);

  const latestBall = balls[0];

  useEffect(() => {
    if (!latestBall) return;
    // Skip banner on initial mount so page load doesn't flash stale historical events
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
        text: `${latestBall.bowler} gets ${latestBall.playerOut || latestBall.batsman}!`,
      };
    } else if (latestBall.isSix) {
      nextBanner = {
        kind: 'six',
        tag: 'SIX',
        text: `${latestBall.batsman} launches ${latestBall.bowler} over the rope!`,
      };
    } else if (latestBall.isFour) {
      nextBanner = {
        kind: 'four',
        tag: 'FOUR',
        text: `${latestBall.batsman} threads it to the boundary!`,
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
      ? 'Live'
      : connectionState === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';

  const striker = match.batters?.striker;
  const nonStriker = match.batters?.nonStriker;
  const bowler = match.bowler;

  return (
    <section className="card scoreboard" aria-labelledby="match-title">
      <div className="scoreboard__top">
        <div className="match-heading">
          <p className="eyebrow">
            {match.format} • Innings {match.currentInnings} • Loop #{match.loopNum}
          </p>
          <h2 id="match-title" className="match-teams">
            <span className="team-badge" aria-hidden="true">{teamCode(match.teamHome)}</span>
            <span>{match.teamHome}</span>
            <span className="vs-sep">vs</span>
            <span>{match.teamAway}</span>
            <span className="team-badge team-badge--away" aria-hidden="true">{teamCode(match.teamAway)}</span>
          </h2>
        </div>

        <span
          className={`status-pill status-pill--${connectionState}`}
          role="status"
          aria-live="polite"
        >
          <span className="status-dot" aria-hidden="true" />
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
          <span className="event-banner__text">{eventBanner.text}</span>
        </div>
      )}

      <div className="score-main" aria-live="polite">
        <div className="score-main__left">
          <span className="batting-team">{match.battingTeam} Batting</span>
          <div className="score-figures">
            <strong
              key={`${match.runs}-${match.wickets}`}
              className="score-runs score-runs--animate"
            >
              {match.runs}/{match.wickets}
            </strong>
            <span className="score-overs">
              ({match.overs}/{match.oversLimit} ov)
            </span>
          </div>
        </div>

        <div className="score-main__right">
          <span className="meta-label">CRR</span>
          <strong className="meta-value">{Number(match.runRate || 0).toFixed(2)}</strong>
        </div>
      </div>

      {isChase && match.status !== 'completed' && (
        <div className="chase-bar" role="status">
          <span>
            Target <strong>{match.target}</strong>
          </span>
          <span>
            Need <strong>{runsNeeded}</strong> off <strong>{ballsLeft}</strong> balls
          </span>
        </div>
      )}

      {match.status === 'innings_break' && (
        <div className="banner banner--info" role="status">
          Innings Break • Target set: <strong>{match.target}</strong>
        </div>
      )}

      {match.status === 'completed' && match.resultText && (
        <div className="banner banner--result" role="status">
          {match.resultText}
        </div>
      )}

      <div className="players-grid">
        <div className="players-box">
          <span className="meta-label">Batters</span>
          <ul className="player-list">
            {striker ? (
              <li>
                <span className="player-name">{striker.name}*</span>
                <span className="player-stat">
                  {striker.runs} ({striker.balls})
                </span>
              </li>
            ) : (
              <li className="muted">Waiting for batters…</li>
            )}
            {nonStriker && (
              <li>
                <span className="player-name">{nonStriker.name}</span>
                <span className="player-stat">
                  {nonStriker.runs} ({nonStriker.balls})
                </span>
              </li>
            )}
          </ul>
        </div>

        <div className="players-box">
          <span className="meta-label">Bowler</span>
          {bowler ? (
            <div className="bowler-row">
              <span className="player-name">{bowler.name}</span>
              <span className="player-stat">
                {bowler.overs}-{bowler.runs}-{bowler.wickets}
              </span>
            </div>
          ) : (
            <p className="muted">Waiting for bowler…</p>
          )}
        </div>
      </div>

      <div className="this-over">
        <span className="meta-label">This over ({currentOver})</span>
        {thisOverBalls.length === 0 ? (
          <span className="muted">No deliveries yet</span>
        ) : (
          <ul className="over-circles" aria-label={`Balls in over ${currentOver}`}>
            {thisOverBalls.map((b) => {
              const chip = formatBallChip(b);
              return (
                <li
                  key={b.seq}
                  className={`over-circle over-circle--${chip.kind}`}
                  aria-label={chip.text}
                >
                  {chip.label}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
