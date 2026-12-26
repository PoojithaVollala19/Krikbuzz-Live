require('dotenv/config');
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { pool } = require('../server/db');
const { createSimulatorLeader } = require('../server/simulator');
const { app } = require('../server/index');

describe('Step 5: Render readiness & advisory lock leader election', () => {
  after(async () => {
    await pool.end();
  });

  it('returns JSON 404 for unknown /api routes and HTML for non-API GET routes', async () => {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const apiRes = await fetch(`http://127.0.0.1:${port}/api/does-not-exist`);
      assert.equal(apiRes.status, 404);
      assert.ok(apiRes.headers.get('content-type').includes('application/json'));
      const apiJson = await apiRes.json();
      assert.deepEqual(apiJson, { error: 'Not found' });

      const spaRes = await fetch(`http://127.0.0.1:${port}/some-client-route`);
      assert.equal(spaRes.status, 200);
      assert.ok(spaRes.headers.get('content-type').includes('text/html'));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('fails fast at startup with a clear message when DATABASE_URL is missing', () => {
    const env = { ...process.env, DATABASE_URL: '' };
    const result = spawnSync('node', ['server/index.js'], {
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('DATABASE_URL environment variable is required'));
  });

  it('allows only one advisory-lock holder at a time and hands over when the first stops', async () => {
    const testLockKey = 987654321;
    let sim1Starts = 0;
    let sim1Stops = 0;
    let sim2Starts = 0;
    let sim2Stops = 0;

    const sim1 = {
      start: () => {
        sim1Starts += 1;
      },
      stop: () => {
        sim1Stops += 1;
      },
      waitForIdle: async () => {},
    };
    const sim2 = {
      start: () => {
        sim2Starts += 1;
      },
      stop: () => {
        sim2Stops += 1;
      },
      waitForIdle: async () => {},
    };

    const quietLogger = { log: () => {}, warn: () => {}, error: () => {} };
    const leader1 = createSimulatorLeader({
      matchId: 'demo',
      lockKey: testLockKey,
      retryIntervalMs: 150,
      simulator: sim1,
      logger: quietLogger,
    });
    const leader2 = createSimulatorLeader({
      matchId: 'demo',
      lockKey: testLockKey,
      retryIntervalMs: 150,
      simulator: sim2,
      logger: quietLogger,
    });

    try {
      leader1.start();
      // Wait for leader1 to acquire the lock
      const deadline1 = Date.now() + 5000;
      while (!leader1.isLockHolder() && Date.now() < deadline1) {
        await new Promise((r) => setTimeout(r, 30));
      }
      assert.equal(leader1.isLockHolder(), true);
      assert.equal(sim1Starts, 1);

      // Start leader2 while leader1 holds the lock: leader2 must NOT start sim2
      leader2.start();
      await new Promise((r) => setTimeout(r, 700));
      assert.equal(leader2.isLockHolder(), false);
      assert.equal(sim2Starts, 0);

      // Release leader1: leader2 should acquire the lock on retry
      await leader1.stop();
      assert.equal(sim1Stops, 1);

      const deadline2 = Date.now() + 5000;
      while (!leader2.isLockHolder() && Date.now() < deadline2) {
        await new Promise((r) => setTimeout(r, 30));
      }
      assert.equal(leader2.isLockHolder(), true);
      assert.equal(sim2Starts, 1);
    } finally {
      await leader1.stop();
      await leader2.stop();
      assert.ok(sim2Stops >= 0);
    }
  });
});
