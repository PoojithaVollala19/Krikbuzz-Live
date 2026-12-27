require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { WebSocket } = require('ws');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { checkWordList } = require('../server/moderation');
const { createLlmService } = require('../server/llm');
const { createChatRouter } = require('../server/routes/chat');
const { createWsHub } = require('../server/ws');
const authRouter = require('../server/routes/auth');

const TEST_MATCH_ID = `test-chat-${Date.now()}`;
const RUN_TAG = Date.now();
const createdEmails = [];

describe('Module 6: fan chat, rate limit & layered moderation', () => {
  let server;
  let wsHub;
  let baseUrl;
  let wsUrl;
  let fanA;
  let fanB;
  let fanC;
  let llmBehavior = 'ALLOW';

  before(async () => {
    await initDb();

    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num
       )
       VALUES ($1, 'Chat Test Match', 'T20', 20, 'India', 'Australia', 'India', 'Australia', 'live', 1, 1)`,
      [TEST_MATCH_ID]
    );

    const mockLlm = createLlmService({
      apiKey: 'mock-key',
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 80,
      cooldownMs: 5000,
      logger: { warn: () => {} },
      fetchFn: async () => {
        if (llmBehavior === 'DOWN') {
          throw new Error('Network down');
        }
        if (llmBehavior === 'TIMEOUT') {
          await new Promise((r) => setTimeout(r, 200));
          return new Response('{}', { status: 200 });
        }
        if (llmBehavior === 'QUOTA_429') {
          return new Response('{}', { status: 429 });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: llmBehavior }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    const testApp = express();
    testApp.use(express.json());
    testApp.use('/api/auth', authRouter);
    testApp.use(
      '/api/matches',
      createChatRouter({
        moderateFn: (text) => mockLlm.moderateChatMessage(text),
      })
    );

    server = http.createServer(testApp);
    wsHub = createWsHub({
      server,
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });
    testApp.locals.wsHub = wsHub;

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        wsUrl = `ws://127.0.0.1:${port}/ws?matchId=${TEST_MATCH_ID}`;
        resolve();
      });
    });

    async function makeUser(tag) {
      const email = `chat-${tag}-${RUN_TAG}@example.com`;
      createdEmails.push(email);
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password123', name: `Chat ${tag}` }),
      });
      return res.json();
    }

    fanA = await makeUser('a');
    fanB = await makeUser('b');
    fanC = await makeUser('c');
  });

  after(async () => {
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    if (createdEmails.length > 0) {
      await query('DELETE FROM users WHERE LOWER(email) = ANY($1)', [createdEmails]);
    }
    await pool.end();
  });

  it('word list blocks English, Hindi, Telugu, symbols, repeats, and spaced-out abuse while allowing innocent words', () => {
    assert.equal(checkWordList('what a killer yorker').blocked, false);
    assert.equal(checkWordList('classic pass across the grass').blocked, false);
    assert.equal(checkWordList('what a waste of a review').blocked, false);

    assert.equal(checkWordList('you f*u*c*k*i*n*g idiot').blocked, true);
    assert.equal(checkWordList('fuuuuuuck this').blocked, true);
    assert.equal(checkWordList('f u c k off').blocked, true);
    assert.equal(checkWordList('b.i.t.c.h please').blocked, true);
    assert.equal(checkWordList('m@d@rch0d').blocked, true);
    assert.equal(checkWordList('b h e n c h o d').blocked, true);
    assert.equal(checkWordList('l@nja').blocked, true);
    assert.equal(checkWordList('l a n j a').blocked, true);
    assert.equal(checkWordList('मादरचोद').blocked, true);
    assert.equal(checkWordList('లంజ').blocked, true);
  });

  it('enforces check order (401, 400, 404), allows "what a killer yorker", blocks abuse (422) without saving, and broadcasts over WS', async () => {
    llmBehavior = 'ALLOW';

    // Connect WS observer
    const ws = new WebSocket(wsUrl);
    const wsMsgs = [];
    await new Promise((resolve, reject) => {
      ws.on('message', (d) => wsMsgs.push(JSON.parse(String(d))));
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    try {
      // 1. No token -> 401
      const noAuth = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'hello' }),
      });
      assert.equal(noAuth.status, 401);

      // 2. Empty / too long -> 400; unknown match -> 404
      const emptyRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanA.token}`,
        },
        body: JSON.stringify({ text: '   ' }),
      });
      assert.equal(emptyRes.status, 400);

      const longRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanA.token}`,
        },
        body: JSON.stringify({ text: 'a'.repeat(301) }),
      });
      assert.equal(longRes.status, 400);

      const unknownRes = await fetch(`${baseUrl}/api/matches/no-such-match/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanA.token}`,
        },
        body: JSON.stringify({ text: 'hello' }),
      });
      assert.equal(unknownRes.status, 404);

      // 3. Allowed innocent cricket phrase
      const okRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanA.token}`,
        },
        body: JSON.stringify({ text: 'what a killer yorker' }),
      });
      assert.equal(okRes.status, 201);
      const okJson = await okRes.json();
      assert.equal(okJson.message.text, 'what a killer yorker');

      // 4. Abuse & spaced-out abuse -> 422, not saved
      for (const badText of ['you bastard', 'f u c k', 'erripuku']) {
        const badRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fanA.token}`,
          },
          body: JSON.stringify({ text: badText }),
        });
        assert.equal(badRes.status, 422);
      }

      // 5. LLM BLOCK -> 422, not saved
      llmBehavior = 'BLOCK';
      const llmBlocked = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanA.token}`,
        },
        body: JSON.stringify({ text: 'subtle hate message' }),
      });
      assert.equal(llmBlocked.status, 422);

      // Wait briefly for WS message
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(wsMsgs.length, 1);
      assert.equal(wsMsgs[0].type, 'chat');
      assert.equal(wsMsgs[0].seq, undefined);
      assert.equal(wsMsgs[0].text, 'what a killer yorker');
      assert.equal(wsMsgs[0].name, 'Chat a');
      assert.ok(wsMsgs[0].id);
      assert.ok(wsMsgs[0].createdAt);

      // Verify blocked messages were NOT saved in DB
      const { rows: dbRows } = await query(
        'SELECT text FROM chat_messages WHERE match_id = $1 ORDER BY id ASC',
        [TEST_MATCH_ID]
      );
      assert.equal(dbRows.length, 1);
      assert.equal(dbRows[0].text, 'what a killer yorker');
    } finally {
      ws.close();
    }
  });

  it('rate limits sixth fast message (429) and falls back to word list when LLM is down or 429', async () => {
    llmBehavior = 'DOWN';

    // Fan B sends 5 fast messages (should all succeed with 201 even when LLM is down!)
    for (let i = 1; i <= 5; i += 1) {
      const res = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanB.token}`,
        },
        body: JSON.stringify({ text: `Cheer message ${i}` }),
      });
      assert.equal(res.status, 201);
    }

    // 6th fast message within 10s -> 429
    const sixth = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanB.token}`,
      },
      body: JSON.stringify({ text: 'Cheer message 6' }),
    });
    assert.equal(sixth.status, 429);

    // Word list still blocks even when LLM is down (using fresh fanC within rate limit)
    const downAbuse = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanC.token}`,
      },
      body: JSON.stringify({ text: 'bhenchod' }),
    });
    assert.equal(downAbuse.status, 422);

    // Verify LLM 429 triggers cooldown so next call skips fetchFn
    let fetchCalls = 0;
    const cooldownLlm = createLlmService({
      apiKey: 'mock-key',
      cooldownMs: 5000,
      logger: { warn: () => {} },
      fetchFn: async () => {
        fetchCalls += 1;
        return new Response('{}', { status: 429 });
      },
    });
    const r1 = await cooldownLlm.moderateChatMessage('great bowling');
    assert.equal(r1.decision, 'ALLOW');
    assert.equal(fetchCalls, 1);
    assert.equal(cooldownLlm.isInCooldown(), true);

    const r2 = await cooldownLlm.moderateChatMessage('another great ball');
    assert.equal(r2.decision, 'ALLOW');
    assert.equal(fetchCalls, 1, 'should not call LLM again during 429 cooldown');

    // GET /chat returns messages oldest first
    const getRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/chat`);
    assert.equal(getRes.status, 200);
    const { messages } = await getRes.json();
    assert.equal(messages.length, 6);
    assert.equal(messages[0].text, 'what a killer yorker');
    assert.equal(messages[5].text, 'Cheer message 5');
  });
});
