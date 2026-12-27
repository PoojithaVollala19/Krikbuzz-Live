import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

function sortRows(rows, sortKey, sortDir) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const va = a[sortKey];
    const vb = b[sortKey];
    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * dir;
    }
    return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
  });
}

function SortHeader({ label, colKey, activeSort, onSort, alignRight = false }) {
  const isActive = activeSort.key === colKey;
  const ariaSort = isActive
    ? activeSort.dir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <th scope="col" aria-sort={ariaSort} className={alignRight ? 'num' : undefined}>
      <button
        type="button"
        className={`sort-btn${isActive ? ' sort-btn--active' : ''}`}
        onClick={() => onSort(colKey)}
      >
        <span>{label}</span>
        <span aria-hidden="true" className="sort-arrow">
          {isActive ? (activeSort.dir === 'asc' ? '▲' : '▼') : '⇅'}
        </span>
      </button>
    </th>
  );
}

export function InningsScorecardList({ innings, sortable = false }) {
  const [batSort, setBatSort] = useState({ key: 'runs', dir: 'desc' });
  const [bowlSort, setBowlSort] = useState({ key: 'wickets', dir: 'desc' });

  if (!innings || innings.length === 0) {
    return (
      <div className="empty-state" role="status">
        <p>Waiting for deliveries to populate the scorecard…</p>
      </div>
    );
  }

  function toggleSort(setter, key) {
    setter((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    );
  }

  return (
    <div className="scorecard-innings-list">
      {innings.map((inn) => {
        const batters = sortable
          ? sortRows(inn.batters, batSort.key, batSort.dir)
          : inn.batters;
        const bowlers = sortable
          ? sortRows(inn.bowlers, bowlSort.key, bowlSort.dir)
          : inn.bowlers;

        return (
          <div key={inn.innings} className="scorecard-block">
            <div className="scorecard-block__head">
              <h3 className="sb-subtitle">
                {inn.battingTeam} — Innings {inn.innings}
              </h3>
              <span className="scorecard-total">
                {inn.totalRuns}/{inn.totalWickets} ({inn.overs} ov • RR{' '}
                {Number(inn.runRate || 0).toFixed(2)})
              </span>
            </div>

            <div className="table-wrap">
              <table className="sc-table">
                <caption className="visually-hidden">
                  Innings {inn.innings} batting scorecard
                </caption>
                <thead>
                  <tr>
                    {sortable ? (
                      <>
                        <SortHeader label="Batter" colKey="name" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} />
                        <SortHeader label="R" colKey="runs" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} alignRight />
                        <SortHeader label="B" colKey="balls" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} alignRight />
                        <SortHeader label="4s" colKey="fours" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} alignRight />
                        <SortHeader label="6s" colKey="sixes" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} alignRight />
                        <SortHeader label="SR" colKey="strikeRate" activeSort={batSort} onSort={(k) => toggleSort(setBatSort, k)} alignRight />
                      </>
                    ) : (
                      <>
                        <th scope="col">Batter</th>
                        <th scope="col" className="num">R</th>
                        <th scope="col" className="num">B</th>
                        <th scope="col" className="num">4s</th>
                        <th scope="col" className="num">6s</th>
                        <th scope="col" className="num">SR</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {batters.map((bat) => (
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
                    {sortable ? (
                      <>
                        <SortHeader label="Bowler" colKey="name" activeSort={bowlSort} onSort={(k) => toggleSort(setBowlSort, k)} />
                        <SortHeader label="O" colKey="legalBalls" activeSort={bowlSort} onSort={(k) => toggleSort(setBowlSort, k)} alignRight />
                        <SortHeader label="R" colKey="runs" activeSort={bowlSort} onSort={(k) => toggleSort(setBowlSort, k)} alignRight />
                        <SortHeader label="W" colKey="wickets" activeSort={bowlSort} onSort={(k) => toggleSort(setBowlSort, k)} alignRight />
                        <SortHeader label="Econ" colKey="economy" activeSort={bowlSort} onSort={(k) => toggleSort(setBowlSort, k)} alignRight />
                      </>
                    ) : (
                      <>
                        <th scope="col">Bowler</th>
                        <th scope="col" className="num">O</th>
                        <th scope="col" className="num">R</th>
                        <th scope="col" className="num">W</th>
                        <th scope="col" className="num">Econ</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {bowlers.map((bowl) => (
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
        );
      })}
    </div>
  );
}

export default function ScorecardPanel({ match }) {
  const [scorecard, setScorecard] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [selectedInnings, setSelectedInnings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadScorecard = useCallback(async () => {
    setError('');
    try {
      const encodedId = encodeURIComponent(match.id);
      const [scData, sumData] = await Promise.all([
        apiFetch(`/api/matches/${encodedId}/scorecard?loop=${match.loopNum}`, {
          token: null,
        }),
        apiFetch(`/api/matches/${encodedId}/summaries?loop=${match.loopNum}`, {
          token: null,
        }).catch(() => ({ summaries: [] })),
      ]);
      setScorecard(scData);
      setSummaries(Array.isArray(sumData?.summaries) ? sumData.summaries : []);
    } catch (err) {
      setError(err.message || 'Could not load scorecard.');
    } finally {
      setLoading(false);
    }
  }, [match.id, match.loopNum]);

  useEffect(() => {
    loadScorecard();
  }, [loadScorecard, match.lastSeq]);

  // Poll briefly after an innings ends so background AI summary renders automatically
  useEffect(() => {
    if (match.status !== 'innings_break' && match.status !== 'completed') return;
    const t = setTimeout(() => {
      loadScorecard();
    }, 1400);
    return () => clearTimeout(t);
  }, [match.status, match.loopNum, loadScorecard]);

  const availableInnings = scorecard?.innings || [];
  const activeInningsNum =
    selectedInnings && availableInnings.some((i) => i.innings === selectedInnings)
      ? selectedInnings
      : availableInnings[availableInnings.length - 1]?.innings ?? null;
  const visibleInnings = activeInningsNum
    ? availableInnings.filter((i) => i.innings === activeInningsNum)
    : [];
  const activeSummary =
    summaries.find((s) => s.innings === activeInningsNum) || null;

  return (
    <section className="sb-card scorecard-panel" aria-labelledby="scorecard-heading">
      <div className="sb-card__head">
        <h2 id="scorecard-heading" className="sb-title">
          Scorebook
        </h2>
        <span className="sb-muted">Loop {match.loopNum}</span>
      </div>

      {loading && !scorecard && (
        <div className="empty-state" role="status">
          <p>Loading scorecard…</p>
        </div>
      )}

      {error && !scorecard && (
        <div className="sb-alert" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-outline" onClick={loadScorecard}>
            Retry
          </button>
        </div>
      )}

      {scorecard && (
        <>
          {scorecard.result && (
            <div className="sb-subbar sb-subbar--pitch scorecard-result" role="status">
              {scorecard.result}
            </div>
          )}

          {availableInnings.length > 0 && (
            <div className="innings-switch" role="group" aria-label="Select innings">
              {availableInnings.map((inn) => (
                <button
                  key={inn.innings}
                  type="button"
                  aria-pressed={activeInningsNum === inn.innings}
                  className={`innings-tab${
                    activeInningsNum === inn.innings ? ' innings-tab--active' : ''
                  }`}
                  onClick={() => setSelectedInnings(inn.innings)}
                >
                  Inn {inn.innings}: {inn.battingTeam} {inn.totalRuns}/{inn.totalWickets}
                </button>
              ))}
            </div>
          )}

          {activeSummary && (
            <section
              className="summary-recap-card"
              aria-label={`Innings ${activeSummary.innings} AI summary`}
            >
              <div className="summary-recap-card__head">
                <span className="eyebrow">
                  AI Innings {activeSummary.innings} Summary
                </span>
                <span className="panel-meta">
                  {activeSummary.totalRuns}/{activeSummary.totalWickets} (
                  {activeSummary.totalOvers} ov)
                </span>
              </div>
              <p className="summary-recap-card__text">{activeSummary.summaryText}</p>
              <ul className="summary-highlights-list">
                {(activeSummary.highlights || []).map((hl, idx) => (
                  <li key={idx}>{hl}</li>
                ))}
              </ul>
            </section>
          )}

          <InningsScorecardList innings={visibleInnings} sortable />
        </>
      )}
    </section>
  );
}
