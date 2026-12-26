require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const express = require('express');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { stepMatch, createSimulator } = require('../server/simulator');
const { createRateLimiter } = require('../server/middleware/rateLimit');
const { app } = require('../server/index');

const TEST_MATCH_ID = `test-auth-${Date.now()}`;
const RUN_TAG = Date.now();
const createdEmails = [];

function trackEmail(email) {
  const normalized = email.trim().toLowerCase();
  createdEmails.push(normalized);
  return normalized;
}

describe('Module 4: authentication, roles & admin simulate', () => {
  let server;
  let baseUrl;
  let lockHeld = true;
  let simulator;

  before(async () => {
    await initDb();

    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num
       )
       VALUES ($1, 'Auth Test Match', 'T20', 2, 'India', 'Australia', 'India', 'Australia', 'live', 1, 1)`,
      [TEST_MATCH_ID]
    );

    simulator = createSimulator({
      matchId: TEST_MATCH_ID,
      stepFn: stepMatch,
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });

    app.locals.simulatorControl = {
      isLockHolder: () => lockHeld,
      triggerStep: (id) => simulator.triggerStep(id),
    };

    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    delete app.locals.simulatorControl;
    simulator.stop();
    if (createdEmails.length > 0) {
      await query('DELETE FROM users WHERE LOWER(email) = ANY($1)', [createdEmails]);
    }
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  it('fails fast at startup when JWT_SECRET is missing', () => {
    const result = spawnSync('node', ['server/index.js'], {
      env: { ...process.env, JWT_SECRET: '' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('JWT_SECRET environment variable is required'));
  });

  it('signup always creates fan even if role=admin is sent, normalizes email, and rejects duplicates with 409', async () => {
    const rawEmail = `  Fan.${RUN_TAG}@Example.COM `;
    const normalized = trackEmail(rawEmail);

    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: rawEmail,
        password: 'password123',
        name: 'Test Fan',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const body = await signupRes.json();
    assert.ok(body.token);
    assert.equal(body.user.email, normalized);
    assert.equal(body.user.name, 'Test Fan');
    assert.equal(body.user.role, 'fan');
    assert.equal(body.user.password, undefined);
    assert.equal(body.user.password_hash, undefined);

    // Duplicate email -> 409
    const dupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: normalized,
        password: 'password123',
        name: 'Duplicate Fan',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Short password -> 400
    const badRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `short.${RUN_TAG}@example.com`,
        password: 'short',
        name: 'Short',
      }),
    });
    assert.equal(badRes.status, 400);
  });

  it('login returns 401 with same message for wrong password and unknown email', async () => {
    const email = trackEmail(`login.${RUN_TAG}@example.com`);

    await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'correct-password',
        name: 'Login User',
      }),
    });

    const wrongPwRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'wrong-password' }),
    });
    assert.equal(wrongPwRes.status, 401);
    const wrongPwBody = await wrongPwRes.json();

    const unknownEmailRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `nope.${RUN_TAG}@example.com`, password: 'wrong-password' }),
    });
    assert.equal(unknownEmailRes.status, 401);
    const unknownEmailBody = await unknownEmailRes.json();

    assert.equal(wrongPwBody.error, unknownEmailBody.error);
  });

  it('enforces /simulate roles from DB (no token 401, fan 403, admin 200, 503 without lock, 404 unknown match)', async () => {
    const userEmail = trackEmail(`simuser.${RUN_TAG}@example.com`);

    // 1. No token -> 401
    const noTokenRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
    });
    assert.equal(noTokenRes.status, 401);

    // Sign up as fan
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: userEmail,
        password: 'password123',
        name: 'Sim Tester',
      }),
    });
    const { token, user } = await signupRes.json();

    // 2. Fan token -> 403
    const fanRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(fanRes.status, 403);

    // Promote user to admin in DB (proves requireAuth reads role from DB, not token!)
    await query(`UPDATE users SET role = 'admin' WHERE id = $1`, [user.id]);

    // 3. Admin token on unknown match -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/matches/does-not-exist/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(notFoundRes.status, 404);

    // 4. Admin token when server does not hold lock -> 503
    lockHeld = false;
    const noLockRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(noLockRes.status, 503);

    // 5. Admin token when server holds lock -> 200 and advances seq monotonically
    lockHeld = true;
    const sim1 = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(sim1.status, 200);
    const body1 = await sim1.json();
    assert.equal(body1.status, 'ok');
    assert.equal(body1.ball.seq, 1);

    const sim2 = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(sim2.status, 200);
    const body2 = await sim2.json();
    assert.equal(body2.ball.seq, 2);
  });

  it('rate limits by X-Forwarded-For behind proxy and returns 429', async () => {
    const proxyApp = express();
    proxyApp.set('trust proxy', 1);
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
    proxyApp.post('/test-limit', limiter, (req, res) => res.json({ ok: true }));

    const proxyServer = http.createServer(proxyApp);
    await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
    const { port } = proxyServer.address();

    try {
      for (let i = 0; i < 3; i += 1) {
        const res = await fetch(`http://127.0.0.1:${port}/test-limit`, {
          method: 'POST',
          headers: { 'X-Forwarded-For': '203.0.113.10' },
        });
        assert.equal(res.status, 200);
      }

      // 4th request from same forwarded IP is blocked with 429
      const blocked = await fetch(`http://127.0.0.1:${port}/test-limit`, {
        method: 'POST',
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      assert.equal(blocked.status, 429);

      // Different forwarded IP is still allowed
      const otherIp = await fetch(`http://127.0.0.1:${port}/test-limit`, {
        method: 'POST',
        headers: { 'X-Forwarded-For': '203.0.113.11' },
      });
      assert.equal(otherIp.status, 200);
    } finally {
      await new Promise((resolve) => proxyServer.close(resolve));
    }
  });
});
