function describePitchBall(ball) {
  if (!ball) {
    return {
      kind: 'idle',
      badge: 'READY',
      headline: 'Waiting for the next delivery…',
    };
  }
  if (ball.isWicket) {
    return {
      kind: 'wicket',
      badge: 'WICKET!',
      headline: `${ball.bowler} dismisses ${ball.playerOut || ball.batsman} (${ball.wicketType || 'out'})`,
    };
  }
  if (ball.isSix) {
    return {
      kind: 'six',
      badge: 'SIX!',
      headline: `${ball.batsman} launches ${ball.bowler} over the crowd for 6!`,
    };
  }
  if (ball.isFour) {
    return {
      kind: 'four',
      badge: 'FOUR!',
      headline: `${ball.batsman} sends ${ball.bowler} racing to the rope for 4!`,
    };
  }
  if (ball.extraType === 'wide') {
    return {
      kind: 'extra',
      badge: 'WIDE',
      headline: `Wide from ${ball.bowler} to ${ball.batsman} (${ball.totalRuns} extra)`,
    };
  }
  if (ball.extraType === 'noball') {
    return {
      kind: 'extra',
      badge: 'NO BALL',
      headline: `No-ball by ${ball.bowler} to ${ball.batsman} (${ball.totalRuns} runs)`,
    };
  }
  if (ball.runsOffBat === 0 && ball.extras === 0) {
    return {
      kind: 'dot',
      badge: 'DOT',
      headline: `Dot ball — ${ball.bowler} to ${ball.batsman}`,
    };
  }
  return {
    kind: 'run',
    badge: `${ball.totalRuns} RUN${ball.totalRuns === 1 ? '' : 'S'}`,
    headline: `${ball.batsman} works ${ball.bowler} for ${ball.totalRuns}`,
  };
}

export default function PitchScene({ latestBall }) {
  const info = describePitchBall(latestBall);
  const animKey = latestBall ? `${latestBall.seq}-${info.kind}` : 'idle';

  return (
    <section className="pitch-theatre" aria-label="Live pitch animation">
      <div className="pitch-theatre__top">
        <span className={`pitch-call pitch-call--${info.kind}`}>{info.badge}</span>
        <span className="pitch-caption" role="status" aria-live="polite">
          {info.headline}
        </span>
      </div>

      <div key={animKey} className={`pitch-stage pitch-stage--${info.kind}`}>
        <svg
          className="pitch-svg"
          viewBox="0 0 600 175"
          role="img"
          aria-label={info.headline}
        >
          {/* Outfield grass + boundary rope + crowd top edge */}
          <rect x="0" y="0" width="600" height="32" className="ps-crowd-strip" />
          <g className="ps-crowd-dots">
            {[28, 64, 100, 140, 180, 220, 260, 340, 380, 420, 460, 500, 540, 572].map((x, idx) => (
              <circle
                key={x}
                cx={x}
                cy={18}
                r="6"
                className={idx % 3 === 0 ? 'crowd-dot crowd-dot--yellow' : idx % 3 === 1 ? 'crowd-dot crowd-dot--blue' : 'crowd-dot crowd-dot--red'}
              />
            ))}
          </g>

          <rect x="0" y="32" width="600" height="143" className="ps-grass" />
          {/* Boundary rope near top & right */}
          <line x1="0" y1="44" x2="600" y2="44" className="ps-rope" />
          <line x1="572" y1="44" x2="572" y2="175" className="ps-rope" />

          {/* Clay Pitch Strip */}
          <rect x="92" y="76" width="380" height="62" className="ps-clay" />
          <line x1="138" y1="76" x2="138" y2="138" className="ps-crease" />
          <line x1="426" y1="76" x2="426" y2="138" className="ps-crease" />

          {/* Bowler end stumps (left) */}
          <rect x="114" y="96" width="3" height="22" className="ps-stump" />
          <rect x="120" y="96" width="3" height="22" className="ps-stump" />
          <rect x="126" y="96" width="3" height="22" className="ps-stump" />

          {/* Batter end stumps + bails (right) */}
          <g className="ps-batter-stumps">
            <rect x="440" y="94" width="4" height="26" className="ps-stump ps-stump-1" />
            <rect x="448" y="94" width="4" height="26" className="ps-stump ps-stump-2" />
            <rect x="456" y="94" width="4" height="26" className="ps-stump ps-stump-3" />
            <rect x="440" y="90" width="9" height="3" className="ps-bail ps-bail-1" />
            <rect x="451" y="90" width="9" height="3" className="ps-bail ps-bail-2" />
          </g>

          {/* Animated cricket ball */}
          <g className="ps-ball-group">
            <circle cx="132" cy="107" r="8" className="ps-ball" />
            <line x1="127" y1="107" x2="137" y2="107" className="ps-ball-seam" />
          </g>
        </svg>
      </div>
    </section>
  );
}
