import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api/client';
import TeamCrest from './TeamCrest';

function formatStatusBadge(status) {
  if (status === 'live') return { label: 'LIVE', cls: 'status-pill status-pill--live' };
  if (status === 'innings_break') {
    return { label: 'INNINGS BREAK', cls: 'status-pill status-pill--break' };
  }
  if (status === 'completed' || status === 'ended') {
    return { label: 'COMPLETED', cls: 'status-pill status-pill--completed' };
  }
  return { label: 'UPCOMING', cls: 'status-pill status-pill--upcoming' };
}

function getFormatLabel(match) {
  return match.format || 'T20';
}

export default function MatchesPage({ liveMatch, onNavigate }) {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [search, setSearch] = useState('');

  async function loadMatches() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/api/matches', { token: null });
      setMatches(Array.isArray(data.matches) ? data.matches : []);
    } catch (err) {
      setError(err.message || 'Could not load matches');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMatches();
  }, []);

  const mergedMatches = useMemo(() => {
    const list = matches.map((m) =>
      liveMatch && m.id === liveMatch.id ? { ...m, ...liveMatch } : m
    );
    if (liveMatch && !list.some((m) => m.id === liveMatch.id)) {
      list.unshift(liveMatch);
    }
    return list;
  }, [matches, liveMatch]);

  const formats = useMemo(() => {
    const set = new Set(mergedMatches.map((m) => getFormatLabel(m)));
    return ['all', ...Array.from(set)];
  }, [mergedMatches]);

  const filteredMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedMatches.filter((m) => {
      const rawStatus = m.status || 'upcoming';
      const normStatus =
        rawStatus === 'ended'
          ? 'completed'
          : rawStatus === 'innings_break'
            ? 'live'
            : rawStatus;
      if (statusFilter !== 'all' && normStatus !== statusFilter) return false;
      const fmt = getFormatLabel(m);
      if (formatFilter !== 'all' && fmt.toLowerCase() !== formatFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      const home = m.teamHome || '';
      const away = m.teamAway || '';
      const haystack = `${home} ${away} ${fmt} ${m.id || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [mergedMatches, statusFilter, formatFilter, search]);

  return (
    <section className="page-shell page-enter" aria-label="Matches directory">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Match Centre Directory</p>
          <h2 className="page-title">Matches &amp; Fixtures</h2>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={loadMatches}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </header>

      <div className="filter-toolbar" role="region" aria-label="Match filters">
        <div className="filter-pills" role="group" aria-label="Status filter">
          {[
            { id: 'all', label: 'All' },
            { id: 'live', label: 'Live' },
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'completed', label: 'Completed' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`filter-pill${statusFilter === tab.id ? ' is-active' : ''}`}
              aria-pressed={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="filter-controls-right">
          <label className="sr-only" htmlFor="matches-format-filter">
            Match format
          </label>
          <select
            id="matches-format-filter"
            className="select-input"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
          >
            {formats.map((f) => (
              <option key={f} value={f}>
                {f === 'all' ? 'All formats' : f}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="matches-search-input">
            Search teams or match
          </label>
          <input
            id="matches-search-input"
            type="search"
            className="search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search team or match..."
          />
        </div>
      </div>

      {loading && (
        <div className="matches-grid" aria-busy="true" aria-label="Loading matches">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      )}

      {!loading && error && (
        <div className="state-banner state-banner--error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn-primary" onClick={loadMatches}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filteredMatches.length === 0 && (
        <div className="state-banner">
          <p>
            No matches match your current filters. Switch status back to All or clear your search.
          </p>
        </div>
      )}

      {!loading && !error && filteredMatches.length > 0 && (
        <div className="matches-grid">
          {filteredMatches.map((m) => {
            const badge = formatStatusBadge(m.status);
            const home = m.teamHome || 'Home';
            const away = m.teamAway || 'Away';
            const inn = m.currentInnings || 1;
            const isChasing = inn === 2 && m.target != null;

            return (
              <article key={m.id} className="match-directory-card">
                <div className="match-card-top">
                  <span className={badge.cls}>
                    {m.status === 'live' && <span className="pulse-dot" aria-hidden="true" />}
                    {badge.label}
                  </span>
                  <span className="format-badge">
                    {getFormatLabel(m)} · Loop #{m.loopNum || 1}
                  </span>
                </div>

                <div className="match-card-teams">
                  <div className="match-card-team-row">
                    <div className="team-id-wrap">
                      <TeamCrest team={home} size={34} />
                      <div>
                        <span className="team-name">{home}</span>
                        {m.battingTeam === home && (
                          <span className="batting-tag">Batting</span>
                        )}
                      </div>
                    </div>
                    <span className="match-card-score">
                      {inn === 1
                        ? `${m.runs ?? 0}/${m.wickets ?? 0} (${m.overs || '0.0'})`
                        : m.target != null
                          ? `${m.target - 1}`
                          : 'Innings 1'}
                    </span>
                  </div>

                  <div className="match-card-team-row">
                    <div className="team-id-wrap">
                      <TeamCrest team={away} size={34} />
                      <div>
                        <span className="team-name">{away}</span>
                        {m.battingTeam === away && (
                          <span className="batting-tag">Chasing</span>
                        )}
                      </div>
                    </div>
                    <span className="match-card-score">
                      {inn === 2
                        ? `${m.runs ?? 0}/${m.wickets ?? 0} (${m.overs || '0.0'})`
                        : 'Yet to bat'}
                    </span>
                  </div>
                </div>

                <p className="match-card-summary">
                  {m.resultText
                    ? m.resultText
                    : isChasing
                      ? `Target ${m.target} · Need ${Math.max(0, m.target - (m.runs ?? 0))} runs`
                      : `Run rate ${Number(m.runRate ?? 0).toFixed(2)} · Innings ${inn}`}
                </p>

                <div className="match-card-actions">
                  <a
                    href="/match"
                    className="btn-primary"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/match');
                    }}
                  >
                    Open Live Centre
                  </a>
                  <a
                    href="/scorecard"
                    className="btn-secondary"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/scorecard');
                    }}
                  >
                    Scorecard
                  </a>
                  <a
                    href="/predict"
                    className="btn-ghost"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/predict');
                    }}
                  >
                    Predict
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
