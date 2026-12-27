const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { generateDemoMatch } = require('../server/data/demoMatch');
const {
  getSavedDemoCommentary,
  createCommentaryQueue,
} = require('../server/commentary');
const { stepMatch, resetPlanCache } = require('../server/simulator');
const {
  ensureInningsSummary,
  createInningsSummaryQueue,
} = require('../server/summaries');
const { createLlmService } = require('../server/llm');

function createInMemoryDemoDb({
  matchId = 'demo',
  loopNum = 2,
  oversLimit = 20,
  lastSeq = 500,
  seedBalls = [],
  initialStatus = 'live',
  initialInnings = 1,
} = {}) {
  const match = {
    id: matchId,
    title: 'India vs Australia',
    format: 'T20',
    overs_limit: oversLimit,
    team_home: 'India',
    team_away: 'Australia',
    batting_team: 'India',
    bowling_team: 'Australia',
    status: initialStatus,
    current_innings: initialInnings,
    loop_num: loopNum,
    runs: seedBalls.length ? seedBalls[seedBalls.length - 1].score_runs : 0,
    wickets: seedBalls.length ? seedBalls[seedBalls.length - 1].score_wickets : 0,
    legal_balls: seedBalls.length
      ? seedBalls[seedBalls.length - 1].score_legal_balls
      : 0,
    target: null,
    last_seq: lastSeq,
    result_text: null,
    updated_at: new Date().toISOString(),
  };

  const balls = [...seedBalls];
  const summaries = [];

  async function queryFn(sql, params = []) {
    if (sql.includes('FROM matches m') && sql.includes('FOR UPDATE OF m')) {
      const targetId = params[0];
      if (targetId !== match.id) return { rows: [] };
      const loopBalls = balls.filter(
        (b) => b.match_id === targetId && b.loop_num === match.loop_num
      );
      const latestBall =
        loopBalls.length > 0 ? loopBalls[loopBalls.length - 1] : null;
      return {
        rows: [
          {
            ...match,
            bowled_count: loopBalls.length,
            latest_ball: latestBall,
          },
        ],
      };
    }

    if (sql.includes('DELETE FROM balls')) {
      return { rowCount: 0, rows: [] };
    }

    if (sql.includes('WITH inserted AS') && sql.includes('INSERT INTO balls')) {
      const ballRow = {
        id: balls.length + 1,
        match_id: params[0],
        seq: params[1],
        loop_num: params[2],
        innings: params[3],
        over_num: params[4],
        ball_num: params[5],
        legal_ball_in_over: params[6],
        batting_team: params[7],
        batsman: params[8],
        non_striker: params[9],
        bowler: params[10],
        runs_off_bat: params[11],
        extras: params[12],
        extra_type: params[13],
        total_runs: params[14],
        is_legal: params[15],
        is_four: params[16],
        is_six: params[17],
        is_wicket: params[18],
        wicket_type: params[19],
        player_out: params[20],
        commentary: params[21],
        score_runs: params[22],
        score_wickets: params[23],
        score_legal_balls: params[24],
        created_at: new Date().toISOString(),
      };
      balls.push(ballRow);

      match.loop_num = params[2];
      match.current_innings = params[25];
      match.batting_team = params[26];
      match.bowling_team = params[27];
      match.status = params[28];
      match.runs = params[29];
      match.wickets = params[30];
      match.legal_balls = params[31];
      match.target = params[32];
      match.last_seq = params[1];
      match.result_text = params[33];
      match.updated_at = new Date().toISOString();

      return { rows: [{ ball: ballRow, match: { ...match } }] };
    }

    if (sql.includes('FROM balls') && sql.includes('innings = $3')) {
      const [mId, lNum, inn] = params;
      return {
        rows: balls.filter(
          (b) => b.match_id === mId && b.loop_num === lNum && b.innings === inn
        ),
      };
    }

    if (sql.includes('FROM matches WHERE id = $1')) {
      return match.id === params[0] ? { rows: [{ ...match }] } : { rows: [] };
    }

    if (sql.includes('FROM match_summaries') && sql.includes('loop_num = $2')) {
      const [mId, lNum, inn] = params;
      return {
        rows: summaries.filter(
          (s) => s.match_id === mId && s.loop_num === lNum && s.innings === inn
        ),
      };
    }

    if (sql.includes("WHERE match_id = 'demo' AND innings = $1")) {
      return {
        rows: summaries
          .filter((s) => s.match_id === 'demo' && s.innings === params[0])
          .sort((a, b) => a.loop_num - b.loop_num)
          .slice(0, 1),
      };
    }

    if (sql.includes('INSERT INTO match_summaries')) {
      const row = {
        id: summaries.length + 1,
        match_id: params[0],
        loop_num: params[1],
        innings: params[2],
        summary_text: params[3],
        highlights: JSON.parse(params[4]),
        total_runs: params[5],
        total_wickets: params[6],
        total_overs: params[7],
        created_at: new Date().toISOString(),
      };
      summaries.push(row);
      return { rows: [row] };
    }

    throw new Error(`Unexpected SQL in mock DB: ${sql}`);
  }

  return {
    match,
    balls,
    summaries,
    queryFn,
    transactionFn: (fn) => fn({ query: queryFn }),
  };
}

describe('Demo loops zero-LLM enforcement, commentary reuse, logging & mid-loop restart', () => {
  it('replays the exact Loop 1 demo match and saved lines in loop 2 and loop 36 with zero LLM calls', async () => {
    const loop1Plan = generateDemoMatch(1, 20);
    const loop2Plan = generateDemoMatch(2, 20);
    const loop36Plan = generateDemoMatch(36, 20);

    assert.deepEqual(loop2Plan.deliveries, loop1Plan.deliveries);
    assert.deepEqual(loop36Plan.deliveries, loop1Plan.deliveries);

    for (const targetLoop of [2, 36]) {
      let llmCalls = 0;
      const fakeFetch = async () => {
        llmCalls += 1;
        return new Response('{}', { status: 200 });
      };
      const llm = createLlmService({
        apiKey: 'test-key',
        fetchFn: fakeFetch,
        logger: { log: () => {}, warn: () => {}, error: () => {} },
      });

      const commentaryQueue = createCommentaryQueue({
        generateFn: (ball, meta) => llm.generateSingleCommentary(ball, meta),
        updateDbFn: async () => {},
      });

      const db = createInMemoryDemoDb({
        matchId: 'demo',
        loopNum: targetLoop,
        oversLimit: 20,
        lastSeq: targetLoop * 1000,
      });

      const summaryQueue = createInningsSummaryQueue({
        ensureFn: ({ matchId, loopNum, innings }) =>
          ensureInningsSummary({
            matchId,
            loopNum,
            innings,
            queryFn: db.queryFn,
            generateFn: (facts, meta) => llm.generateInningsSummary(facts, meta),
          }),
      });

      let expectedSeq = targetLoop * 1000;
      for (let i = 0; i < loop1Plan.deliveries.length; i += 1) {
        const res = await stepMatch('demo', { transactionFn: db.transactionFn });
        expectedSeq += 1;
        assert.equal(res.ball.seq, expectedSeq);
        assert.equal(res.ball.loopNum, targetLoop);
        assert.equal(res.needsAiCommentary, false);

        const expectedSaved = getSavedDemoCommentary(
          targetLoop,
          loop1Plan.deliveries[i]
        );
        assert.ok(expectedSaved, `Expected saved line for delivery #${i}`);
        assert.equal(res.ball.commentary, expectedSaved);

        if (res.needsAiCommentary) {
          commentaryQueue.enqueue({
            matchId: 'demo',
            seq: res.ball.seq,
            ball: res.ball,
          });
        }
        if (
          res.match.status === 'innings_break' ||
          res.match.status === 'completed'
        ) {
          summaryQueue.enqueue({
            matchId: 'demo',
            loopNum: res.match.loop_num,
            innings: res.ball.innings,
          });
        }
      }

      // Let any queued setImmediate work drain
      await new Promise((r) => setTimeout(r, 30));

      assert.equal(db.match.status, 'completed');
      assert.equal(llmCalls, 0, `Loop ${targetLoop} must make 0 LLM calls`);
      assert.equal(db.summaries.length, 2, `Loop ${targetLoop} should store 2 innings summaries`);

      // Stepping once more rolls over to loopNum + 1 while seq still increases
      const rollover = await stepMatch('demo', { transactionFn: db.transactionFn });
      assert.equal(rollover.rolledOver, true);
      assert.equal(rollover.ball.loopNum, targetLoop + 1);
      assert.equal(rollover.ball.seq, expectedSeq + 1);
      assert.equal(rollover.needsAiCommentary, false);
    }
  });

  it('uses template without queuing LLM for demo balls lacking a saved line, while allowing admin/non-demo balls', async () => {
    // oversLimit=1 with an unusual ball or demo vs admin check
    const demoDb = createInMemoryDemoDb({
      matchId: 'demo',
      loopNum: 2,
      oversLimit: 1,
      lastSeq: 100,
    });
    const scheduledRes = await stepMatch('demo', {
      transactionFn: demoDb.transactionFn,
    });
    assert.equal(scheduledRes.needsAiCommentary, false);
    assert.ok(scheduledRes.ball.commentary.length > 0);

    // Force a ball whose commentary isn't saved by advancing a non-demo match
    const customDb = createInMemoryDemoDb({
      matchId: 'custom-match',
      loopNum: 2,
      oversLimit: 1,
      lastSeq: 100,
    });
    const nonDemoRes = await stepMatch('custom-match', {
      transactionFn: customDb.transactionFn,
    });
    assert.equal(nonDemoRes.needsAiCommentary, true);

    // Admin-simulated demo delivery when saved line is absent (clear key check via admin flag on missing-key synthetic case)
    const adminRes = await stepMatch('custom-match', {
      isAdmin: true,
      transactionFn: customDb.transactionFn,
    });
    assert.equal(adminRes.needsAiCommentary, true);
  });

  it('continues smoothly without breaking innings when a restart lands mid-loop', async () => {
    // Case 1: Canonical loop 2 mid-innings-2 restart (clear planCache mid-loop)
    const db = createInMemoryDemoDb({
      matchId: 'demo',
      loopNum: 2,
      oversLimit: 20,
      lastSeq: 2000,
    });

    let lastRes = null;
    for (let i = 0; i < 130; i += 1) {
      lastRes = await stepMatch('demo', { transactionFn: db.transactionFn });
    }
    assert.equal(lastRes.ball.innings, 2);

    // Simulate process restart clearing cached plans
    resetPlanCache();
    const afterRestart = await stepMatch('demo', {
      transactionFn: db.transactionFn,
    });
    assert.equal(afterRestart.rolledOver, false);
    assert.equal(afterRestart.ball.loopNum, 2);
    assert.equal(afterRestart.ball.innings, 2);
    assert.equal(afterRestart.ball.seq, lastRes.ball.seq + 1);
    assert.equal(afterRestart.needsAiCommentary, false);

    // Case 2: Legacy in-flight loop 36 mid-loop restart (already bowled 40 balls from pre-fix seed)
    const legacyPlan36 = generateDemoMatch(36, 20, 2026, { legacySeed: true });
    const seedBalls = legacyPlan36.deliveries.slice(0, 40).map((d, idx) => ({
      id: idx + 1,
      match_id: 'demo',
      seq: 8000 + idx,
      loop_num: 36,
      innings: d.innings,
      over_num: d.over,
      ball_num: d.ball,
      legal_ball_in_over: d.legalBallInOver,
      batting_team: d.battingTeam,
      batsman: d.batsman,
      non_striker: d.nonStriker,
      bowler: d.bowler,
      runs_off_bat: d.runsOffBat,
      extras: d.extras,
      extra_type: d.extraType,
      total_runs: d.totalRuns,
      is_legal: d.isLegal,
      is_four: d.isFour,
      is_six: d.isSix,
      is_wicket: d.isWicket,
      wicket_type: d.wicketType,
      player_out: d.playerOut,
      commentary: 'legacy',
      score_runs: d.scoreRuns,
      score_wickets: d.scoreWickets,
      score_legal_balls: d.scoreLegalBalls,
    }));
    const legacyDb = createInMemoryDemoDb({
      matchId: 'demo',
      loopNum: 36,
      oversLimit: 20,
      lastSeq: 8039,
      seedBalls,
    });
    resetPlanCache();
    const continued36 = await stepMatch('demo', {
      transactionFn: legacyDb.transactionFn,
    });
    assert.equal(continued36.rolledOver, false);
    assert.equal(continued36.ball.loopNum, 36);
    assert.equal(continued36.ball.innings, 1);
    assert.equal(continued36.ball.seq, 8040);
    assert.equal(
      continued36.ball.scoreLegalBalls,
      legacyPlan36.deliveries[40].scoreLegalBalls
    );
    assert.equal(continued36.needsAiCommentary, false);
  });

  it('logs every LLM call with purpose, loop and seq', async () => {
    const logs = [];
    const llm = createLlmService({
      apiKey: 'mock-key',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'ALLOW' }] } }],
          }),
          { status: 200 }
        ),
      logger: {
        log: (msg) => logs.push(msg),
        warn: (msg) => logs.push(msg),
      },
    });

    await llm.moderateChatMessage('nice yorker', { loop: 3, seq: 412 });
    await llm.classifyAskQuestion('How is he doing?', ['Virat Kohli'], {
      loop: 3,
      seq: 412,
    });
    await llm.generateSingleCommentary(
      {
        batsman: 'Virat Kohli',
        bowler: 'Pat Cummins',
        runsOffBat: 4,
        extras: 0,
        totalRuns: 4,
        isWicket: false,
      },
      { loop: 3, seq: 413 }
    );
    await llm.generateInningsSummary(
      {
        innings: 1,
        battingTeam: 'India',
        totalRuns: 100,
        totalWickets: 2,
        totalOvers: '10.0',
      },
      { loop: 3, seq: 420 }
    );

    assert.ok(logs.some((l) => l.includes('purpose=moderation loop=3 seq=412')));
    assert.ok(logs.some((l) => l.includes('purpose=ask loop=3 seq=412')));
    assert.ok(logs.some((l) => l.includes('purpose=commentary loop=3 seq=413')));
    assert.ok(logs.some((l) => l.includes('purpose=summary loop=3 seq=420')));
  });
});
