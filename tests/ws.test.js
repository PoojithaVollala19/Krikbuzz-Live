require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { WebSocket } = require('ws');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { stepMatch } = require('../server/simulator');
const { createWsHub, CLOSE_CODES } = require('../server/ws');
const { app } = require('../server/index');

const TEST_MATCH_ID = `test-ws-${Date.now()}`;

function connectWs(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const messages = [];

    ws.on('message', (data) => {
      messages.push(JSON.parse(String(data)));
    });

    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitForClose(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.once('close', (code, reason) => resolve({ code, reason: String(reason) }));
    ws.once('error', reject);
  });
}

function waitForMessages(messages, count, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (messages.length >= count) {
        resolve(messages.slice(0, count));
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${count} messages (got ${messages.length})`));
        return;
      }
      setTimeout(check, 10);
    };
    check();
  });
}

describe('WebSocket hub (/ws)', () => {
  let server;
  let wsHub;
  let wsBaseUrl;

  before(async () => {
    await initDb();
    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num
       )
       VALUES ($1, 'WS Test Match', 'T20', 2, 'India', 'Australia', 'India', 'Australia', 'live', 1, 1)`,
      [TEST_MATCH_ID]
    );

    server = http.createServer(app);
    wsHub = createWsHub({
      server,
      pingIntervalMs: 120,
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });

    await new Promise((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;
        resolve();
      });
    });
  });

  after(async () => {
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    await pool.end();
  });

  it('closes with clear codes on missing matchId, bad since, or unknown match', async () => {
    const missingMatch = await waitForClose(`${wsBaseUrl}`);
    assert.equal(missingMatch.code, CLOSE_CODES.MISSING_MATCH_ID);

    const badSince = await waitForClose(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}&since=-5`);
    assert.equal(badSince.code, CLOSE_CODES.INVALID_SINCE);

    const badSinceText = await waitForClose(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}&since=abc`);
    assert.equal(badSinceText.code, CLOSE_CODES.INVALID_SINCE);

    const unknownMatch = await waitForClose(`${wsBaseUrl}?matchId=nonexistent-match&since=0`);
    assert.equal(unknownMatch.code, CLOSE_CODES.MATCH_NOT_FOUND);
  });

  it('sends only new balls when since is omitted', async () => {
    const r1 = await stepMatch(TEST_MATCH_ID);
    wsHub.broadcastBall(r1);

    const { ws, messages } = await connectWs(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}`);
    try {
      // Wait briefly to confirm historical ball seq=1 is NOT replayed
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(messages.length, 0);

      const r2 = await stepMatch(TEST_MATCH_ID);
      wsHub.broadcastBall(r2);

      const received = await waitForMessages(messages, 1);
      assert.equal(received[0].type, 'ball');
      assert.equal(received[0].seq, r2.ball.seq);
      assert.equal(Number.isInteger(received[0].seq), true);
      assert.ok(received[0].ball);
      assert.ok(received[0].scoreboard);
      assert.ok(received[0].scoreboard.batters?.striker);
      assert.ok(received[0].scoreboard.batters?.nonStriker);
      assert.ok(received[0].scoreboard.bowler);
    } finally {
      ws.close();
    }
  });

  it('catches up missed balls on reconnect with no gap and no duplicate, including buffered live balls', async () => {
    // Client starts connected, receives seq=3, disconnects, misses seq=4 and seq=5, then reconnects
    const c1 = await connectWs(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}`);
    const r3 = await stepMatch(TEST_MATCH_ID);
    wsHub.broadcastBall(r3);
    await waitForMessages(c1.messages, 1);
    const lastSeenSeq = c1.messages[0].seq;
    c1.ws.close();

    // Bowl 2 balls while disconnected (seq 4 & 5 saved in DB)
    const r4 = await stepMatch(TEST_MATCH_ID);
    const r5 = await stepMatch(TEST_MATCH_ID);

    // Reconnect with since=lastSeenSeq AND simultaneously broadcast a live ball (r6) during DB catch-up
    const r6 = await stepMatch(TEST_MATCH_ID);
    const c2 = await connectWs(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}&since=${lastSeenSeq}`);

    try {
      // Broadcast r6 while catch-up may still be running or right after; dedupe must prevent duplicates
      wsHub.broadcastBall(r6);

      // Also bowl and broadcast r7 after catch-up
      const r7 = await stepMatch(TEST_MATCH_ID);
      wsHub.broadcastBall(r7);

      const received = await waitForMessages(c2.messages, 4, 5000);
      // Give a brief window to ensure no duplicate 5th message arrives
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(c2.messages.length, 4, 'must receive exactly 4 balls with zero duplicates');

      const seqs = received.map((m) => m.seq);
      assert.deepEqual(seqs, [r4.ball.seq, r5.ball.seq, r6.ball.seq, r7.ball.seq]);
    } finally {
      c2.ws.close();
    }
  });

  it('fans out each ball to 100 clients within 1 second and isolates bad sockets', async () => {
    const clients = await Promise.all(
      Array.from({ length: 100 }, () => connectWs(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}`))
    );

    try {
      const joinDeadline = Date.now() + 5000;
      while (wsHub.getClientCount(TEST_MATCH_ID) < 100 && Date.now() < joinDeadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.equal(wsHub.getClientCount(TEST_MATCH_ID), 100);

      // Force one client's underlying send to throw to prove bad-socket isolation
      const sabotaged = clients[0];
      sabotaged.ws.send = () => {
        throw new Error('Broken socket');
      };

      const nextStep = await stepMatch(TEST_MATCH_ID);
      const sentAt = Date.now();
      wsHub.broadcastBall(nextStep);

      const healthyClients = clients.slice(1);
      await Promise.all(healthyClients.map((c) => waitForMessages(c.messages, 1, 1000)));
      const elapsedMs = Date.now() - sentAt;

      assert.ok(elapsedMs < 1000, `100-client fan-out took ${elapsedMs}ms (must be < 1000ms)`);
      for (const c of healthyClients) {
        assert.equal(c.messages[0].type, 'ball');
        assert.equal(c.messages[0].seq, nextStep.ball.seq);
      }
    } finally {
      for (const c of clients) {
        try {
          c.ws.close();
        } catch (_) {}
      }
    }
  });

  it('removes dead sockets that stop responding to pings', async () => {
    const { ws } = await connectWs(`${wsBaseUrl}?matchId=${TEST_MATCH_ID}`);
    // Suppress automatic pong response on client socket to simulate dead client
    ws.pong = () => {};
    ws._sender.pong = () => {};

    // Wait up to 1500ms for >= 2 ping cycles (pingIntervalMs = 120ms) to terminate the dead socket
    const deadline = Date.now() + 1500;
    while (
      Date.now() < deadline &&
      (ws.readyState === WebSocket.OPEN || wsHub.getClientCount(TEST_MATCH_ID) > 0)
    ) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.notEqual(ws.readyState, WebSocket.OPEN);
    assert.equal(wsHub.getClientCount(TEST_MATCH_ID), 0);
    try {
      ws.terminate();
    } catch (_) {}
  });
});
