import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

const BUCKETS = [
  { id: '0-5', label: '0–5', hint: 'Tight / Maiden zone', tag: 'DEFENSIVE' },
  { id: '6-10', label: '6–10', hint: 'Steady rotation', tag: 'PAR OVER' },
  { id: '11+', label: '11+', hint: 'Boundary surge', tag: 'POWER' },
];

function computeTargetOver(match) {
  const oversLimit = match.oversLimit || 20;
  const currentOver = match.currentOver || Math.floor((match.legalBalls || 0) / 6) + 1;

  if (match.status === 'innings_break') {
    return {
      loopNum: match.loopNum,
      innings: 2,
      over: 1,
      label: `Innings 2, Over 1 (Loop #${match.loopNum})`,
    };
  }

  if (match.status === 'completed') {
    return {
      loopNum: match.loopNum + 1,
      innings: 1,
      over: 1,
      label: `Loop #${match.loopNum + 1}, Innings 1, Over 1`,
    };
  }

  if (currentOver >= oversLimit) {
    if (match.currentInnings === 1) {
      return {
        loopNum: match.loopNum,
        innings: 2,
        over: 1,
        label: `Innings 2, Over 1 (Loop #${match.loopNum})`,
      };
    }
    return {
      loopNum: match.loopNum + 1,
      innings: 1,
      over: 1,
      label: `Loop #${match.loopNum + 1}, Innings 1, Over 1`,
    };
  }

  return {
    loopNum: match.loopNum,
    innings: match.currentInnings,
    over: currentOver + 1,
    label: `Innings ${match.currentInnings}, Over ${currentOver + 1}`,
  };
}

export default function PredictPanel({ match, user, leaderboard, onNavigate }) {
  const [predictions, setPredictions] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [submittingBucket, setSubmittingBucket] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const target = computeTargetOver(match);
  const ballsDoneInOver = (match.legalBalls || 0) % 6;
  const ballsUntilLock = 6 - ballsDoneInOver;

  const loadPredictions = useCallback(async () => {
    if (!user) {
      setPredictions([]);
      return;
    }
    setLoadingList(true);
    try {
      const data = await apiFetch(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`
      );
      setPredictions(Array.isArray(data.predictions) ? data.predictions : []);
    } catch (err) {
      setError(err.message || 'Could not load your predictions.');
    } finally {
      setLoadingList(false);
    }
  }, [match.id, user]);

  useEffect(() => {
    loadPredictions();
  }, [loadPredictions, match.loopNum, match.currentInnings, match.currentOver, leaderboard]);

  const existingPick = predictions.find(
    (p) =>
      p.loopNum === target.loopNum &&
      p.innings === target.innings &&
      p.over === target.over
  );

  async function handleSubmit(bucket) {
    setError('');
    setFeedback('');
    setSubmittingBucket(bucket);
    try {
      const data = await apiFetch(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          method: 'POST',
          body: {
            innings: target.innings,
            over: target.over,
            bucket,
          },
        }
      );
      const created = data.prediction || data;
      setFeedback(`Prediction locked in: ${bucket} runs for Over ${target.over}.`);
      setPredictions((prev) => [
        created,
        ...prev.filter((p) => p.id !== created.id),
      ]);
    } catch (err) {
      setError(err.message || 'Could not place prediction.');
    } finally {
      setSubmittingBucket(null);
    }
  }

  const settledList = predictions.filter(
    (p) => p.points !== null && p.points !== undefined
  );
  const pendingList = predictions.filter(
    (p) => p.points === null || p.points === undefined
  );

  return (
    <section className="page-shell page-enter" aria-labelledby="predict-heading">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Live Over Predictor · Exact +10 · Adjacent +3</p>
          <h2 id="predict-heading" className="page-title">
            Predictions Studio
          </h2>
        </div>
        <div className="lock-countdown-pill" role="status">
          <span className="lock-countdown-dot" aria-hidden="true" />
          Locks in <strong>{ballsUntilLock}</strong> legal ball
          {ballsUntilLock === 1 ? '' : 's'}
        </div>
      </header>

      <div className="predict-studio-grid">
        {/* Main Next-Over Call Panel */}
        <div className="broadcast-panel predict-hero-card">
          <div className="panel-header-inline">
            <div>
              <span className="eyebrow">Open Prediction Window</span>
              <h3 className="panel-title">{target.label}</h3>
            </div>
            <span className={`state-tag ${existingPick ? 'is-locked' : 'is-open'}`}>
              {existingPick ? 'PICK LOCKED IN' : 'WINDOW OPEN'}
            </span>
          </div>

          <p className="panel-sub">
            Total runs scored in the over including wides, no-balls, byes, and leg byes. Exact match scores <strong>10 pts</strong>; adjacent bucket scores <strong>3 pts</strong>.
          </p>

          {!user ? (
            <div className="state-banner">
              <p>Sign in with a free fan account to submit over predictions and earn leaderboard points.</p>
              <a
                href="/profile"
                className="btn-primary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate?.('/profile');
                }}
              >
                Sign In / Create Account
              </a>
            </div>
          ) : (
            <>
              <div className="bucket-grid" role="group" aria-label={`Pick runs bucket for ${target.label}`}>
                {BUCKETS.map((b) => {
                  const isPicked = existingPick?.bucket === b.id;
                  const isBusy = submittingBucket === b.id;
                  const disabled = Boolean(existingPick) || submittingBucket !== null;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isPicked}
                      className={`bucket-card${isPicked ? ' bucket-card--selected' : ''}`}
                      onClick={() => handleSubmit(b.id)}
                    >
                      <span className="bucket-card__tag">{b.tag}</span>
                      <strong className="bucket-card__value">{b.label}</strong>
                      <span className="bucket-card__hint">
                        {isBusy ? 'Locking pick...' : isPicked ? 'Your locked pick' : b.hint}
                      </span>
                    </button>
                  );
                })}
              </div>

              {existingPick && (
                <div className="state-banner state-banner--success" role="status">
                  You picked <strong>{existingPick.bucket} runs</strong> for {target.label}. Points settle automatically as soon as the over finishes.
                </div>
              )}

              {feedback && !existingPick && (
                <p className="success-text" role="status">{feedback}</p>
              )}
              {error && (
                <p className="error-text" role="alert">{error}</p>
              )}
            </>
          )}
        </div>

        {/* Pending & Settled History */}
        <div className="broadcast-panel predict-history-card">
          <div className="panel-header-inline">
            <h3 className="panel-title">Your Calls</h3>
            <span className="panel-meta">
              {pendingList.length} pending · {settledList.length} settled
            </span>
          </div>

          {!user ? (
            <p className="panel-sub">Your pending and settled picks appear here after sign-in.</p>
          ) : loadingList && predictions.length === 0 ? (
            <div className="skeleton-list" aria-busy="true">
              <div className="skeleton-row" />
              <div className="skeleton-row" />
            </div>
          ) : predictions.length === 0 ? (
            <div className="state-banner">
              <p>No predictions placed yet. Pick a runs range to get started.</p>
            </div>
          ) : (
            <ul className="history-list">
              {predictions.slice(0, 12).map((p) => {
                const settled = p.points !== null && p.points !== undefined;
                return (
                  <li key={p.id} className="history-item">
                    <div>
                      <strong className="history-title">
                        Loop #{p.loopNum} · Inn {p.innings} · Ov {p.over}
                      </strong>
                      <span className="history-sub">
                        Call: <strong>{p.bucket}</strong>
                        {settled
                          ? p.actualRuns === null
                            ? ' · Over did not happen'
                            : ` · Actual: ${p.actualRuns} (${p.actualBucket})`
                          : ' · Awaiting over completion'}
                      </span>
                    </div>
                    <span
                      className={`points-badge ${
                        !settled
                          ? 'is-pending'
                          : p.points === 10
                            ? 'is-exact'
                            : p.points > 0
                              ? 'is-near'
                              : 'is-miss'
                      }`}
                    >
                      {settled ? `+${p.points} pts` : 'LIVE'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
