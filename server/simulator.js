const { withTransaction, createDedicatedClient } = require('./db');
const { formatOvers, calculateRunRate, applyDelivery, computeInningsStats } = require('./score');
const { TEAMS, generateDemoMatch } = require('./data/demoMatch');
const { getSavedDemoCommentary, templateCommentary } = require('./commentary');

const MAX_RETAINED_LOOPS = 100;
const SIMULATOR_LOCK_KEY = 918273645;
const planCache = new Map();

function resetPlanCache() {
  planCache.clear();
}

function getMatchPlan(loopNum, oversLimit, { legacySeed = false } = {}) {
  const key = `${loopNum}:${oversLimit}:${legacySeed ? 'legacy' : 'canonical'}`;
  if (!planCache.has(key)) {
    if (planCache.size >= 6) {
      const oldestKey = planCache.keys().next().value;
      planCache.delete(oldestKey);
    }
    planCache.set(key, generateDemoMatch(loopNum, oversLimit, 2026, { legacySeed }));
  }
  return planCache.get(key);
}

function doesBallMatchPlan(latestBall, plan, index) {
  if (!latestBall || index < 0 || index >= plan.deliveries.length) return false;
  const expected = plan.deliveries[index];
  return (
    Number(latestBall.innings) === expected.innings &&
    Number(latestBall.score_legal_balls) === expected.scoreLegalBalls &&
    Number(latestBall.score_wickets) === expected.scoreWickets &&
    Number(latestBall.score_runs) === expected.scoreRuns
  );
}

async function computeFallbackStepFromDb(client, match, latestBall) {
  const targetInnings =
    match.status === 'innings_break'
      ? 2
      : latestBall
        ? Number(latestBall.innings)
        : Number(match.current_innings);
  const innings1BallsRes =
    targetInnings === 2
      ? await client.query(
          `SELECT * FROM balls
           WHERE match_id = $1 AND loop_num = $2 AND innings = 1
           ORDER BY seq ASC`,
          [match.id, match.loop_num]
        )
      : { rows: [] };
  const currentBallsRes = await client.query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND loop_num = $2 AND innings = $3
     ORDER BY seq ASC`,
    [match.id, match.loop_num, targetInnings]
  );

  const inningsBalls = currentBallsRes.rows;
  const battingTeam = targetInnings === 1 ? match.team_home : match.team_away;
  const bowlingTeam = targetInnings === 1 ? match.team_away : match.team_home;
  const battingLineup = TEAMS[battingTeam]?.players || [];
  const bowlers = TEAMS[bowlingTeam]?.bowlers || ['Bowler A'];
  const stats = computeInningsStats(inningsBalls, battingLineup);

  const lastInningsBall =
    inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1] : null;
  const runs = lastInningsBall ? Number(lastInningsBall.score_runs) : 0;
  const wickets = lastInningsBall ? Number(lastInningsBall.score_wickets) : 0;
  const legalBalls = lastInningsBall ? Number(lastInningsBall.score_legal_balls) : 0;
  const prevOverFinished = lastInningsBall
    ? Boolean(lastInningsBall.is_legal) && Number(lastInningsBall.legal_ball_in_over) === 6
    : false;
  const overNum = lastInningsBall
    ? prevOverFinished
      ? Number(lastInningsBall.over_num) + 1
      : Number(lastInningsBall.over_num)
    : 1;
  const ballNumInOver = !lastInningsBall || prevOverFinished ? 0 : Number(lastInningsBall.ball_num);
  const legalBallsInOver =
    !lastInningsBall || prevOverFinished ? 0 : Number(lastInningsBall.legal_ball_in_over);
  const bowler =
    !lastInningsBall || prevOverFinished
      ? bowlers.find((b) => b !== lastInningsBall?.bowler) || bowlers[0]
      : lastInningsBall.bowler;

  let inn1Total = 0;
  if (innings1BallsRes.rows.length > 0) {
    inn1Total = Number(innings1BallsRes.rows[innings1BallsRes.rows.length - 1].score_runs);
  }
  const target = targetInnings === 2 ? match.target || inn1Total + 1 : null;

  const { ballRecord, nextState } = applyDelivery(
    {
      innings: targetInnings,
      oversLimit: match.overs_limit,
      target,
      battingOrder: battingLineup,
      runs,
      wickets,
      legalBalls,
      overNum,
      ballNumInOver,
      legalBallsInOver,
      striker: stats.striker?.name || battingLineup[0],
      nonStriker: stats.nonStriker?.name || battingLineup[1],
      nextBatterIndex: Math.min(battingLineup.length, 2 + wickets),
      bowler,
    },
    { runsOffBat: 1, extras: 0, extraType: null, isWicket: false, bowler }
  );

  const delivery = { ...ballRecord, battingTeam };
  const isInnings1End = targetInnings === 1 && nextState.inningsCompleted;
  const isMatchEnd = targetInnings === 2 && nextState.inningsCompleted;

  let resultText = null;
  if (isMatchEnd) {
    if (nextState.targetChased) {
      const wktsLeft = 10 - nextState.wickets;
      resultText = `${battingTeam} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (nextState.runs === inn1Total) {
      resultText = 'Match tied';
    } else {
      const margin = inn1Total - nextState.runs;
      resultText = `${bowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  return {
    delivery,
    isInnings1End,
    isMatchEnd,
    target: targetInnings === 2 ? target : isInnings1End ? nextState.runs + 1 : null,
    resultText,
    inningsBallsCountAfter: inningsBalls.length + 1,
    nextStats: computeInningsStats([...inningsBalls, delivery], battingLineup),
  };
}

function formatBallRow(row) {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    seq: row.seq,
    loopNum: row.loop_num,
    innings: row.innings,
    over: row.over_num,
    ball: row.ball_num,
    legalBallInOver: row.legal_ball_in_over,
    battingTeam: row.batting_team,
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsOffBat: row.runs_off_bat,
    extras: row.extras,
    extraType: row.extra_type,
    totalRuns: row.total_runs,
    isLegal: row.is_legal,
    isFour: row.is_four,
    isSix: row.is_six,
    isWicket: row.is_wicket,
    wicketType: row.wicket_type,
    playerOut: row.player_out,
    commentary: row.commentary,
    scoreRuns: row.score_runs,
    scoreWickets: row.score_wickets,
    scoreLegalBalls: row.score_legal_balls,
    overs: formatOvers(row.score_legal_balls),
    createdAt: row.created_at,
  };
}

async function pruneOldBalls(client, matchId, currentLoopNum) {
  if (currentLoopNum <= MAX_RETAINED_LOOPS) return 0;
  const cutoffLoop = currentLoopNum - MAX_RETAINED_LOOPS;
  const result = await client.query(
    'DELETE FROM balls WHERE match_id = $1 AND loop_num <= $2',
    [matchId, cutoffLoop]
  );
  return result.rowCount;
}

/**
 * Advance a match by one simulated delivery inside a single DB transaction.
 * Uses 2 queries (lock+count, then single CTE insert+update) to minimize DB round trips.
 */
async function stepMatch(
  matchId = 'demo',
  { isAdmin = false, transactionFn = withTransaction } = {}
) {
  return transactionFn(async (client) => {
    const { rows: matchRows } = await client.query(
      `SELECT m.*,
              (SELECT COUNT(*)::int
               FROM balls b
               WHERE b.match_id = m.id AND b.loop_num = m.loop_num) AS bowled_count,
              (SELECT row_to_json(lb.*)
               FROM (
                 SELECT *
                 FROM balls b
                 WHERE b.match_id = m.id AND b.loop_num = m.loop_num
                 ORDER BY b.seq DESC
                 LIMIT 1
               ) lb) AS latest_ball
       FROM matches m
       WHERE m.id = $1
       FOR UPDATE OF m`,
      [matchId]
    );
    if (matchRows.length === 0) {
      throw new Error(`Match "${matchId}" not found`);
    }

    let match = matchRows[0];
    let bowledCount = match.bowled_count;
    const latestBall = match.latest_ball || null;
    let rolledOver = false;

    if (match.status === 'completed') {
      const nextLoop = match.loop_num + 1;
      await pruneOldBalls(client, matchId, nextLoop);
      match = {
        ...match,
        loop_num: nextLoop,
        current_innings: 1,
        batting_team: match.team_home,
        bowling_team: match.team_away,
        status: 'live',
        runs: 0,
        wickets: 0,
        legal_balls: 0,
        target: null,
        result_text: null,
      };
      bowledCount = 0;
      rolledOver = true;
    }

    let plan = getMatchPlan(match.loop_num, match.overs_limit);
    let customStep = null;

    if (!rolledOver && bowledCount > 0) {
      const matchesCanonical = doesBallMatchPlan(latestBall, plan, bowledCount - 1);
      if (!matchesCanonical) {
        const legacyPlan = getMatchPlan(match.loop_num, match.overs_limit, {
          legacySeed: true,
        });
        if (doesBallMatchPlan(latestBall, legacyPlan, bowledCount - 1)) {
          plan = legacyPlan;
        } else {
          // Restart landed mid-loop on DB state differing from seeded plans: continue cleanly without breaking innings
          customStep = await computeFallbackStepFromDb(client, match, latestBall);
        }
      }
    }

    if (!customStep && bowledCount >= plan.deliveries.length) {
      const nextLoop = match.loop_num + 1;
      await pruneOldBalls(client, matchId, nextLoop);
      match = {
        ...match,
        loop_num: nextLoop,
        current_innings: 1,
        batting_team: match.team_home,
        bowling_team: match.team_away,
        status: 'live',
        runs: 0,
        wickets: 0,
        legal_balls: 0,
        target: null,
        result_text: null,
      };
      bowledCount = 0;
      rolledOver = true;
      plan = getMatchPlan(nextLoop, match.overs_limit);
    }

    return insertDeliveryAndUpdateMatch(client, {
      match,
      plan,
      deliveryIndex: bowledCount,
      rolledOver,
      isAdmin,
      customStep,
    });
  });
}

async function insertDeliveryAndUpdateMatch(
  client,
  { match, plan, deliveryIndex, rolledOver, isAdmin = false, customStep = null }
) {
  const delivery = customStep ? customStep.delivery : plan.deliveries[deliveryIndex];
  const nextSeq = match.last_seq + 1;

  const isInnings1End = customStep
    ? customStep.isInnings1End
    : deliveryIndex + 1 === plan.innings1.balls.length;
  const isMatchEnd = customStep
    ? customStep.isMatchEnd
    : deliveryIndex + 1 === plan.deliveries.length;

  let newStatus = 'live';
  let newResultText = null;
  if (isMatchEnd) {
    newStatus = 'completed';
    newResultText = customStep ? customStep.resultText : plan.resultText;
  } else if (isInnings1End) {
    newStatus = 'innings_break';
  }

  const newTarget = customStep
    ? customStep.target
    : delivery.innings === 2 || isInnings1End
      ? plan.target
      : null;
  const newBattingTeam = delivery.innings === 1 ? match.team_home : match.team_away;
  const newBowlingTeam = delivery.innings === 1 ? match.team_away : match.team_home;

  const savedLine =
    match.id === 'demo' ? getSavedDemoCommentary(match.loop_num, delivery) : null;
  const commentaryText = savedLine || templateCommentary(delivery);
  // Demo simulator balls must NEVER queue an LLM call; non-demo & admin-simulated balls may
  const needsAiCommentary =
    !savedLine && (match.id !== 'demo' || Boolean(isAdmin));

  const { rows } = await client.query(
    `WITH inserted AS (
       INSERT INTO balls (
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
         $22, $23, $24, $25
       )
       RETURNING *
     ),
     updated AS (
       UPDATE matches
       SET loop_num = $3,
           current_innings = $26,
           batting_team = $27,
           bowling_team = $28,
           status = $29,
           runs = $30,
           wickets = $31,
           legal_balls = $32,
           target = $33,
           last_seq = $2,
           result_text = $34,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *
     )
     SELECT row_to_json(inserted.*) AS ball, row_to_json(updated.*) AS match
     FROM inserted, updated`,
    [
      match.id,
      nextSeq,
      match.loop_num,
      delivery.innings,
      delivery.over,
      delivery.ball,
      delivery.legalBallInOver,
      delivery.battingTeam,
      delivery.batsman,
      delivery.nonStriker,
      delivery.bowler,
      delivery.runsOffBat,
      delivery.extras,
      delivery.extraType,
      delivery.totalRuns,
      delivery.isLegal,
      delivery.isFour,
      delivery.isSix,
      delivery.isWicket,
      delivery.wicketType,
      delivery.playerOut,
      commentaryText,
      delivery.scoreRuns,
      delivery.scoreWickets,
      delivery.scoreLegalBalls,
      delivery.innings,
      newBattingTeam,
      newBowlingTeam,
      newStatus,
      delivery.scoreRuns,
      delivery.scoreWickets,
      delivery.scoreLegalBalls,
      newTarget,
      newResultText,
    ]
  );

  const innings1Count = plan.innings1.balls.length;
  const stats = customStep
    ? customStep.nextStats
    : computeInningsStats(
        delivery.innings === 1
          ? plan.innings1.balls.slice(0, deliveryIndex + 1)
          : plan.innings2.balls.slice(0, deliveryIndex + 1 - innings1Count),
        TEAMS[newBattingTeam]?.players || []
      );

  return {
    rolledOver,
    needsAiCommentary,
    ball: formatBallRow(rows[0].ball),
    match: rows[0].match,
    batters: {
      striker: stats.striker,
      nonStriker: stats.nonStriker,
    },
    bowler: stats.bowler,
  };
}

/**
 * Fixed-schedule simulator loop:
 * - Never runs two ticks concurrently
 * - Anchors next tick to scheduled timestamps so DB latency does not drift
 * - Warns if gap between ticks exceeds 3000 ms
 * - Logs DB errors and retries the same ball without crashing
 */
function createSimulator({
  matchId = 'demo',
  intervalMs = Number(process.env.BALL_INTERVAL_MS) || 2500,
  stepFn = stepMatch,
  onBallSaved = null,
  logger = console,
} = {}) {
  let running = false;
  let isTickRunning = false;
  let activeTickPromise = null;
  let timer = null;
  let nextScheduledAt = 0;
  let lastTickStartedAt = null;

  function scheduleNext() {
    if (!running) return;
    const now = Date.now();
    nextScheduledAt += intervalMs;
    if (nextScheduledAt < now) {
      const skipped = Math.floor((now - nextScheduledAt) / intervalMs) + 1;
      nextScheduledAt += skipped * intervalMs;
    }
    const delay = Math.max(0, nextScheduledAt - now);
    timer = setTimeout(onTick, delay);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  async function runLockedStep(targetMatchId, stepOpts = {}) {
    isTickRunning = true;
    activeTickPromise = (async () => {
      try {
        const result = await stepFn(targetMatchId, stepOpts);
        if (result && result.ball) {
          if (typeof onBallSaved === 'function') {
            try {
              onBallSaved(result);
            } catch (err) {
              logger.error(`[simulator] onBallSaved callback error: ${err.message}`);
            }
          }
          const b = result.ball;
          logger.log(
            `[simulator] loop=${b.loopNum} seq=${b.seq} inn=${b.innings} ${b.over}.${b.legalBallInOver} ${b.batsman} ${b.totalRuns}r${b.isWicket ? ' W' : ''} (${b.scoreRuns}/${b.scoreWickets})`
          );
        }
        return result;
      } finally {
        isTickRunning = false;
        activeTickPromise = null;
      }
    })();

    return activeTickPromise;
  }

  async function onTick() {
    if (!running) return;

    const now = Date.now();
    if (lastTickStartedAt !== null) {
      const gap = now - lastTickStartedAt;
      if (gap > 3000) {
        logger.warn(`[simulator] Tick gap ${gap}ms exceeded 3000ms`);
      }
    }
    lastTickStartedAt = now;

    // Schedule next tick before awaiting DB work so DB time does not add delay
    scheduleNext();

    if (isTickRunning) {
      logger.warn('[simulator] Previous tick still running; skipping overlap');
      return;
    }

    try {
      await runLockedStep(matchId);
    } catch (err) {
      logger.error(`[simulator] DB/step failed (will retry same ball): ${err.message}`);
    }
  }

  // Serializes manual admin /simulate calls with any active timer tick
  let manualQueue = Promise.resolve();
  function triggerStep(targetMatchId = matchId, stepOpts = { isAdmin: true }) {
    const run = manualQueue.then(async () => {
      if (activeTickPromise) {
        await activeTickPromise.catch(() => {});
      }
      return runLockedStep(targetMatchId, stepOpts);
    });
    manualQueue = run.catch(() => {});
    return run;
  }

  function start() {
    if (running) return;
    running = true;
    nextScheduledAt = Date.now() + intervalMs;
    lastTickStartedAt = Date.now();
    timer = setTimeout(onTick, intervalMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  function stop() {
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  async function waitForIdle() {
    if (activeTickPromise) {
      await activeTickPromise;
    }
  }

  return {
    start,
    stop,
    waitForIdle,
    triggerStep,
    isRunning: () => running,
    isTickActive: () => isTickRunning,
  };
}

/**
 * Ensures only one server instance runs the simulator at a time using a
 * Postgres session-level advisory lock on one dedicated connection.
 */
function createSimulatorLeader({
  matchId = 'demo',
  lockKey = SIMULATOR_LOCK_KEY,
  retryIntervalMs = 5000,
  heartbeatIntervalMs = 20000,
  createClientFn = createDedicatedClient,
  simulator,
  logger = console,
}) {
  let stopped = false;
  let client = null;
  let hasLock = false;
  let retryTimer = null;
  let heartbeatTimer = null;
  let checking = false;
  let waitingLogged = false;

  function clearTimers() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function destroyClient(targetClient) {
    if (!targetClient) return;
    try {
      targetClient.removeAllListeners();
      if (typeof targetClient.end === 'function') {
        targetClient.end().catch(() => {});
      }
    } catch (_) {}
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      attemptAcquire();
    }, retryIntervalMs);
    if (typeof retryTimer.unref === 'function') {
      retryTimer.unref();
    }
  }

  function handleDisconnect(reason) {
    if (stopped) return;
    if (hasLock) {
      logger.warn(`[simulator-lock] Lock connection lost (${reason}); stopping simulator`);
      hasLock = false;
      simulator.stop();
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    const dead = client;
    client = null;
    destroyClient(dead);
    scheduleRetry();
  }

  function startHeartbeat(activeClient) {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(async () => {
      if (stopped || !hasLock || client !== activeClient) return;
      try {
        await activeClient.query('SELECT 1');
      } catch (err) {
        handleDisconnect(err.message);
      }
    }, heartbeatIntervalMs);
    if (typeof heartbeatTimer.unref === 'function') {
      heartbeatTimer.unref();
    }
  }

  async function attemptAcquire() {
    if (stopped || checking || hasLock) return;
    checking = true;

    try {
      if (!client) {
        const nextClient = createClientFn();
        nextClient.on('error', (err) => {
          if (client === nextClient) handleDisconnect(err.message);
        });
        nextClient.on('end', () => {
          if (client === nextClient) handleDisconnect('connection ended');
        });
        await nextClient.connect();
        if (stopped) {
          destroyClient(nextClient);
          return;
        }
        client = nextClient;
      }

      const { rows } = await client.query(
        'SELECT pg_try_advisory_lock($1) AS acquired',
        [lockKey]
      );
      if (stopped) return;

      if (rows[0]?.acquired) {
        // Reload match position and seq from DB before marking lock active
        const { rows: matchRows } = await client.query(
          'SELECT id, loop_num, last_seq, status, current_innings, runs, wickets, legal_balls FROM matches WHERE id = $1',
          [matchId]
        );
        resetPlanCache();

        if (!stopped && matchRows.length > 0) {
          const m = matchRows[0];
          hasLock = true;
          waitingLogged = false;
          logger.log(
            `[simulator-lock] Acquired lock; reloaded match=${m.id} loop=${m.loop_num} seq=${m.last_seq} status=${m.status}`
          );
          simulator.start();
          startHeartbeat(client);
        } else {
          try {
            await client.query('SELECT pg_advisory_unlock($1)', [lockKey]);
          } catch (_) {}
          if (!stopped) {
            logger.warn(`[simulator-lock] Acquired lock but match="${matchId}" not found; retrying`);
            scheduleRetry();
          }
        }
      } else {
        if (!waitingLogged) {
          logger.log('[simulator-lock] Lock held by another server; retrying every 5s');
          waitingLogged = true;
        }
        scheduleRetry();
      }
    } catch (err) {
      if (!stopped) {
        logger.warn(`[simulator-lock] Lock attempt failed (${err.message}); retrying in ${retryIntervalMs}ms`);
        const broken = client;
        client = null;
        destroyClient(broken);
        scheduleRetry();
      }
    } finally {
      checking = false;
    }
  }

  function start() {
    if (stopped) return;
    attemptAcquire();
  }

  async function stop() {
    stopped = true;
    clearTimers();
    simulator.stop();
    await simulator.waitForIdle();

    const activeClient = client;
    client = null;
    const held = hasLock;
    hasLock = false;

    if (activeClient) {
      try {
        activeClient.removeAllListeners();
        if (held) {
          await activeClient.query('SELECT pg_advisory_unlock($1)', [lockKey]);
        }
        await activeClient.end();
      } catch (_) {
        // Ignore cleanup errors during shutdown
      }
    }
  }

  return {
    start,
    stop,
    isLockHolder: () => hasLock,
  };
}

module.exports = {
  MAX_RETAINED_LOOPS,
  SIMULATOR_LOCK_KEY,
  resetPlanCache,
  formatBallRow,
  pruneOldBalls,
  stepMatch,
  createSimulator,
  createSimulatorLeader,
};
