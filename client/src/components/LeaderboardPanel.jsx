export default function LeaderboardPanel({ leaderboard, currentUser }) {
  return (
    <section className="card leaderboard-card" aria-labelledby="leaderboard-heading">
      <div className="feed-header">
        <h2 id="leaderboard-heading" className="section-title">
          Live Leaderboard
        </h2>
        <span className="muted">{leaderboard.length} player{leaderboard.length === 1 ? '' : 's'}</span>
      </div>

      {leaderboard.length === 0 ? (
        <div className="empty-state" role="status">
          <p>No predictions scored or placed yet. Be the first on the board!</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="lb-table">
            <caption className="visually-hidden">Match prediction leaderboard</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Fan</th>
                <th scope="col">Exact</th>
                <th scope="col">Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row) => {
                const isMe = currentUser && row.userId === currentUser.id;
                return (
                  <tr key={row.userId} className={isMe ? 'lb-row--me' : undefined}>
                    <td className="num">{row.rank}</td>
                    <td>
                      <span className="lb-name">{row.name}</span>
                      {isMe && <span className="you-pill">You</span>}
                    </td>
                    <td className="num">
                      {row.correct}/{row.total}
                    </td>
                    <td className="num lb-pts">{row.points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
