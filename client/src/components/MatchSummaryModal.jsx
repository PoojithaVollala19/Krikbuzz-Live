import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { InningsScorecardList } from './ScorecardPanel';

const AUTO_CLOSE_SECONDS = 30;

export default function MatchSummaryModal({ matchId, loopNum, onClose }) {
  const dialogRef = useRef(null);
  const [scorecard, setScorecard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(AUTO_CLOSE_SECONDS);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  // Auto-close after 30 seconds while next match continues underneath
  useEffect(() => {
    const countdown = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(countdown);
          onClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(countdown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;

    async function fetchSummary() {
      setLoading(true);
      setError('');
      try {
        const data = await apiFetch(
          `/api/matches/${encodeURIComponent(matchId)}/scorecard?loop=${loopNum}`,
          { token: null }
        );
        if (!cancelled) {
          setScorecard(data);
          setLoading(false);
        }
        // Refresh once after 800ms so async final-over prediction points are reflected
        setTimeout(async () => {
          if (cancelled) return;
          try {
            const refreshed = await apiFetch(
              `/api/matches/${encodeURIComponent(matchId)}/scorecard?loop=${loopNum}`,
              { token: null }
            );
            if (!cancelled) setScorecard(refreshed);
          } catch (_) {}
        }, 800);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Could not load match summary.');
          setLoading(false);
        }
      }
    }

    fetchSummary();
    return () => {
      cancelled = true;
    };
  }, [matchId, loopNum]);

  return (
    <dialog
      ref={dialogRef}
      className="summary-dialog"
      aria-labelledby="summary-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="summary-modal">
        <div className="summary-modal__head">
          <div>
            <p className="eyebrow">Match #{loopNum} Complete • Next match live below</p>
            <h2 id="summary-title" className="section-title">
              Match summary
            </h2>
          </div>
          <div className="summary-modal__actions">
            <span className="summary-timer" aria-live="off">
              Closes in {secondsLeft}s
            </span>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="summary-modal__body">
          {loading && (
            <div className="empty-state" role="status">
              <p>Loading match summary…</p>
            </div>
          )}

          {!loading && error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          {!loading && !error && scorecard && (
            <>
              {scorecard.result && (
                <div className="banner banner--result summary-result" role="status">
                  {scorecard.result}
                </div>
              )}

              <div className="summary-highlights">
                <div className="summary-stat-box">
                  <span className="meta-label">Top Scorer</span>
                  {scorecard.topScorer ? (
                    <p className="summary-stat-val">
                      <strong>{scorecard.topScorer.name}</strong> — {scorecard.topScorer.runs} (
                      {scorecard.topScorer.balls})
                    </p>
                  ) : (
                    <p className="muted">No batting stats</p>
                  )}
                </div>

                <div className="summary-stat-box">
                  <span className="meta-label">Best Bowler</span>
                  {scorecard.bestBowler ? (
                    <p className="summary-stat-val">
                      <strong>{scorecard.bestBowler.name}</strong> —{' '}
                      {scorecard.bestBowler.wickets}/{scorecard.bestBowler.runs} (
                      {scorecard.bestBowler.overs} ov)
                    </p>
                  ) : (
                    <p className="muted">No bowling stats</p>
                  )}
                </div>
              </div>

              <div className="summary-predictors">
                <h3 className="subsection-title">Top 3 Predictors</h3>
                {scorecard.topPredictors && scorecard.topPredictors.length > 0 ? (
                  <ol className="summary-pred-list">
                    {scorecard.topPredictors.map((p) => (
                      <li key={p.userId} className="summary-pred-row">
                        <span>
                          #{p.rank} <strong>{p.name}</strong>
                        </span>
                        <span className="pts-badge pts-badge--exact">
                          {p.points} pts ({p.correct}/{p.total})
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted">No predictions placed in Loop #{loopNum}.</p>
                )}
              </div>

              <InningsScorecardList innings={scorecard.innings} />
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
