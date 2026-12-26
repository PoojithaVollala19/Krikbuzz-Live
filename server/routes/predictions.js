const express = require('express');
const { query, withTransaction } = require('../db');
const { PREDICTION_BUCKETS, getNextPredictableTarget } = require('../score');
const { getLeaderboard } = require('../predictions');
const { requireAuth } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function formatPredictionRow(row) {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    userId: row.user_id,
    loopNum: row.loop_num,
    innings: row.innings,
    over: row.over_num,
    bucket: row.bucket,
    actualRuns: row.actual_runs,
    actualBucket: row.actual_bucket,
    points: row.points,
    scoredAt: row.scored_at,
    createdAt: row.created_at,
  };
}

// POST /api/matches/:id/predictions { innings, over, bucket }
router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const rawInnings = req.body?.innings;
    const rawOver = req.body?.over;
    const bucket = req.body?.bucket;

    const innings = Number(rawInnings);
    const over = Number(rawOver);

    if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1) {
      return res.status(400).json({ error: 'over must be a positive integer' });
    }
    if (!PREDICTION_BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be "0-5", "6-10", or "11+"' });
    }

    const outcome = await withTransaction(async (client) => {
      // Lock the match row so concurrent ball-1 delivery and prediction cannot interleave
      const { rows: matchRows } = await client.query(
        'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
        [matchId]
      );
      if (matchRows.length === 0) {
        return { status: 404, body: { error: 'Match not found' } };
      }

      const match = matchRows[0];
      if (over > match.overs_limit) {
        return {
          status: 400,
          body: { error: `over must be between 1 and ${match.overs_limit}` },
        };
      }

      const { rows: latestRows } = await client.query(
        `SELECT innings, over_num
         FROM balls
         WHERE match_id = $1 AND loop_num = $2 AND innings = $3
         ORDER BY seq DESC
         LIMIT 1`,
        [matchId, match.loop_num, match.current_innings]
      );
      const latestBall = latestRows[0] || null;
      const target = getNextPredictableTarget(match, latestBall);

      if (innings !== target.innings || over !== target.over) {
        return {
          status: 409,
          body: {
            error: `Over locked. Only innings ${target.innings}, over ${target.over} can be predicted right now`,
          },
        };
      }

      try {
        const { rows: inserted } = await client.query(
          `INSERT INTO predictions (match_id, user_id, loop_num, innings, over_num, bucket)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [matchId, req.user.id, target.loopNum, innings, over, bucket]
        );
        return {
          status: 201,
          body: { prediction: formatPredictionRow(inserted[0]) },
        };
      } catch (err) {
        if (err.code === '23505') {
          return {
            status: 409,
            body: { error: 'You have already predicted this over' },
          };
        }
        throw err;
      }
    });

    return res.status(outcome.status).json(outcome.body);
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/predictions (logged-in user's predictions for this match)
router.get('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { rows: matchRows } = await query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [matchId, req.user.id]
    );

    return res.json({ predictions: rows.map(formatPredictionRow) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { rows: matchRows } = await query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const leaderboard = await getLeaderboard(matchId);
    return res.json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
