import { useEffect, useRef, useState } from 'react';
import TeamCrest from './TeamCrest';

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
  return {
    label: String(ball.runsOffBat ?? 0),
    kind: (ball.runsOffBat ?? 0) === 0 ? 'dot' : 'normal',
    text: `${ball.runsOffBat ?? 0} runs`,
  };
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  const [liveEvent, setLiveEvent] = useState(null);
  const [overCompleteTag, setOverCompleteTag] = useState(null);
  const [displayRuns, setDisplayRuns] = useState(match.runs ?? 0);

  const highestSeqRef = useRef(balls[0]?.seq ?? 0);
  const prevRunsRef = useRef(match.runs ?? 0);
  const prevInningsRef = useRef(`${match.loopNum}-${match.currentInnings}`);
  const rafRef = useRef(null);

  // Smooth score count-up effect that never blocks live updates
  useEffect(() => {
    const targetRuns = Number(match.runs ?? 0);
    const inningsKey = `${match.loopNum}-${match.currentInnings}`;
    const sameInnings = prevInningsRef.current === inningsKey;
    const startRuns = sameInnings ? prevRunsRef.current : targetRuns;

    prevInningsRef.current = inningsKey;
    prevRunsRef.current = targetRuns;

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!sameInnings || targetRuns <= startRuns || prefersReducedMotion()) {
      setDisplayRuns(targetRuns);
      return;
    }

    const duration = 320;
    const startedAt = performance.now();

    function step(now) {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayRuns(Math.round(startRuns + (targetRuns - startRuns) * eased));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setDisplayRuns(targetRuns);
        rafRef.current = null;
      }
    }

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [match.runs, match.loopNum, match.currentInnings]);

  const latestBall = balls[0] || null;

  // Trigger live ball/event animations strictly on new incoming live seqs
  useEffect(() => {
    if (!latestBall) return;

    if (highestSeqRef.current === 0 && balls.length > 1) {
      highestSeqRef.current = latestBall.seq;
      return;
    }

    if (latestBall.seq <= highestSeqRef.current) {
      return;
    }

    highestSeqRef.current = latestBall.seq;

    let nextEvent = null;
    if (latestBall.isWicket) {
      nextEvent = {
        kind: 'wicket',
        title: 'WICKET!',
        sub: `${latestBall.bowler} removes ${latestBall.playerOut || latestBall.batsman}`,
        seq: latestBall.seq,
      };
    } else if (latestBall.isSix) {
      nextEvent = {
        kind: 'six',
        title: 'SIX!',
        sub: `${latestBall.batsman} launches ${latestBall.bowler} over the rope`,
        seq: latestBall.seq,
      };
    } else if (latestBall.isFour) {
      nextEvent = {
        kind: 'four',
        title: 'FOUR!',
        sub: `${latestBall.batsman} threads the boundary off ${latestBall.bowler}`,
        seq: latestBall.seq,
      };
    } else if (latestBall.isLegal && latestBall.totalRuns === 0) {
      nextEvent = {
        kind: 'dot',
        title: 'DOT BALL',
        sub: `Tight delivery from ${latestBall.bowler}`,
        seq: latestBall.seq,
      };
    }

    if (nextEvent) {
      setLiveEvent(nextEvent);
    }

    const isOverEnd = latestBall.isLegal && latestBall.ball === 6;
    if (isOverEnd) {
      setOverCompleteTag({
        over: latestBall.over,
        score: `${latestBall.scoreRuns}/${latestBall.scoreWickets}`,
        seq: latestBall.seq,
      });
    }

    const clearEventTimer = nextEvent
      ? setTimeout(
          () => {
            setLiveEvent((prev) => (prev && prev.seq === latestBall.seq ? null : prev));
          },
          nextEvent.kind === 'dot' ? 1050 : 2200
        )
      : null;

    const clearOverTimer = isOverEnd
      ? setTimeout(() => {
          setOverCompleteTag((prev) => (prev && prev.seq === latestBall.seq ? null : prev));
        }, 2500)
      : null;

    return () => {
      if (clearEventTimer) clearTimeout(clearEventTimer);
      if (clearOverTimer) clearTimeout(clearOverTimer);
    };
  }, [latestBall, balls.length]);

  const currentOver =
    match.currentOver ||
    (latestBall ? latestBall.over : Math.floor((match.legalBalls || 0) / 6) + 1);

  const thisOverBalls = balls
    .filter(
      (b) =>
        b.loopNum === match.loopNum &&
        b.innings === match.currentInnings &&
        b.over === currentOver
    )
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const oversLimit = match.oversLimit || 20;
  const isChase = match.currentInnings === 2 && match.target !== null;
  const runsNeeded = isChase ? Math.max(0, match.target - (match.runs ?? 0)) : null;
  const ballsLeft = isChase
    ? Math.max(0, oversLimit * 6 - (match.legalBalls || 0))
    : null;
  const requiredRunRate =
    isChase && ballsLeft > 0
      ? ((runsNeeded * 6) / ballsLeft).toFixed(2)
      : isChase && runsNeeded === 0
        ? '0.00'
        : null;

  const badgeLabel =
    connectionState === 'live'
      ? 'ON AIR · LIVE'
      : connectionState === 'reconnecting'
        ? 'RECONNECTING'
        : 'CONNECTING';

  const statusText =
    match.status === 'completed'
      ? 'Match Complete'
      : match.status === 'innings_break'
        ? 'Innings Break'
        : 'In Progress';

  const striker = match.batters?.striker;
  const nonStriker = match.batters?.nonStriker;
  const bowler = match.bowler;

  const activeStageKind = liveEvent?.kind || (overCompleteTag ? 'over' : null);

  return (
    <section
      className={`broadcast-scoreboard${
        activeStageKind ? ` broadcast-scoreboard--${activeStageKind}` : ''
      }`}
      aria-labelledby="match-title"
    >
      {/* Stadium turf & floodlight pulse layer */}
      <div className="broadcast-scoreboard__backdrop" aria-hidden="true" />

      <div className="broadcast-scoreboard__top">
        <div className="broadcast-meta-left">
          <span className="format-badge">{match.format || 'T20'}</span>
          <span className="broadcast-context">
            Innings {match.currentInnings} · Loop #{match.loopNum} · {statusText}
          </span>
        </div>

        <span
          className={`live-pill live-pill--${connectionState}`}
          role="status"
          aria-live="polite"
        >
          <span className="live-pill__dot" aria-hidden="true" />
          {badgeLabel}
        </span>
      </div>

      {/* Match Teams Row */}
      <div className="broadcast-teams-strip">
        <div
          className={`broadcast-team-tag${
            match.battingTeam === match.teamHome ? ' is-batting' : ''
          }`}
        >
          <TeamCrest team={match.teamHome} size={32} />
          <div>
            <span className="team-tag-name">{match.teamHome}</span>
            <span className="team-tag-role">
              {match.battingTeam === match.teamHome ? 'Batting' : 'Fielding'}
            </span>
          </div>
        </div>

        <h2 id="match-title" className="sr-only">
          {match.teamHome} vs {match.teamAway}
        </h2>

        <span className="vs-chip" aria-hidden="true">
          VS
        </span>

        <div
          className={`broadcast-team-tag broadcast-team-tag--right${
            match.battingTeam === match.teamAway ? ' is-batting' : ''
          }`}
        >
          <div>
            <span className="team-tag-name">{match.teamAway}</span>
            <span className="team-tag-role">
              {match.battingTeam === match.teamAway ? 'Batting' : 'Fielding'}
            </span>
          </div>
          <TeamCrest team={match.teamAway} size={32} />
        </div>
      </div>

      {/* Live Event Animation Stage (real incoming events only) */}
      {(liveEvent || overCompleteTag) && (
        <div className="event-stage" role="status" aria-live="polite">
          {liveEvent && (
            <div
              key={`evt-${liveEvent.seq}`}
              className={`event-call event-call--${liveEvent.kind}`}
            >
              <div className="event-call__visual" aria-hidden="true">
                {liveEvent.kind === 'wicket' && (
                  <svg viewBox="0 0 36 28" width="32" height="24" className="stumps-svg">
                    <rect x="7" y="6" width="3" height="19" rx="1" className="stump-l" />
                    <rect x="16" y="6" width="3" height="19" rx="1" className="stump-m" />
                    <rect x="25" y="6" width="3" height="19" rx="1" className="stump-r" />
                    <rect x="8" y="3" width="8" height="2.5" rx="1" className="bail-l" />
                    <rect x="19" y="3" width="8" height="2.5" rx="1" className="bail-r" />
                  </svg>
                )}
                {liveEvent.kind === 'six' && (
                  <svg viewBox="0 0 42 26" width="38" height="24" className="six-arc-svg">
                    <path d="M 4 22 Q 21 2 38 14" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
                    <circle cx="35" cy="12" r="4" fill="currentColor" className="six-arc-ball" />
                  </svg>
                )}
                {liveEvent.kind === 'four' && <span className="boundary-sweep" />}
                {liveEvent.kind === 'dot' && <span className="dot-pulse-ring" />}
              </div>
              <div className="event-call__copy">
                <strong className="event-call__title">{liveEvent.title}</strong>
                <span className="event-call__sub">{liveEvent.sub}</span>
              </div>
            </div>
          )}

          {overCompleteTag && (
            <div key={`ovr-${overCompleteTag.seq}`} className="over-complete-pill">
              OVER {overCompleteTag.over} COMPLETE · {overCompleteTag.score}
            </div>
          )}
        </div>
      )}

      {/* Score Centerpiece */}
      <div className="broadcast-score-main" aria-live="polite">
        <div className="score-hero-left">
          <span className="batting-indicator">
            <span className="batting-dot" aria-hidden="true" />
            {match.battingTeam}
          </span>
          <div className="score-figures">
            <span className="score-digits">{displayRuns}</span>
            <span className="score-sep">/</span>
            <span className="score-wickets">{match.wickets}</span>
          </div>
          <span className="overs-figure">
            {match.overs} / {oversLimit} ov
          </span>
        </div>

        <div className="score-rates-grid">
          <div className="rate-box">
            <span className="rate-label">CRR</span>
            <strong className="rate-val">{Number(match.runRate || 0).toFixed(2)}</strong>
          </div>
          {isChase && (
            <>
              <div className="rate-box rate-box--accent">
                <span className="rate-label">RRR</span>
                <strong className="rate-val">{requiredRunRate ?? '—'}</strong>
              </div>
              <div className="rate-box">
                <span className="rate-label">Target</span>
                <strong className="rate-val">{match.target}</strong>
              </div>
            </>
          )}
        </div>
      </div>

      {isChase && match.status !== 'completed' && (
        <div className="chase-bar" role="status">
          <span>
            Target <strong>{match.target}</strong>
          </span>
          <span>
            Need <strong>{runsNeeded}</strong> runs from <strong>{ballsLeft}</strong> balls
          </span>
        </div>
      )}

      {match.status === 'innings_break' && (
        <div className="chase-bar chase-bar--break" role="status">
          Innings Break · Target set: <strong>{match.target}</strong>
        </div>
      )}

      {match.status === 'completed' && match.resultText && (
        <div className="chase-bar chase-bar--result" role="status">
          {match.resultText}
        </div>
      )}

      {/* Crease Batters & Bowler */}
      <div className="crease-grid">
        <div className="crease-panel">
          <span className="crease-kicker">At the Crease (tap for figures)</span>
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
                <span className="crease-name">
                  {striker.name} <span className="striker-star" aria-label="on strike">*</span>
                </span>
                <span className="crease-stat">
                  <strong>{striker.runs}</strong> ({striker.balls})
                </span>
              </button>
            ) : (
              <p className="crease-empty">Waiting for opening batters…</p>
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
                  <strong>{nonStriker.runs}</strong> ({nonStriker.balls})
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="crease-panel">
          <span className="crease-kicker">Current Bowler (tap for figures)</span>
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
                <strong>
                  {bowler.wickets}/{bowler.runs}
                </strong>{' '}
                ({bowler.overs} ov)
              </span>
            </button>
          ) : (
            <p className="crease-empty">Waiting for bowler…</p>
          )}
        </div>
      </div>

      {/* This Over */}
      <div className="this-over-bar">
        <span className="crease-kicker">Over {currentOver} · Tap ball for details</span>
        {thisOverBalls.length === 0 ? (
          <span className="crease-empty">New over starting…</span>
        ) : (
          <ul className="cricket-over-list" aria-label={`Balls in over ${currentOver}`}>
            {thisOverBalls.map((b) => {
              const chip = formatBallChip(b);
              const isSelected = selectedBallSeq === b.seq;
              const isLatest = latestBall && b.seq === latestBall.seq;
              return (
                <li key={b.seq}>
                  <button
                    type="button"
                    className={`cball cball--${chip.kind}${
                      isSelected ? ' cball--selected' : ''
                    }${isLatest ? ' cball--latest' : ''}`}
                    aria-label={`${b.over}.${b.ball}: ${chip.text}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectBall?.(b)}
                  >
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
