import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

const BUCKET_OPTIONS = [
  { id: '0-5', label: '0-5', hint: '0 to 5 runs' },
  { id: '6-10', label: '6-10', hint: '6 to 10 runs' },
  { id: '11+', label: '11+', hint: '11 or more runs' },
];

export default function PredictPanel({ match, user, leaderboard }) {
  const [myPredictions, setMyPredictions] = useState([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [submittingBucket, setSubmittingBucket] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const nextOver = match.nextOver || {
    loopNum: match.loopNum,
    innings: match.currentInnings,
    over: Math.floor((match.legalBalls || 0) / 6) + 1,
  };

  const ballsCompletedInCurrentOver = (match.legalBalls || 0) % 6;
  const ballsUntilLock =
    match.status === 'innings_break' || match.status === 'completed'
      ? 1
      : 6 - ballsCompletedInCurrentOver;

  const loadMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    setLoadingMine(true);
    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(match.id)}/predictions`);
      setMyPredictions(data.predictions || []);
    } catch (err) {
      if (err.status !== 401) {
        setFeedback({ kind: 'error', text: err.message });
      }
    } finally {
      setLoadingMine(false);
    }
  }, [match.id, user]);

  useEffect(() => {
    loadMyPredictions();
  }, [loadMyPredictions, leaderboard]);

  const currentPick = myPredictions.find(
    (p) =>
      p.loopNum === nextOver.loopNum &&
      p.innings === nextOver.innings &&
      p.over === nextOver.over
  );

  async function handlePredict(bucket) {
    if (!user || currentPick || submittingBucket) return;
    setSubmittingBucket(bucket);
    setFeedback(null);

    try {
      const data = await apiFetch(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          method: 'POST',
          body: {
            innings: nextOver.innings,
            over: nextOver.over,
            bucket,
          },
        }
      );
      if (data.prediction) {
        setMyPredictions((prev) => [data.prediction, ...prev]);
        setFeedback({
          kind: 'ok',
          text: `Locked in "${bucket}" for Innings ${nextOver.innings}, Over ${nextOver.over}!`,
        });
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message || 'Could not save prediction' });
      loadMyPredictions();
    } finally {
      setSubmittingBucket(null);
    }
  }

  return (
    <section className="card predict-card" aria-labelledby="predict-heading">
      <div className="feed-header">
        <h2 id="predict-heading" className="section-title">
          Predict next over
        </h2>
        <span className="predict-target-pill">
          Loop #{nextOver.loopNum} • Inn {nextOver.innings} • Over {nextOver.over}
        </span>
      </div>

      {/* Countdown-style lock indicator */}
      <div className={`lock-countdown${currentPick ? ' lock-countdown--locked' : ''}`}>
        <div className="lock-countdown__top">
          <span className="lock-countdown__label">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden="true"
            >
              {currentPick ? (
                <>
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </>
              ) : (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </>
              )}
            </svg>
            {currentPick
              ? `Locked: ${currentPick.bucket} runs`
              : `Locks in ${ballsUntilLock} legal ball${ballsUntilLock === 1 ? '' : 's'}`}
          </span>
          <span className="lock-countdown__pts">10 exact • 3 near</span>
        </div>

        <div className="lock-pips" aria-hidden="true">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className={`lock-pip${
                idx <= ballsCompletedInCurrentOver ? ' lock-pip--done' : ' lock-pip--left'
              }`}
            />
          ))}
        </div>
      </div>

      {!user && (
        <div className="banner banner--info" role="status">
          Log in or sign up above to lock your prediction for Over {nextOver.over}.
        </div>
      )}

      {feedback && (
        <p
          className={`predict-feedback predict-feedback--${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </p>
      )}

      <div
        className="bucket-grid"
        role="group"
        aria-label={`Prediction choices for Over ${nextOver.over}`}
      >
        {BUCKET_OPTIONS.map((opt) => {
          const isSelected = currentPick?.bucket === opt.id;
          const isDisabled = !user || Boolean(currentPick) || Boolean(submittingBucket);
          return (
            <button
              key={opt.id}
              type="button"
              className={`bucket-btn${isSelected ? ' bucket-btn--selected' : ''}`}
              disabled={isDisabled}
              aria-pressed={isSelected}
              onClick={() => handlePredict(opt.id)}
            >
              <span className="bucket-btn__title">{opt.label}</span>
              <span className="bucket-btn__hint">{opt.hint}</span>
            </button>
          );
        })}
      </div>

      {user && (
        <div className="past-predictions">
          <div className="feed-header">
            <h3 className="subsection-title">My past results</h3>
            {loadingMine && <span className="muted">Refreshing…</span>}
          </div>

          {myPredictions.length === 0 ? (
            <p className="muted">No predictions placed yet on this match.</p>
          ) : (
            <ol className="past-list">
              {myPredictions.map((p) => {
                const isPending = p.points === null || p.points === undefined;
                const statusLabel = isPending
                  ? 'Pending'
                  : p.actualRuns === null
                    ? 'Over skipped • 0 pts'
                    : `Actual ${p.actualRuns} (${p.actualBucket}) • +${p.points} pts`;

                const badgeClass = isPending
                  ? 'pts-badge--pending'
                  : p.points === 10
                    ? 'pts-badge--exact'
                    : p.points === 3
                      ? 'pts-badge--near'
                      : 'pts-badge--zero';

                return (
                  <li key={p.id} className="past-row">
                    <div>
                      <span className="past-row__over">
                        Loop #{p.loopNum} • Inn {p.innings} Ov {p.over}
                      </span>
                      <span className="past-row__pick">Picked {p.bucket}</span>
                    </div>
                    <span className={`pts-badge ${badgeClass}`}>{statusLabel}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
