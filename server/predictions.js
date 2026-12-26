const { query, withTransaction } = require('./db');
const { scorePrediction } = require('./score');

async function getLeaderboard(matchId, queryFn = query) {
  const { rows } = await queryFn(
    `SELECT u.id AS user_id,
            u.name,
            COALESCE(SUM(p.points), 0)::int AS points,
            COUNT(*) FILTER (WHERE p.points = 10)::int AS correct,
            COUNT(p.id)::int AS total
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, correct DESC, total ASC, u.id ASC`,
    [matchId]
  );

  return rows.map((r, index) => ({
    rank: index + 1,
    userId: r.user_id,
    name: r.name,
    points: r.points,
    correct: r.correct,
    total: r.total,
  }));
}

/**
 * Score any completed or skipped-by-innings-end overs that still have points IS NULL.
 * Safe to run multiple times (idempotent) and safe to call on startup after a crash.
 * Returns the number of prediction rows scored.
 */
async function scorePendingPredictions(matchId = 'demo') {
  return withTransaction(async (client) => {
    const { rows: matchRows } = await client.query(
      'SELECT id, loop_num, current_innings, status FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) return 0;

    const match = matchRows[0];

    const { rows: pendingOvers } = await client.query(
      `SELECT DISTINCT loop_num, innings, over_num
       FROM predictions
       WHERE match_id = $1 AND points IS NULL
       ORDER BY loop_num ASC, innings ASC, over_num ASC`,
      [matchId]
    );
    if (pendingOvers.length === 0) return 0;

    let totalScored = 0;

    for (const target of pendingOvers) {
      const { loop_num: loopNum, innings, over_num: overNum } = target;

      // Determine whether this innings has already finished
      const inningsAlreadyFinished =
        loopNum < match.loop_num ||
        (loopNum === match.loop_num &&
          (innings < match.current_innings ||
            (innings === 1 && match.status === 'innings_break') ||
            match.status === 'completed'));

      const { rows: aggRows } = await client.query(
        `SELECT COUNT(*)::int AS ball_count,
                COUNT(*) FILTER (WHERE is_legal)::int AS legal_count,
                COALESCE(SUM(total_runs), 0)::int AS total_runs
         FROM balls
         WHERE match_id = $1 AND loop_num = $2 AND innings = $3 AND over_num = $4`,
        [matchId, loopNum, innings, overNum]
      );
      const agg = aggRows[0];

      const overFinished = agg.legal_count >= 6 || inningsAlreadyFinished;
      if (!overFinished) {
        continue;
      }

      if (agg.ball_count === 0) {
        // Predicted over never happened because innings ended earlier -> 0 points
        const zeroRes = await client.query(
          `UPDATE predictions
           SET actual_runs = NULL,
               actual_bucket = NULL,
               points = 0,
               scored_at = NOW()
           WHERE match_id = $1
             AND loop_num = $2
             AND innings = $3
             AND over_num = $4
             AND points IS NULL`,
          [matchId, loopNum, innings, overNum]
        );
        totalScored += zeroRes.rowCount;
        continue;
      }

      // Score each predicted bucket present for this over atomically (WHERE points IS NULL)
      const { rows: bucketRows } = await client.query(
        `SELECT DISTINCT bucket
         FROM predictions
         WHERE match_id = $1
           AND loop_num = $2
           AND innings = $3
           AND over_num = $4
           AND points IS NULL`,
        [matchId, loopNum, innings, overNum]
      );

      for (const { bucket } of bucketRows) {
        const scored = scorePrediction(bucket, agg.total_runs);
        const updRes = await client.query(
          `UPDATE predictions
           SET actual_runs = $6,
               actual_bucket = $7,
               points = $8,
               scored_at = NOW()
           WHERE match_id = $1
             AND loop_num = $2
             AND innings = $3
             AND over_num = $4
             AND bucket = $5
             AND points IS NULL`,
          [
            matchId,
            loopNum,
            innings,
            overNum,
            bucket,
            scored.actualRuns,
            scored.actualBucket,
            scored.points,
          ]
        );
        totalScored += updRes.rowCount;
      }
    }

    return totalScored;
  });
}

module.exports = {
  getLeaderboard,
  scorePendingPredictions,
};
