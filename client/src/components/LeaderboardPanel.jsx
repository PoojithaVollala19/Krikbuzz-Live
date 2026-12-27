export default function LeaderboardPanel({ leaderboard, currentUser }) {
  const topThree = leaderboard.slice(0, 3);
  const podiumOrder = [topThree[1], topThree[0], topThree[2]].filter(Boolean);

  return (
    <section className="page-shell page-enter" aria-labelledby="leaderboard-heading">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Match Prediction League</p>
          <h2 id="leaderboard-heading" className="page-title">
            Leaderboard &amp; Standings
          </h2>
        </div>
        <span className="panel-meta">{leaderboard.length} ranked fans</span>
      </header>

      {leaderboard.length === 0 ? (
        <div className="broadcast-panel">
          <div className="state-banner" role="status">
            <p>
              No scored predictions yet. Place an over call in Predictions to enter the standings.
            </p>
          </div>
        </div>
      ) : (
        <div className="leaderboard-stack">
          {/* Top-3 Podium */}
          <div className="podium-grid" aria-label="Top 3 predictors podium">
            {podiumOrder.map((row) => {
              const isMe = currentUser && row.userId === currentUser.id;
              return (
                <article
                  key={row.userId}
                  className={`podium-card podium-card--rank${row.rank}${
                    isMe ? ' podium-card--me' : ''
                  }`}
                >
                  <span className="podium-medal">#{row.rank}</span>
                  <h3 className="podium-name">
                    {row.name}
                    {isMe && <span className="me-badge">YOU</span>}
                  </h3>
                  <strong className="podium-points">{row.points} pts</strong>
                  <span className="podium-meta">
                    {row.correct}/{row.total} exact
                  </span>
                </article>
              );
            })}
          </div>

          {/* Full Standings Table */}
          <div className="broadcast-panel">
            <div className="panel-header-inline">
              <h3 className="panel-title">All Standings</h3>
              <span className="panel-meta">Exact: 10 pts · Near: 3 pts</span>
            </div>

            <div className="table-wrap">
              <table className="sc-table leaderboard-table">
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Fan</th>
                    <th scope="col" className="num">Points</th>
                    <th scope="col" className="num">Exact</th>
                    <th scope="col" className="num">Picks</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row) => {
                    const isMe = currentUser && row.userId === currentUser.id;
                    return (
                      <tr
                        key={row.userId}
                        className={`lb-row${isMe ? ' lb-row--me' : ''}`}
                      >
                        <td className="sc-bold">#{row.rank}</td>
                        <td className="sc-player">
                          {row.name}
                          {isMe && <span className="me-badge">YOU</span>}
                        </td>
                        <td className="num sc-bold lb-points">{row.points}</td>
                        <td className="num">{row.correct}</td>
                        <td className="num">{row.total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
