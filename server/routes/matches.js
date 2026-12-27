const express = require('express');
const { query } = require('../db');
const {
  formatOvers,
  calculateRunRate,
  computeInningsStats,
  getNextPredictableTarget,
  buildFullScorecard,
} = require('../score');
const { TEAMS } = require('../data/demoMatch');
const { formatBallRow } = require('../simulator');
const { formatSummaryRow } = require('../summaries');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// GET /api/matches -> { "matches": [...] }
router.get('/', async (req, res, next) => {
  try {
    const { rows: matchRows } = await query(
      'SELECT * FROM matches ORDER BY id ASC'
    );

    const matches = await Promise.all(
      matchRows.map(async (m) => {
        const { rows: ballRows } = await query(
          `SELECT * FROM balls
           WHERE match_id = $1 AND loop_num = $2 AND innings = $3
           ORDER BY seq ASC`,
          [m.id, m.loop_num, m.current_innings]
        );

        const battingLineup = TEAMS[m.batting_team]?.players || [];
        const stats = computeInningsStats(ballRows, battingLineup);
        const latestBall = ballRows.length > 0 ? ballRows[ballRows.length - 1] : null;
        const nextOver = getNextPredictableTarget(m, latestBall);

        return {
          id: m.id,
          title: m.title,
          format: m.format,
          oversLimit: m.overs_limit,
          teamHome: m.team_home,
          teamAway: m.team_away,
          battingTeam: m.batting_team,
          bowlingTeam: m.bowling_team,
          status: m.status,
          currentInnings: m.current_innings,
          loopNum: m.loop_num,
          runs: m.runs,
          wickets: m.wickets,
          overs: formatOvers(m.legal_balls),
          legalBalls: m.legal_balls,
          runRate: calculateRunRate(m.runs, m.legal_balls),
          target: m.target,
          lastSeq: m.last_seq,
          resultText: m.result_text,
          nextOver,
          batters: {
            striker: stats.striker,
            nonStriker: stats.nonStriker,
          },
          bowler: stats.bowler,
          updatedAt: m.updated_at,
        };
      })
    );

    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/balls?since=<seq> -> { "balls": [...] }
router.get('/:id/balls', async (req, res, next) => {
  try {
    const matchId = req.params.id;

    let since = 0;
    if (req.query.since !== undefined) {
      const raw = String(req.query.since).trim();
      if (!/^\d+$/.test(raw)) {
        return res.status(400).json({ error: 'Invalid since parameter' });
      }
      since = Number(raw);
      if (!Number.isSafeInteger(since) || since < 0) {
        return res.status(400).json({ error: 'Invalid since parameter' });
      }
    }

    const { rows: matchRows } = await query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows: ballRows } = await query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [matchId, since]
    );

    res.json({ balls: ballRows.map(formatBallRow) });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/scorecard?loop=<n>
router.get('/:id/scorecard', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { rows: matchRows } = await query(
      'SELECT * FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const match = matchRows[0];

    let loopNum = match.loop_num;
    if (req.query.loop !== undefined) {
      const raw = String(req.query.loop).trim();
      if (!/^\d+$/.test(raw)) {
        return res.status(400).json({ error: 'Invalid loop parameter' });
      }
      loopNum = Number(raw);
      if (!Number.isSafeInteger(loopNum) || loopNum < 1) {
        return res.status(400).json({ error: 'Invalid loop parameter' });
      }
    }

    const [{ rows: loopBalls }, { rows: predRows }] = await Promise.all([
      query(
        `SELECT * FROM balls
         WHERE match_id = $1 AND loop_num = $2
         ORDER BY seq ASC`,
        [matchId, loopNum]
      ),
      query(
        `SELECT u.id AS user_id,
                u.name,
                COALESCE(SUM(p.points), 0)::int AS points,
                COUNT(*) FILTER (WHERE p.points = 10)::int AS correct,
                COUNT(p.id)::int AS total
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1 AND p.loop_num = $2
         GROUP BY u.id, u.name
         ORDER BY points DESC, correct DESC, total ASC, u.id ASC
         LIMIT 3`,
        [matchId, loopNum]
      ),
    ]);

    const scorecard = buildFullScorecard(match, loopNum, loopBalls);
    const topPredictors = predRows.map((r, idx) => ({
      rank: idx + 1,
      userId: r.user_id,
      name: r.name,
      points: r.points,
      correct: r.correct,
      total: r.total,
    }));

    return res.json({
      ...scorecard,
      topPredictors,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/summaries?loop=<n>
router.get('/:id/summaries', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { rows: matchRows } = await query(
      'SELECT * FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const match = matchRows[0];

    let loopNum = match.loop_num;
    if (req.query.loop !== undefined) {
      const raw = String(req.query.loop).trim();
      if (!/^\d+$/.test(raw)) {
        return res.status(400).json({ error: 'Invalid loop parameter' });
      }
      loopNum = Number(raw);
      if (!Number.isSafeInteger(loopNum) || loopNum < 1) {
        return res.status(400).json({ error: 'Invalid loop parameter' });
      }
    }

    const { rows } = await query(
      `SELECT * FROM match_summaries
       WHERE match_id = $1 AND loop_num = $2
       ORDER BY innings ASC`,
      [matchId, loopNum]
    );

    return res.json({
      matchId,
      loopNum,
      summaries: rows.map((row) => formatSummaryRow(row, match)),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/simulate (admin only)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { rows: matchRows } = await query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const simControl = req.app.locals.simulatorControl;
    if (!simControl || !simControl.isLockHolder()) {
      return res.status(503).json({ error: 'This server does not hold the simulator lock' });
    }

    const result = await simControl.triggerStep(matchId, { isAdmin: true });
    return res.json({
      status: 'ok',
      ball: result.ball,
      match: {
        id: result.match.id,
        loopNum: result.match.loop_num,
        lastSeq: result.match.last_seq,
        status: result.match.status,
        runs: result.match.runs,
        wickets: result.match.wickets,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
