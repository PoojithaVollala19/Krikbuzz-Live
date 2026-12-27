import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

export function InningsScorecardList({ innings }) {
  if (!innings || innings.length === 0) {
    return (
      <div className="empty-state" role="status">
        <p>Waiting for deliveries to populate the scorecard…</p>
      </div>
    );
  }

  return (
    <div className="scorecard-innings-list">
      {innings.map((inn) => (
        <div key={inn.innings} className="scorecard-block">
          <div className="scorecard-block__head">
            <h3 className="subsection-title">
              {inn.battingTeam} — Innings {inn.innings}
            </h3>
            <span className="scorecard-total">
              {inn.totalRuns}/{inn.totalWickets} ({inn.overs} ov • RR {Number(inn.runRate || 0).toFixed(2)})
            </span>
          </div>

          <div className="table-wrap">
            <table className="sc-table">
              <caption className="visually-hidden">
                Innings {inn.innings} batting scorecard
              </caption>
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">B</th>
                  <th scope="col" className="num">4s</th>
                  <th scope="col" className="num">6s</th>
                  <th scope="col" className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batters.map((bat) => (
                  <tr key={bat.name}>
                    <td>
                      <span className="sc-player">{bat.name}</span>
                      <span className="sc-sub">{bat.dismissal}</span>
                    </td>
                    <td className="num sc-bold">{bat.runs}</td>
                    <td className="num">{bat.balls}</td>
                    <td className="num">{bat.fours}</td>
                    <td className="num">{bat.sixes}</td>
                    <td className="num">{Number(bat.strikeRate || 0).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="sc-extras">
            Extras: <strong>{inn.extras.total}</strong> (w {inn.extras.wides}, nb{' '}
            {inn.extras.noballs}, b {inn.extras.byes}, lb {inn.extras.legbyes})
          </p>

          <div className="table-wrap">
            <table className="sc-table">
              <caption className="visually-hidden">
                Innings {inn.innings} bowling scorecard
              </caption>
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col" className="num">O</th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">W</th>
                  <th scope="col" className="num">Econ</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.map((bowl) => (
                  <tr key={bowl.name}>
                    <td className="sc-player">{bowl.name}</td>
                    <td className="num">{bowl.overs}</td>
                    <td className="num">{bowl.runs}</td>
                    <td className="num sc-bold">{bowl.wickets}</td>
                    <td className="num">{Number(bowl.economy || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ScorecardPanel({ match }) {
  const [scorecard, setScorecard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadScorecard = useCallback(async () => {
    setError('');
    try {
      const data = await apiFetch(
        `/api/matches/${encodeURIComponent(match.id)}/scorecard?loop=${match.loopNum}`,
        { token: null }
      );
      setScorecard(data);
    } catch (err) {
      setError(err.message || 'Could not load scorecard.');
    } finally {
      setLoading(false);
    }
  }, [match.id, match.loopNum]);

  useEffect(() => {
    loadScorecard();
  }, [loadScorecard, match.lastSeq]);

  return (
    <section className="card scorecard-panel" aria-labelledby="scorecard-heading">
      <div className="feed-header">
        <h2 id="scorecard-heading" className="section-title">
          Full Scorecard
        </h2>
        <span className="muted">Loop #{match.loopNum}</span>
      </div>

      {loading && !scorecard && (
        <div className="empty-state" role="status">
          <p>Loading scorecard…</p>
        </div>
      )}

      {error && !scorecard && (
        <div className="chat-load-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary" onClick={loadScorecard}>
            Retry
          </button>
        </div>
      )}

      {scorecard && (
        <>
          {scorecard.result && (
            <div className="banner banner--result scorecard-result" role="status">
              {scorecard.result}
            </div>
          )}
          <InningsScorecardList innings={scorecard.innings} />
        </>
      )}
    </section>
  );
}
