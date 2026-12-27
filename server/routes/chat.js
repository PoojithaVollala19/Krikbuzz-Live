const express = require('express');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { moderateChatMessage } = require('../llm');

function formatChatRow(row) {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    userId: row.user_id,
    name: row.user_name,
    text: row.text,
    createdAt: row.created_at,
  };
}

function createChatRouter({
  moderateFn = moderateChatMessage,
  rateLimitMax = 5,
  rateLimitWindowMs = 10_000,
} = {}) {
  const router = express.Router({ mergeParams: true });

  const chatLimiter = createRateLimiter({
    windowMs: rateLimitWindowMs,
    max: rateLimitMax,
    keyFn: (req) => `chat:${req.user.id}`,
    message: 'Too many chat messages. Limit is 5 messages per 10 seconds.',
  });

  // GET /api/matches/:id/chat -> last 50 messages, oldest first
  router.get('/:id/chat', async (req, res, next) => {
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
        `SELECT id, match_id, user_id, user_name, text, created_at
         FROM (
           SELECT id, match_id, user_id, user_name, text, created_at
           FROM chat_messages
           WHERE match_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT 50
         ) recent
         ORDER BY created_at ASC, id ASC`,
        [matchId]
      );

      return res.json({ messages: rows.map(formatChatRow) });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/matches/:id/chat { text }
  // Order: 1. Auth (401) -> 2. Text & Match (400/404) -> 3. Rate limit (429) -> 4+5. Moderation (422) -> 6. Save & broadcast
  router.post(
    '/:id/chat',
    requireAuth,
    async (req, res, next) => {
      try {
        const rawText = req.body?.text;
        if (typeof rawText !== 'string') {
          return res.status(400).json({ error: 'Message text is required' });
        }
        const text = rawText.trim();
        if (text.length < 1 || text.length > 300) {
          return res.status(400).json({ error: 'Message must be between 1 and 300 characters' });
        }

        const matchId = req.params.id;
        const { rows: matchRows } = await query(
          'SELECT id, loop_num, last_seq FROM matches WHERE id = $1',
          [matchId]
        );
        if (matchRows.length === 0) {
          return res.status(404).json({ error: 'Match not found' });
        }

        req.chatMatch = matchRows[0];
        req.chatText = text;
        return next();
      } catch (err) {
        return next(err);
      }
    },
    chatLimiter,
    async (req, res, next) => {
      try {
        const matchId = req.params.id;
        const text = req.chatText;

        const modResult = await moderateFn(text, {
          purpose: 'moderation',
          loop: req.chatMatch?.loop_num ?? null,
          seq: req.chatMatch?.last_seq ?? null,
        });
        if (modResult.decision === 'BLOCK') {
          return res.status(422).json({
            error: 'Message blocked by moderation. Please keep chat respectful.',
          });
        }

        const { rows } = await query(
          `INSERT INTO chat_messages (match_id, user_id, user_name, text)
           VALUES ($1, $2, $3, $4)
           RETURNING id, match_id, user_id, user_name, text, created_at`,
          [matchId, req.user.id, req.user.name, text]
        );

        const message = formatChatRow(rows[0]);

        const wsHub = req.app.locals.wsHub;
        if (wsHub && typeof wsHub.broadcastToMatch === 'function') {
          wsHub.broadcastToMatch(matchId, {
            type: 'chat',
            matchId,
            id: message.id,
            userId: message.userId,
            name: message.name,
            text: message.text,
            createdAt: message.createdAt,
          });
        }

        return res.status(201).json({ message });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}

module.exports = {
  createChatRouter,
  formatChatRow,
};
