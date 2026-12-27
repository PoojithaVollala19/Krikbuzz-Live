import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { InningsScorecardList } from './ScorecardPanel';

const AUTO_CLOSE_SECONDS = 30;

export default function MatchSummaryModal({ matchId, loopNum, onClose }) {
  const dialogRef = useRef(null);
  const [scorecard, setScorecard] = useState(null);
  const [summaries, setSummaries] = useState([]);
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
      const encodedId = encodeURIComponent(matchId);
      try {
        const [data, sumData] = await Promise.all([
          apiFetch(`/api/matches/${encodedId}/scorecard?loop=${loopNum}`, {
            token: null,
          }),
          apiFetch(`/api/matches/${encodedId}/summaries?loop=${loopNum}`, {
            token: null,
          }).catch(() => ({ summaries: [] })),
        ]);
        if (!cancelled) {
          setScorecard(data);
          setSummaries(Array.isArray(sumData?.summaries) ? sumData.summaries : []);
          setLoading(false);
        }
        // Refresh once after 1200ms so async final-over points & AI summary are reflected
        setTimeout(async () => {
          if (cancelled) return;
          try {
            const [refreshed, refreshedSums] = await Promise.all([
              apiFetch(`/api/matches/${encodedId}/scorecard?loop=${loopNum}`, {
                token: null,
              }),
              apiFetch(`/api/matches/${encodedId}/summaries?loop=${loopNum}`, {
                token: null,
              }).catch(() => ({ summaries: [] })),
            ]);
            if (!cancelled) {
              setScorecard(refreshed);
              setSummaries(
                Array.isArray(refreshedSums?.summaries)
                  ? refreshedSums.summaries
                  : []
              );
            }
          } catch (_) {}
        }, 1200);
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

              {summaries.length > 0 && (
                <div className="summary-recap-grid">
                  <h3 className="subsection-title">AI Innings Recaps</h3>
                  {summaries.map((sum) => (
                    <section
                      key={sum.innings}
                      className="summary-recap-card"
                      aria-label={`Innings ${sum.innings} AI summary`}
                    >
                      <div className="summary-recap-card__head">
                        <span className="eyebrow">
                          Innings {sum.innings}
                          {sum.battingTeam ? ` · ${sum.battingTeam}` : ''}
                        </span>
                        <span className="panel-meta">
                          {sum.totalRuns}/{sum.totalWickets} ({sum.totalOvers} ov)
                        </span>
                      </div>
                      <p className="summary-recap-card__text">{sum.summaryText}</p>
                      <ul className="summary-highlights-list">
                        {(sum.highlights || []).map((hl, idx) => (
                          <li key={idx}>{hl}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}

              <InningsScorecardList innings={scorecard.innings} />
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
