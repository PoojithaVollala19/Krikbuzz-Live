const express = require('express');
const { query } = require('../db');
const { createRateLimiter } = require('../middleware/rateLimit');
const { createAskService } = require('../ask');

function createAskRouter({
  askService = createAskService(),
  rateLimitMax = 12,
  rateLimitWindowMs = 60_000,
} = {}) {
  const router = express.Router({ mergeParams: true });

  const askLimiter = createRateLimiter({
    windowMs: rateLimitWindowMs,
    max: rateLimitMax,
    keyFn: (req) => `ask:${req.ip}`,
    message: 'Too many Ask requests. Please wait a minute before asking again.',
  });

  // POST /api/matches/:id/ask { question } -> { "answer": "..." }
  router.post(
    '/:id/ask',
    askLimiter,
    async (req, res, next) => {
      try {
        const rawQuestion = req.body?.question;
        if (typeof rawQuestion !== 'string') {
          return res.status(400).json({ error: 'Question is required' });
        }
        const question = rawQuestion.trim();
        if (question.length < 1 || question.length > 200) {
          return res.status(400).json({ error: 'Question must be between 1 and 200 characters' });
        }

        const matchId = req.params.id;
        const { rows: matchRows } = await query(
          'SELECT * FROM matches WHERE id = $1',
          [matchId]
        );
        if (matchRows.length === 0) {
          return res.status(404).json({ error: 'Match not found' });
        }

        const match = matchRows[0];
        const { rows: loopBalls } = await query(
          `SELECT * FROM balls
           WHERE match_id = $1 AND loop_num = $2
           ORDER BY seq ASC`,
          [matchId, match.loop_num]
        );

        const result = await askService.answerQuestion(match, loopBalls, question);
        return res.json({ answer: result.answer });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}

module.exports = { createAskRouter };
