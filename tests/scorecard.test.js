require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { app } = require('../server/index');

const TEST_MATCH_ID = `test-sc-${Date.now()}`;
const RUN_TAG = Date.now();
const createdEmails = [];

async function insertBall({
  matchId,
  seq,
  loopNum = 1,
  innings,
  over,
  ball,
  legalBallInOver,
  battingTeam,
  batsman,
  nonStriker,
  bowler,
  runsOffBat = 0,
  extras = 0,
  extraType = null,
  isLegal = true,
  isWicket = false,
  wicketType = null,
  playerOut = null,
  scoreRuns,
  scoreWickets,
  scoreLegalBalls,
}) {
  const totalRuns = runsOffBat + extras;
  await query(
    `INSERT INTO balls (
       match_id, seq, loop_num, innings, over_num, ball_num, legal_ball_in_over,
       batting_team, batsman, non_striker, bowler,
       runs_off_bat, extras, extra_type, total_runs,
       is_legal, is_four, is_six, is_wicket, wicket_type, player_out,
       commentary, score_runs, score_wickets, score_legal_balls
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $10, $11,
       $12, $13, $14, $15,
       $16, $17, $18, $19, $20, $21,
       'line', $22, $23, $24
     )`,
    [
      matchId,
      seq,
      loopNum,
      innings,
      over,
      ball,
      legalBallInOver,
      battingTeam,
      batsman,
      nonStriker,
      bowler,
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isLegal,
      runsOffBat === 4,
      runsOffBat === 6,
      isWicket,
      wicketType,
      playerOut,
      scoreRuns,
      scoreWickets,
      scoreLegalBalls,
    ]
  );
}

describe('Full scorecard endpoint GET /api/matches/:id/scorecard', () => {
  let server;
  let baseUrl;
  const predictorIds = [];

  before(async () => {
    await initDb();

    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num,
         runs, wickets, legal_balls, target, last_seq, result_text
       )
       VALUES (
         $1, 'Scorecard Test Match', 'T20', 2, 'India', 'Australia',
         'Australia', 'India', 'completed', 2, 1,
         18, 1, 5, 16, 14, 'Australia won by 9 wickets'
       )`,
      [TEST_MATCH_ID]
    );

    // ---- Innings 1 (India): 1 over + extras -> total 15/2 in 1.0 overs ----
    // Ball 1 (wide): 1 extra, 0 legal balls. Starc: 1 run
    await insertBall({ matchId: TEST_MATCH_ID, seq: 1, innings: 1, over: 1, ball: 1, legalBallInOver: 0, battingTeam: 'India', batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', extras: 1, extraType: 'wide', isLegal: false, scoreRuns: 1, scoreWickets: 0, scoreLegalBalls: 0 });
    // Ball 2 (noball + 4): Rohit 4 runs (1 ball faced), extras 1 nb -> Starc 5 runs (total 6)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 2, innings: 1, over: 1, ball: 2, legalBallInOver: 0, battingTeam: 'India', batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runsOffBat: 4, extras: 1, extraType: 'noball', isLegal: false, scoreRuns: 6, scoreWickets: 0, scoreLegalBalls: 0 });
    // Ball 3 (legal 1): Rohit 1 (6), Starc 0-1-7
    await insertBall({ matchId: TEST_MATCH_ID, seq: 3, innings: 1, over: 1, ball: 3, legalBallInOver: 1, battingTeam: 'India', batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runsOffBat: 1, scoreRuns: 7, scoreWickets: 0, scoreLegalBalls: 1 });
    // Ball 4 (legal 2): Kohli 6 (1 ball)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 4, innings: 1, over: 1, ball: 4, legalBallInOver: 2, battingTeam: 'India', batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', runsOffBat: 6, scoreRuns: 13, scoreWickets: 0, scoreLegalBalls: 2 });
    // Ball 5 (legal 3): Kohli 0, 2 byes -> does NOT count against Starc!
    await insertBall({ matchId: TEST_MATCH_ID, seq: 5, innings: 1, over: 1, ball: 5, legalBallInOver: 3, battingTeam: 'India', batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', extras: 2, extraType: 'bye', scoreRuns: 15, scoreWickets: 0, scoreLegalBalls: 3 });
    // Ball 6 (legal 4): Kohli OUT bowled by Starc
    await insertBall({ matchId: TEST_MATCH_ID, seq: 6, innings: 1, over: 1, ball: 6, legalBallInOver: 4, battingTeam: 'India', batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', isWicket: true, wicketType: 'bowled', playerOut: 'Virat Kohli', scoreRuns: 15, scoreWickets: 1, scoreLegalBalls: 4 });
    // Ball 7 (legal 5): Surya 0 runs
    await insertBall({ matchId: TEST_MATCH_ID, seq: 7, innings: 1, over: 1, ball: 7, legalBallInOver: 5, battingTeam: 'India', batsman: 'Suryakumar Yadav', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', scoreRuns: 15, scoreWickets: 1, scoreLegalBalls: 5 });
    // Ball 8 (legal 6): Surya OUT caught by Starc
    await insertBall({ matchId: TEST_MATCH_ID, seq: 8, innings: 1, over: 1, ball: 8, legalBallInOver: 6, battingTeam: 'India', batsman: 'Suryakumar Yadav', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', isWicket: true, wicketType: 'caught', playerOut: 'Suryakumar Yadav', scoreRuns: 15, scoreWickets: 2, scoreLegalBalls: 6 });

    // ---- Innings 2 (Australia chasing 16): 18/1 in 0.5 overs ----
    // Ball 1: Head 4 runs (Bumrah)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 9, innings: 2, over: 1, ball: 1, legalBallInOver: 1, battingTeam: 'Australia', batsman: 'Travis Head', nonStriker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah', runsOffBat: 4, scoreRuns: 4, scoreWickets: 0, scoreLegalBalls: 1 });
    // Ball 2: Head 6 runs (Bumrah)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 10, innings: 2, over: 1, ball: 2, legalBallInOver: 2, battingTeam: 'Australia', batsman: 'Travis Head', nonStriker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah', runsOffBat: 6, scoreRuns: 10, scoreWickets: 0, scoreLegalBalls: 2 });
    // Ball 3: Head 0, OUT lbw Bumrah
    await insertBall({ matchId: TEST_MATCH_ID, seq: 11, innings: 2, over: 1, ball: 3, legalBallInOver: 3, battingTeam: 'Australia', batsman: 'Travis Head', nonStriker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah', isWicket: true, wicketType: 'lbw', playerOut: 'Travis Head', scoreRuns: 10, scoreWickets: 1, scoreLegalBalls: 3 });
    // Ball 4: Steve Smith 0, 2 legbyes (does NOT count against Bumrah!)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 12, innings: 2, over: 1, ball: 4, legalBallInOver: 4, battingTeam: 'Australia', batsman: 'Steve Smith', nonStriker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah', extras: 2, extraType: 'legbye', scoreRuns: 12, scoreWickets: 1, scoreLegalBalls: 4 });
    // Ball 5: Steve Smith 6 runs -> Australia 18/1 in 0.5 ov (wins by 9 wickets)
    await insertBall({ matchId: TEST_MATCH_ID, seq: 13, innings: 2, over: 1, ball: 5, legalBallInOver: 5, battingTeam: 'Australia', batsman: 'Steve Smith', nonStriker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah', runsOffBat: 6, scoreRuns: 18, scoreWickets: 1, scoreLegalBalls: 5 });

    // Seed 4 predictors in loop 1 to verify Top 3 cutoff and ranking
    const ptsList = [
      { name: 'Alpha', rows: [{ inn: 1, ov: 1, pts: 10 }] }, // 10
      { name: 'Beta', rows: [{ inn: 1, ov: 1, pts: 10 }, { inn: 2, ov: 1, pts: 10 }] }, // 20
      { name: 'Gamma', rows: [{ inn: 1, ov: 1, pts: 10 }, { inn: 2, ov: 1, pts: 3 }] }, // 13
      { name: 'Delta', rows: [{ inn: 1, ov: 1, pts: 3 }] }, // 3
    ];
    for (let i = 0; i < ptsList.length; i += 1) {
      const email = `sc-p${i}-${RUN_TAG}@example.com`;
      createdEmails.push(email);
      const { rows: uRows } = await query(
        `INSERT INTO users (email, password_hash, name, role)
         VALUES ($1, 'hash', $2, 'fan') RETURNING id`,
        [email, ptsList[i].name]
      );
      predictorIds.push(uRows[0].id);
      for (const r of ptsList[i].rows) {
        await query(
          `INSERT INTO predictions (match_id, user_id, loop_num, innings, over_num, bucket, points)
           VALUES ($1, $2, 1, $3, $4, '6-10', $5)`,
          [TEST_MATCH_ID, uRows[0].id, r.inn, r.ov, r.pts]
        );
      }
    }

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
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    if (createdEmails.length > 0) {
      await query('DELETE FROM users WHERE LOWER(email) = ANY($1)', [createdEmails]);
    }
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  it('validates matchId (404) and loop parameter (400)', async () => {
    const nf = await fetch(`${baseUrl}/api/matches/missing-match/scorecard`);
    assert.equal(nf.status, 404);

    const badZero = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/scorecard?loop=0`);
    assert.equal(badZero.status, 400);

    const badStr = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/scorecard?loop=abc`);
    assert.equal(badStr.status, 400);
  });

  it('matches hand-calculated batters, bowlers, extras, totals, result, and top 3 predictors', async () => {
    const res = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/scorecard?loop=1`);
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.equal(data.matchId, TEST_MATCH_ID);
    assert.equal(data.loopNum, 1);
    assert.equal(data.result, 'Australia won by 9 wickets');
    assert.equal(data.innings.length, 2);

    // ---- Verify Innings 1 hand calculations ----
    const inn1 = data.innings[0];
    assert.equal(inn1.totalRuns, 15);
    assert.equal(inn1.totalWickets, 2);
    assert.equal(inn1.overs, '1.0');
    assert.equal(inn1.runRate, 15);
    assert.deepEqual(inn1.extras, { total: 4, wides: 1, noballs: 1, byes: 2, legbyes: 0 });

    const rohit = inn1.batters.find((b) => b.name === 'Rohit Sharma');
    // Rohit: 1 wide (0b, 0r) + 4nb (1b, 4r) + 1 (1b, 1r) = 5 runs off 2 balls, 1 four, 0 sixes, not out
    assert.equal(rohit.runs, 5);
    assert.equal(rohit.balls, 2);
    assert.equal(rohit.fours, 1);
    assert.equal(rohit.sixes, 0);
    assert.equal(rohit.strikeRate, 250);
    assert.equal(rohit.out, false);
    assert.equal(rohit.dismissal, 'not out');

    const kohli = inn1.batters.find((b) => b.name === 'Virat Kohli');
    // Kohli: 6 (1b) + 2b (1b) + W (1b) = 6 runs off 3 balls, 0 fours, 1 six, bowled b Mitchell Starc
    assert.equal(kohli.runs, 6);
    assert.equal(kohli.balls, 3);
    assert.equal(kohli.fours, 0);
    assert.equal(kohli.sixes, 1);
    assert.equal(kohli.out, true);
    assert.equal(kohli.dismissal, 'bowled b Mitchell Starc');

    const surya = inn1.batters.find((b) => b.name === 'Suryakumar Yadav');
    assert.equal(surya.runs, 0);
    assert.equal(surya.balls, 2);
    assert.equal(surya.out, true);
    assert.equal(surya.dismissal, 'caught b Mitchell Starc');

    const starc = inn1.bowlers.find((b) => b.name === 'Mitchell Starc');
    // Starc: 1.0 overs, 13 runs conceded (15 total minus 2 byes), 2 wickets, econ 13.00
    assert.equal(starc.overs, '1.0');
    assert.equal(starc.runs, 13);
    assert.equal(starc.wickets, 2);
    assert.equal(starc.economy, 13);

    // ---- Verify Innings 2 hand calculations ----
    const inn2 = data.innings[1];
    assert.equal(inn2.totalRuns, 18);
    assert.equal(inn2.totalWickets, 1);
    assert.equal(inn2.overs, '0.5');
    assert.equal(inn2.runRate, 21.6);
    assert.deepEqual(inn2.extras, { total: 2, wides: 0, noballs: 0, byes: 0, legbyes: 2 });

    const head = inn2.batters.find((b) => b.name === 'Travis Head');
    assert.equal(head.runs, 10);
    assert.equal(head.balls, 3);
    assert.equal(head.fours, 1);
    assert.equal(head.sixes, 1);
    assert.equal(head.out, true);
    assert.equal(head.dismissal, 'lbw b Jasprit Bumrah');

    const smith = inn2.batters.find((b) => b.name === 'Steve Smith');
    assert.equal(smith.runs, 6);
    assert.equal(smith.balls, 2);
    assert.equal(smith.fours, 0);
    assert.equal(smith.sixes, 1);
    assert.equal(smith.out, false);

    const bumrah = inn2.bowlers.find((b) => b.name === 'Jasprit Bumrah');
    // Bumrah: 0.5 overs, 16 runs conceded (18 minus 2 legbyes), 1 wicket, econ = 16*6/5 = 19.20
    assert.equal(bumrah.overs, '0.5');
    assert.equal(bumrah.runs, 16);
    assert.equal(bumrah.wickets, 1);
    assert.equal(bumrah.economy, 19.2);

    // ---- Top scorer, best bowler, top 3 predictors ----
    assert.equal(data.topScorer.name, 'Travis Head');
    assert.equal(data.topScorer.runs, 10);
    assert.equal(data.bestBowler.name, 'Mitchell Starc');
    assert.equal(data.bestBowler.wickets, 2);
    assert.equal(data.topPredictors.length, 3);
    assert.deepEqual(
      data.topPredictors.map((p) => p.name),
      ['Beta', 'Gamma', 'Alpha']
    );

    // ---- Still computes Loop 1 result accurately even after match rolled over to Loop 2 ----
    await query(
      `UPDATE matches
       SET loop_num = 2, current_innings = 1, batting_team = 'India', bowling_team = 'Australia',
           status = 'live', runs = 0, wickets = 0, legal_balls = 0, target = NULL, result_text = NULL
       WHERE id = $1`,
      [TEST_MATCH_ID]
    );

    const pastLoopRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/scorecard?loop=1`);
    assert.equal(pastLoopRes.status, 200);
    const pastData = await pastLoopRes.json();
    assert.equal(pastData.loopNum, 1);
    assert.equal(pastData.status, 'completed');
    assert.equal(pastData.result, 'Australia won by 9 wickets');
    assert.equal(pastData.innings.length, 2);
  });
});
