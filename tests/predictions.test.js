require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { runsToBucket, scorePrediction } = require('../server/score');
const { scorePendingPredictions } = require('../server/predictions');
const { pruneOldBalls } = require('../server/simulator');
const { app } = require('../server/index');

const TEST_MATCH_ID = `test-pred-${Date.now()}`;
const RUN_TAG = Date.now();
const createdEmails = [];

async function insertSyntheticBall({
  matchId,
  seq,
  loopNum = 1,
  innings = 1,
  over = 1,
  ball = 1,
  legalBallInOver = 1,
  runsOffBat = 0,
  extras = 0,
  extraType = null,
  isLegal = true,
  isWicket = false,
  scoreRuns = 0,
  scoreWickets = 0,
  scoreLegalBalls = 1,
}) {
  const totalRuns = runsOffBat + extras;
  await query(
    `INSERT INTO balls (
       match_id, seq, loop_num, innings, over_num, ball_num, legal_ball_in_over,
       batting_team, batsman, non_striker, bowler,
       runs_off_bat, extras, extra_type, total_runs,
       is_legal, is_four, is_six, is_wicket,
       score_runs, score_wickets, score_legal_balls
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       'India', 'Rohit Sharma', 'Virat Kohli', 'Mitchell Starc',
       $8, $9, $10, $11,
       $12, $13, $14, $15,
       $16, $17, $18
     )`,
    [
      matchId,
      seq,
      loopNum,
      innings,
      over,
      ball,
      legalBallInOver,
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isLegal,
      runsOffBat === 4,
      runsOffBat === 6,
      isWicket,
      scoreRuns,
      scoreWickets,
      scoreLegalBalls,
    ]
  );
}

describe('Module 5: predictions & leaderboard', () => {
  let server;
  let baseUrl;
  let userA;
  let userB;
  let userC;

  before(async () => {
    await initDb();

    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num
       )
       VALUES ($1, 'Predictions Test Match', 'T20', 2, 'India', 'Australia', 'India', 'Australia', 'live', 1, 1)`,
      [TEST_MATCH_ID]
    );

    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    async function createFan(label) {
      const email = `pred-${label}-${RUN_TAG}@example.com`;
      createdEmails.push(email);
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password123', name: `Fan ${label}` }),
      });
      return res.json();
    }

    userA = await createFan('a');
    userB = await createFan('b');
    userC = await createFan('c');
  });

  after(async () => {
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    if (createdEmails.length > 0) {
      await query('DELETE FROM users WHERE LOWER(email) = ANY($1)', [createdEmails]);
    }
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  it('scores bucket boundaries 5, 6, 10, 11 accurately', () => {
    assert.equal(runsToBucket(5), '0-5');
    assert.equal(runsToBucket(6), '6-10');
    assert.equal(runsToBucket(10), '6-10');
    assert.equal(runsToBucket(11), '11+');

    assert.equal(scorePrediction('0-5', 5).points, 10);
    assert.equal(scorePrediction('6-10', 5).points, 3);
    assert.equal(scorePrediction('11+', 5).points, 0);

    assert.equal(scorePrediction('6-10', 6).points, 10);
    assert.equal(scorePrediction('6-10', 10).points, 10);
    assert.equal(scorePrediction('0-5', 10).points, 3);
    assert.equal(scorePrediction('11+', 10).points, 3);

    assert.equal(scorePrediction('11+', 11).points, 10);
    assert.equal(scorePrediction('6-10', 11).points, 3);
    assert.equal(scorePrediction('0-5', 11).points, 0);
  });

  it('rejects unauthenticated (401), invalid (400), unknown match (404), wrong-over (409) and duplicate (409)', async () => {
    const noAuth = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(noAuth.status, 401);

    const badBucket = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '99+' }),
    });
    assert.equal(badBucket.status, 400);

    const unknownMatch = await fetch(`${baseUrl}/api/matches/unknown-match-id/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(unknownMatch.status, 404);

    // Before ball 1, only over 1 is open; over 2 is 409
    const tooEarly = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(tooEarly.status, 409);

    // Valid predictions for over 1 by A (0-5), B (6-10), C (11+)
    const okA = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(okA.status, 201);

    // Duplicate by A -> 409
    const dupA = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(dupA.status, 409);

    await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userC.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
  });

  it('locks immediately on a wide/noball, sums extras, and is safe against double scoring', async () => {
    // Bowl a wide as the very first delivery of over 1
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 1,
      loopNum: 1,
      innings: 1,
      over: 1,
      ball: 1,
      legalBallInOver: 0,
      runsOffBat: 0,
      extras: 1,
      extraType: 'wide',
      isLegal: false,
      scoreRuns: 1,
      scoreLegalBalls: 0,
    });
    await query('UPDATE matches SET runs = 1, last_seq = 1 WHERE id = $1', [TEST_MATCH_ID]);

    // Over 1 must now be locked (409) even though 0 legal balls have been bowled
    const lateOnWide = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(lateOnWide.status, 409);

    // Over 2 is now open -> A predicts 0-5 for over 2
    const okOver2 = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    assert.equal(okOver2.status, 201);

    // Finish over 1 with a no-ball + 4 + 1 + dots => total 6 runs (1 wide + 2 noball(1+1) + 3 = 6)
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 2,
      loopNum: 1,
      innings: 1,
      over: 1,
      ball: 2,
      legalBallInOver: 0,
      runsOffBat: 1,
      extras: 1,
      extraType: 'noball',
      isLegal: false,
      scoreRuns: 3,
      scoreLegalBalls: 0,
    });
    for (let lb = 1; lb <= 6; lb += 1) {
      const batRuns = lb === 1 ? 3 : 0;
      const running = 3 + (lb >= 1 ? 3 : 0);
      await insertSyntheticBall({
        matchId: TEST_MATCH_ID,
        seq: 2 + lb,
        loopNum: 1,
        innings: 1,
        over: 1,
        ball: 2 + lb,
        legalBallInOver: lb,
        runsOffBat: batRuns,
        isLegal: true,
        scoreRuns: running,
        scoreLegalBalls: lb,
      });
    }
    await query('UPDATE matches SET runs = 6, legal_balls = 6, last_seq = 8 WHERE id = $1', [
      TEST_MATCH_ID,
    ]);

    // Score over 1 (6 runs => bucket 6-10: B gets 10, A & C get 3)
    const firstScoreCount = await scorePendingPredictions(TEST_MATCH_ID);
    assert.equal(firstScoreCount, 3);

    // Double scoring must be a no-op
    const secondScoreCount = await scorePendingPredictions(TEST_MATCH_ID);
    assert.equal(secondScoreCount, 0);

    const lbRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/leaderboard`);
    assert.equal(lbRes.status, 200);
    const { leaderboard } = await lbRes.json();
    assert.equal(leaderboard[0].userId, userB.user.id);
    assert.equal(leaderboard[0].points, 10);
    assert.equal(leaderboard[0].correct, 1);
    assert.equal(leaderboard[0].rank, 1);
  });

  it('handles innings change, cut-short over, unplayed over, new loop rollover, and ball pruning', async () => {
    // Start over 2 of innings 1 (the last over of 2-over innings 1) with 4 runs, then all out!
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 9,
      loopNum: 1,
      innings: 1,
      over: 2,
      ball: 1,
      legalBallInOver: 1,
      runsOffBat: 4,
      isLegal: true,
      scoreRuns: 10,
      scoreWickets: 9,
      scoreLegalBalls: 7,
    });
    await query(
      'UPDATE matches SET runs = 10, wickets = 9, legal_balls = 7, last_seq = 9 WHERE id = $1',
      [TEST_MATCH_ID]
    );

    // During last over of innings 1, only innings 2 over 1 can be predicted
    const inn1Over2Late = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    assert.equal(inn1Over2Late.status, 409);

    const inn2Over1Ok = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB.token}`,
      },
      body: JSON.stringify({ innings: 2, over: 1, bucket: '11+' }),
    });
    assert.equal(inn2Over1Ok.status, 201);

    // End innings 1 mid-over 2 on 10th wicket (cut-short over 2 had 4 runs -> A predicted 0-5 -> +10 pts)
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 10,
      loopNum: 1,
      innings: 1,
      over: 2,
      ball: 2,
      legalBallInOver: 2,
      runsOffBat: 0,
      isLegal: true,
      isWicket: true,
      scoreRuns: 10,
      scoreWickets: 10,
      scoreLegalBalls: 8,
    });
    await query(
      `UPDATE matches
       SET status = 'innings_break', runs = 10, wickets = 10, legal_balls = 8, target = 11, last_seq = 10
       WHERE id = $1`,
      [TEST_MATCH_ID]
    );

    await scorePendingPredictions(TEST_MATCH_ID);

    // Start innings 2 over 1 (2 balls, 12 runs -> chases target 11 in over 1!)
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 11,
      loopNum: 1,
      innings: 2,
      over: 1,
      ball: 1,
      legalBallInOver: 1,
      runsOffBat: 6,
      isLegal: true,
      scoreRuns: 6,
      scoreWickets: 0,
      scoreLegalBalls: 1,
    });
    await query(
      `UPDATE matches
       SET status = 'live', current_innings = 2, batting_team = 'Australia', bowling_team = 'India',
           runs = 6, wickets = 0, legal_balls = 1, last_seq = 11
       WHERE id = $1`,
      [TEST_MATCH_ID]
    );

    // Predict innings 2 over 2 (which will NEVER happen because chase finishes on ball 2 of over 1!)
    const unplayedPred = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userC.token}`,
      },
      body: JSON.stringify({ innings: 2, over: 2, bucket: '6-10' }),
    });
    assert.equal(unplayedPred.status, 201);

    // Chase finishes on ball 2 of over 1 (6 + 6 = 12 >= 11)
    await insertSyntheticBall({
      matchId: TEST_MATCH_ID,
      seq: 12,
      loopNum: 1,
      innings: 2,
      over: 1,
      ball: 2,
      legalBallInOver: 2,
      runsOffBat: 6,
      isLegal: true,
      scoreRuns: 12,
      scoreWickets: 0,
      scoreLegalBalls: 2,
    });
    await query(
      `UPDATE matches
       SET status = 'completed', runs = 12, wickets = 0, legal_balls = 2, last_seq = 12,
           result_text = 'Australia won by 10 wickets'
       WHERE id = $1`,
      [TEST_MATCH_ID]
    );

    await scorePendingPredictions(TEST_MATCH_ID);

    // During completed / loop rollover, client can predict innings 1 over 1 -> server assigns loopNum = 2
    const nextLoopPred = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10', loopNum: 999 }),
    });
    assert.equal(nextLoopPred.status, 201);
    const nextLoopJson = await nextLoopPred.json();
    assert.equal(nextLoopJson.prediction.loopNum, 2, 'server must ignore client loopNum and use loop 2');

    // Verify userC's unplayed over 2 scored 0 points, and userB's cut-short chase over 1 (12 runs -> 11+) scored 10!
    const cMine = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/predictions`, {
      headers: { Authorization: `Bearer ${userC.token}` },
    }).then((r) => r.json());
    const unplayedRow = cMine.predictions.find((p) => p.innings === 2 && p.over === 2);
    assert.equal(unplayedRow.points, 0);
    assert.equal(unplayedRow.actualRuns, null);

    // Verify pruning old loop balls (>100 loops later) does NOT delete predictions or leaderboard points
    const deleted = await pruneOldBalls(pool, TEST_MATCH_ID, 101);
    assert.ok(deleted >= 1);

    const finalLb = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/leaderboard`).then((r) =>
      r.json()
    );
    const rowA = finalLb.leaderboard.find((r) => r.userId === userA.user.id);
    const rowB = finalLb.leaderboard.find((r) => r.userId === userB.user.id);
    assert.equal(rowA.points, 13); // 3 (over 1) + 10 (over 2)
    assert.equal(rowB.points, 20); // 10 (inn 1 ov 1) + 10 (inn 2 ov 1)
    assert.equal(rowB.rank, 1);
    assert.equal(rowA.rank, 2);
  });
});
