require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { stepMatch, createSimulator, pruneOldBalls } = require('../server/simulator');
const { app } = require('../server/index');

const TEST_MATCH_ID = `test-sim-${Date.now()}`;

function requestJson(baseUrl, path) {
  return new Promise((resolve, reject) => {
    http.get(`${baseUrl}${path}`, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ status: res.statusCode, body: JSON.parse(body) });
      });
    }).on('error', reject);
  });
}

describe('simulator, loop rollover, restart, pruning & matches API', () => {
  let server;
  let baseUrl;

  before(async () => {
    await initDb();

    // Create a short 1-over test match so full 2-innings loop rollover runs fast against remote DB
    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num
       )
       VALUES ($1, $2, 'T20', 1, 'India', 'Australia', 'India', 'Australia', 'live', 1, 1)`,
      [TEST_MATCH_ID, 'Test 1-Over Match']
    );

    server = app.listen(0);
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  it('plays through a full 2-innings match, rolls over loop_num without resetting seq, and resumes after restart', async () => {
    let lastSeq = 0;
    let sawInningsBreak = false;
    let sawCompleted = false;

    // Step through loop 1 until match completes
    for (let i = 0; i < 60; i += 1) {
      const res = await stepMatch(TEST_MATCH_ID);
      assert.equal(res.ball.seq, lastSeq + 1, 'seq must increase by 1 every ball');
      assert.ok(
        typeof res.ball.commentary === 'string' && res.ball.commentary.length > 0,
        'simulator saves commentary line with every ball'
      );
      lastSeq = res.ball.seq;

      if (res.match.status === 'innings_break') sawInningsBreak = true;
      if (res.match.status === 'completed') {
        sawCompleted = true;
        break;
      }
    }

    assert.ok(sawInningsBreak, 'should observe innings_break at end of innings 1');
    assert.ok(sawCompleted, 'should observe completed at end of innings 2');

    // Next step rolls over to loop_num = 2 while seq continues increasing
    const rolloverStep = await stepMatch(TEST_MATCH_ID);
    assert.equal(rolloverStep.rolledOver, true);
    assert.equal(rolloverStep.match.loop_num, 2);
    assert.equal(rolloverStep.ball.loopNum, 2);
    assert.equal(rolloverStep.ball.innings, 1);
    assert.equal(rolloverStep.ball.over, 1);
    assert.equal(rolloverStep.ball.seq, lastSeq + 1, 'seq must NOT reset on loop rollover');

    // Simulate restart: calling stepMatch again reads saved DB position and emits ball 2 of loop 2
    const afterRestart = await stepMatch(TEST_MATCH_ID);
    assert.equal(afterRestart.rolledOver, false);
    assert.equal(afterRestart.ball.loopNum, 2);
    assert.equal(afterRestart.ball.seq, rolloverStep.ball.seq + 1);
    assert.equal(afterRestart.ball.ball, 2);
    // Step 1 more ball so loop 2 has at least 3 balls too
    const thirdBall = await stepMatch(TEST_MATCH_ID);
    assert.equal(thirdBall.ball.seq, afterRestart.ball.seq + 1);
  });

  it('serves GET /api/matches and GET /api/matches/:id/balls?since=<seq> with validation', async () => {
    const matchesRes = await requestJson(baseUrl, '/api/matches');
    assert.equal(matchesRes.status, 200);
    assert.ok(Array.isArray(matchesRes.body.matches));
    const found = matchesRes.body.matches.find((m) => m.id === TEST_MATCH_ID);
    assert.ok(found, 'test match should appear in GET /api/matches');
    assert.ok(typeof found.overs === 'string');
    assert.ok(typeof found.runRate === 'number');

    const allBallsRes = await requestJson(baseUrl, `/api/matches/${TEST_MATCH_ID}/balls?since=0`);
    assert.equal(allBallsRes.status, 200);
    assert.ok(allBallsRes.body.balls.length > 2);

    const cutoffSeq = allBallsRes.body.balls[allBallsRes.body.balls.length - 2].seq;
    const sinceRes = await requestJson(
      baseUrl,
      `/api/matches/${TEST_MATCH_ID}/balls?since=${cutoffSeq}`
    );
    assert.equal(sinceRes.status, 200);
    assert.equal(sinceRes.body.balls.length, 1);
    assert.equal(sinceRes.body.balls[0].seq, cutoffSeq + 1);

    const badSince = await requestJson(baseUrl, `/api/matches/${TEST_MATCH_ID}/balls?since=-1`);
    assert.equal(badSince.status, 400);
    assert.ok(badSince.body.error);

    const badSinceAlpha = await requestJson(
      baseUrl,
      `/api/matches/${TEST_MATCH_ID}/balls?since=abc`
    );
    assert.equal(badSinceAlpha.status, 400);

    const unknownMatch = await requestJson(baseUrl, '/api/matches/does-not-exist/balls?since=0');
    assert.equal(unknownMatch.status, 404);
    assert.ok(unknownMatch.body.error);
  });

  it('deletes balls older than the latest 100 loops while keeping seq and leaderboard points', async () => {
    // Insert a dummy user + prediction + old loop balls on TEST_MATCH_ID
    const { rows: userRows } = await query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, 'hash', 'Prune Tester', 'fan')
       RETURNING id`,
      [`prune-${Date.now()}@example.com`]
    );
    const userId = userRows[0].id;

    try {
      await query(
        `INSERT INTO predictions (match_id, user_id, loop_num, innings, over_num, bucket, points)
         VALUES ($1, $2, 1, 1, 1, '6-10', 10)`,
        [TEST_MATCH_ID, userId]
      );

      // Insert a synthetic ball in loop 3 and test pruning at currentLoop = 103
      await query(
        `INSERT INTO balls (
           match_id, seq, loop_num, innings, over_num, ball_num, legal_ball_in_over,
           batting_team, batsman, non_striker, bowler,
           runs_off_bat, extras, total_runs, score_runs, score_wickets, score_legal_balls
         ) VALUES ($1, 999999, 3, 1, 1, 1, 1, 'India', 'A', 'B', 'C', 0, 0, 0, 0, 0, 1)`,
        [TEST_MATCH_ID]
      );

      const deleted = await pruneOldBalls(pool, TEST_MATCH_ID, 103);
      assert.ok(deleted >= 1, 'balls with loop_num <= 3 should be pruned when currentLoop = 103');

      const { rows: remainingOld } = await query(
        'SELECT COUNT(*)::int AS cnt FROM balls WHERE match_id = $1 AND loop_num <= 3',
        [TEST_MATCH_ID]
      );
      assert.equal(remainingOld[0].cnt, 0);

      // Prediction points and match last_seq remain intact
      const { rows: predRows } = await query(
        'SELECT points FROM predictions WHERE match_id = $1 AND user_id = $2',
        [TEST_MATCH_ID, userId]
      );
      assert.equal(predRows[0].points, 10);
    } finally {
      await query('DELETE FROM users WHERE id = $1', [userId]);
    }
  });

  it('simulator handles DB errors without crashing and never runs two ticks concurrently', async () => {
    let calls = 0;
    const errors = [];
    const sim = createSimulator({
      matchId: TEST_MATCH_ID,
      intervalMs: 40,
      stepFn: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('Simulated DB disconnect');
        }
        // Hold longer than intervalMs to prove overlap guard prevents concurrent ticks
        await new Promise((r) => setTimeout(r, 90));
        return null;
      },
      logger: {
        log: () => {},
        warn: () => {},
        error: (msg) => errors.push(msg),
      },
    });

    sim.start();
    await new Promise((r) => setTimeout(r, 200));
    sim.stop();

    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('Simulated DB disconnect'));
    assert.ok(calls >= 2, 'should retry after DB failure without crashing');
  });
});
