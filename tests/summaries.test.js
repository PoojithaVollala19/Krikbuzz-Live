require('dotenv/config');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { pool, query } = require('../server/db');
const { initDb } = require('../server/initDb');
const { app } = require('../server/index');
const { createLlmService } = require('../server/llm');
const {
  computeInningsSummaryFacts,
  validateInningsSummary,
  buildTemplateInningsSummary,
  ensureInningsSummary,
  createInningsSummaryQueue,
} = require('../server/summaries');
const { createSimulator, stepMatch } = require('../server/simulator');

const TEST_MATCH_ID = `test-sum-${Date.now()}`;

async function insertSummaryTestBall({
  matchId,
  seq,
  loopNum = 1,
  innings = 1,
  over = 1,
  ball = 1,
  legalBallInOver = 1,
  battingTeam = 'India',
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

describe('Feature 1: AI innings summary (G2)', () => {
  let server;
  let baseUrl;

  before(async () => {
    await initDb();

    await query(
      `INSERT INTO matches (
         id, title, format, overs_limit, team_home, team_away,
         batting_team, bowling_team, status, current_innings, loop_num,
         runs, wickets, legal_balls, target, last_seq
       )
       VALUES (
         $1, 'Summary Test Match', 'T20', 2, 'India', 'Australia',
         'Australia', 'India', 'innings_break', 1, 1,
         26, 1, 12, 27, 13
       )`,
      [TEST_MATCH_ID]
    );

    // Loop 1, Innings 1 hand-calculated balls:
    // Over 1 (19 runs, 1 wicket):
    //   b1: Rohit 4, b2: Rohit 6, b3: wide (1 extra), b4: Rohit 4,
    //   b5: Rohit OUT bowled by Mitchell Starc, b6: Kohli 4, b7: Kohli 0 -> 19 runs, 1 wkt
    // Over 2 (7 runs, 0 wickets):
    //   b8..b13: Jaiswal 1 + Kohli 6 + four 0s against Pat Cummins -> 7 runs
    // Total = 26/1 in 2.0 overs; topScorer = Rohit Sharma 14 (4 balls);
    // bestBowler = Mitchell Starc 1/19 (1.0 ov); biggestOver = Over 1 (19 runs)
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 1, over: 1, ball: 1, legalBallInOver: 1, batsman: 'Rohit Sharma', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runsOffBat: 4, scoreRuns: 4, scoreLegalBalls: 1 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 2, over: 1, ball: 2, legalBallInOver: 2, batsman: 'Rohit Sharma', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runsOffBat: 6, scoreRuns: 10, scoreLegalBalls: 2 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 3, over: 1, ball: 3, legalBallInOver: 2, batsman: 'Rohit Sharma', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', extras: 1, extraType: 'wide', isLegal: false, scoreRuns: 11, scoreLegalBalls: 2 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 4, over: 1, ball: 4, legalBallInOver: 3, batsman: 'Rohit Sharma', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runsOffBat: 4, scoreRuns: 15, scoreLegalBalls: 3 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 5, over: 1, ball: 5, legalBallInOver: 4, batsman: 'Rohit Sharma', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', isWicket: true, wicketType: 'bowled', playerOut: 'Rohit Sharma', scoreRuns: 15, scoreWickets: 1, scoreLegalBalls: 4 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 6, over: 1, ball: 6, legalBallInOver: 5, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runsOffBat: 4, scoreRuns: 19, scoreWickets: 1, scoreLegalBalls: 5 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 7, over: 1, ball: 7, legalBallInOver: 6, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runsOffBat: 0, scoreRuns: 19, scoreWickets: 1, scoreLegalBalls: 6 });

    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 8, over: 2, ball: 1, legalBallInOver: 1, batsman: 'Yashasvi Jaiswal', nonStriker: 'Virat Kohli', bowler: 'Pat Cummins', runsOffBat: 1, scoreRuns: 20, scoreWickets: 1, scoreLegalBalls: 7 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 9, over: 2, ball: 2, legalBallInOver: 2, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', runsOffBat: 6, scoreRuns: 26, scoreWickets: 1, scoreLegalBalls: 8 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 10, over: 2, ball: 3, legalBallInOver: 3, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', runsOffBat: 0, scoreRuns: 26, scoreWickets: 1, scoreLegalBalls: 9 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 11, over: 2, ball: 4, legalBallInOver: 4, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', runsOffBat: 0, scoreRuns: 26, scoreWickets: 1, scoreLegalBalls: 10 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 12, over: 2, ball: 5, legalBallInOver: 5, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', runsOffBat: 0, scoreRuns: 26, scoreWickets: 1, scoreLegalBalls: 11 });
    await insertSummaryTestBall({ matchId: TEST_MATCH_ID, seq: 13, over: 2, ball: 6, legalBallInOver: 6, batsman: 'Virat Kohli', nonStriker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', runsOffBat: 0, scoreRuns: 26, scoreWickets: 1, scoreLegalBalls: 12 });

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await query('DELETE FROM matches WHERE id = $1', [TEST_MATCH_ID]);
    await pool.end();
  });

  it('computes exact facts from stored balls and strictly rejects hallucinated numbers', async () => {
    const { rows: matchRows } = await query('SELECT * FROM matches WHERE id = $1', [
      TEST_MATCH_ID,
    ]);
    const { rows: inn1Balls } = await query(
      `SELECT * FROM balls WHERE match_id = $1 AND loop_num = 1 AND innings = 1 ORDER BY seq ASC`,
      [TEST_MATCH_ID]
    );

    const facts = computeInningsSummaryFacts(matchRows[0], inn1Balls, 1);
    assert.equal(facts.totalRuns, 26);
    assert.equal(facts.totalWickets, 1);
    assert.equal(facts.totalOvers, '2.0');
    assert.equal(facts.topScorer.name, 'Rohit Sharma');
    assert.equal(facts.topScorer.runs, 14);
    assert.equal(facts.topScorer.balls, 4);
    assert.equal(facts.bestBowler.name, 'Mitchell Starc');
    assert.equal(facts.bestBowler.wickets, 1);
    assert.equal(facts.bestBowler.runs, 19);
    assert.equal(facts.biggestOver.over, 1);
    assert.equal(facts.biggestOver.runs, 19);

    const valid = validateInningsSummary(
      {
        summaryText: 'India posted 26/1 from 2.0 overs in innings 1.',
        highlights: [
          'Rohit Sharma top-scored with 14 off 4 balls.',
          'Mitchell Starc claimed 1/19 in 1.0 overs.',
          'Over 1 produced 19 runs.',
        ],
      },
      facts
    );
    assert.equal(valid.ok, true);
    assert.equal(valid.highlights.length, 3);

    const badNumber = validateInningsSummary(
      {
        summaryText: 'India posted 99/1 from 2.0 overs in innings 1.',
        highlights: [
          'Rohit Sharma scored 14 off 4 balls.',
          'Mitchell Starc took 1/19.',
          'Over 1 went for 19 runs.',
        ],
      },
      facts
    );
    assert.equal(badNumber.ok, false);

    const wrongHighlightCount = validateInningsSummary(
      {
        summaryText: 'India posted 26/1 from 2.0 overs.',
        highlights: ['Rohit Sharma scored 14 off 4 balls.', 'Over 1 produced 19 runs.'],
      },
      facts
    );
    assert.equal(wrongHighlightCount.ok, false);

    const tpl = buildTemplateInningsSummary(facts);
    assert.equal(validateInningsSummary(tpl, facts).ok, true);
  });

  it('falls back to template on Gemini 429 or failure, persists in match_summaries, and serves GET /summaries', async () => {
    const llm429 = createLlmService({
      apiKey: 'fake-key',
      fetchFn: async () => ({ status: 429, ok: false }),
      logger: { warn: () => {}, log: () => {} },
    });

    const res = await ensureInningsSummary({
      matchId: TEST_MATCH_ID,
      loopNum: 1,
      innings: 1,
      generateFn: (facts) => llm429.generateInningsSummary(facts),
      logger: { warn: () => {}, log: () => {} },
    });

    assert.equal(res.created, true);
    assert.equal(res.summary.totalRuns, 26);
    assert.equal(res.summary.totalWickets, 1);
    assert.equal(res.summary.totalOvers, '2.0');
    assert.equal(res.summary.highlights.length, 3);
    assert.match(res.summary.summaryText, /26\/1/);

    const listRes = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/summaries?loop=1`);
    assert.equal(listRes.status, 200);
    const body = await listRes.json();
    assert.equal(body.summaries.length, 1);
    assert.equal(body.summaries[0].innings, 1);
    assert.equal(body.summaries[0].highlights.length, 3);

    const badLoop = await fetch(`${baseUrl}/api/matches/${TEST_MATCH_ID}/summaries?loop=abc`);
    assert.equal(badLoop.status, 400);

    const missingMatch = await fetch(`${baseUrl}/api/matches/does-not-exist/summaries`);
    assert.equal(missingMatch.status, 404);
  });

  it('calls Gemini at most once per demo innings and reuses on later loops without calling Gemini again', async () => {
    const savedSummaries = [];
    const demoMatchRow = {
      id: 'demo',
      team_home: 'India',
      team_away: 'Australia',
      target: 19,
    };
    const loop1Balls = [
      {
        innings: 1,
        over_num: 1,
        batting_team: 'India',
        batsman: 'Virat Kohli',
        bowler: 'Pat Cummins',
        runs_off_bat: 6,
        extras: 0,
        total_runs: 6,
        is_legal: true,
        is_four: false,
        is_six: true,
        is_wicket: false,
      },
      {
        innings: 1,
        over_num: 1,
        batting_team: 'India',
        batsman: 'Virat Kohli',
        bowler: 'Pat Cummins',
        runs_off_bat: 4,
        extras: 0,
        total_runs: 4,
        is_legal: true,
        is_four: true,
        is_six: false,
        is_wicket: true,
      },
    ];

    const mockQuery = async (sql, params) => {
      if (sql.includes('FROM match_summaries') && sql.includes('loop_num = $2')) {
        const found = savedSummaries.filter(
          (r) => r.match_id === params[0] && r.loop_num === params[1] && r.innings === params[2]
        );
        return { rows: found };
      }
      if (sql.includes("WHERE match_id = 'demo' AND innings = $1")) {
        const found = savedSummaries
          .filter((r) => r.match_id === 'demo' && r.innings === params[0])
          .sort((a, b) => a.loop_num - b.loop_num)
          .slice(0, 1);
        return { rows: found };
      }
      if (sql.includes('FROM matches WHERE id = $1')) {
        return { rows: [demoMatchRow] };
      }
      if (sql.includes('FROM balls')) {
        return { rows: loop1Balls };
      }
      if (sql.includes('INSERT INTO match_summaries')) {
        const [match_id, loop_num, innings, summary_text, hlJson, total_runs, total_wickets, total_overs] =
          params;
        const row = {
          id: savedSummaries.length + 1,
          match_id,
          loop_num,
          innings,
          summary_text,
          highlights: JSON.parse(hlJson),
          total_runs,
          total_wickets,
          total_overs,
          created_at: new Date().toISOString(),
        };
        savedSummaries.push(row);
        return { rows: [row] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    };

    let geminiCalls = 0;
    const mockGenerate = async (facts) => {
      geminiCalls += 1;
      return {
        summaryText: `AI Loop recap: India reached ${facts.totalRuns}/${facts.totalWickets} in ${facts.totalOvers} overs.`,
        highlights: [
          `${facts.topScorer.name} hit ${facts.topScorer.runs} runs.`,
          `${facts.bestBowler.name} grabbed ${facts.bestBowler.wickets}/${facts.bestBowler.runs}.`,
          `Over ${facts.biggestOver.over} added ${facts.biggestOver.runs} runs.`,
        ],
      };
    };

    // Loop 1 Innings 1 -> calls Gemini once
    const first = await ensureInningsSummary({
      matchId: 'demo',
      loopNum: 1,
      innings: 1,
      queryFn: mockQuery,
      generateFn: mockGenerate,
    });
    assert.equal(geminiCalls, 1);
    assert.match(first.summary.summaryText, /^AI Loop recap:/);

    // Loop 2 Innings 1 -> reuses without calling Gemini again
    const second = await ensureInningsSummary({
      matchId: 'demo',
      loopNum: 2,
      innings: 1,
      queryFn: mockQuery,
      generateFn: mockGenerate,
    });
    assert.equal(geminiCalls, 1);
    assert.equal(second.reused, true);
    assert.equal(second.summary.summaryText, first.summary.summaryText);
    assert.deepEqual(second.summary.highlights, first.summary.highlights);
  });

  it('runs summary generation in the background without delaying the ball loop', async () => {
    let generated = false;
    let resolveSummaryDone;
    const summaryDone = new Promise((resolve) => {
      resolveSummaryDone = resolve;
    });

    const queue = createInningsSummaryQueue({
      ensureFn: async ({ matchId, loopNum, innings }) => {
        try {
          await new Promise((r) => setTimeout(r, 1500));
          const res = await ensureInningsSummary({
            matchId,
            loopNum,
            innings,
            generateFn: async () => null,
          });
          generated = true;
          return res;
        } finally {
          resolveSummaryDone();
        }
      },
    });

    await query(
      `UPDATE matches
       SET status = 'completed', current_innings = 2, loop_num = 1
       WHERE id = $1`,
      [TEST_MATCH_ID]
    );

    let onBallSavedMs = null;
    const sim = createSimulator({
      matchId: TEST_MATCH_ID,
      stepFn: (id) => stepMatch(id),
      onBallSaved: (result) => {
        const t0 = Date.now();
        queue.enqueue({
          matchId: result.ball.matchId,
          loopNum: result.match.loop_num,
          innings: result.ball.innings,
        });
        onBallSavedMs = Date.now() - t0;
      },
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });

    const stepStartedAt = Date.now();
    await sim.triggerStep(TEST_MATCH_ID);
    const stepDurationMs = Date.now() - stepStartedAt;

    assert.ok(onBallSavedMs !== null && onBallSavedMs < 50, `Expected enqueue to be instant (${onBallSavedMs}ms)`);
    assert.ok(stepDurationMs < 1300, `Expected ball step not to wait for 1500ms summary, took ${stepDurationMs}ms`);
    assert.equal(generated, false, 'Summary should still be running in the background when ball step finishes');

    await summaryDone;
    assert.equal(generated, true);

    const { rows } = await query(
      `SELECT * FROM match_summaries WHERE match_id = $1 AND loop_num = 2 AND innings = 1`,
      [TEST_MATCH_ID]
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].highlights.length, 3);
  });
});
