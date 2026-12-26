const { withTransaction } = require('./db');
const { formatOvers, computeInningsStats } = require('./score');
const { TEAMS, generateDemoMatch } = require('./data/demoMatch');

const MAX_RETAINED_LOOPS = 100;
const planCache = new Map();

function getMatchPlan(loopNum, oversLimit) {
  const key = `${loopNum}:${oversLimit}`;
  if (!planCache.has(key)) {
    if (planCache.size >= 4) {
      const oldestKey = planCache.keys().next().value;
      planCache.delete(oldestKey);
    }
    planCache.set(key, generateDemoMatch(loopNum, oversLimit));
  }
  return planCache.get(key);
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
async function stepMatch(matchId = 'demo') {
  return withTransaction(async (client) => {
    const { rows: matchRows } = await client.query(
      `SELECT m.*,
              (SELECT COUNT(*)::int
               FROM balls b
               WHERE b.match_id = m.id AND b.loop_num = m.loop_num) AS bowled_count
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

    // Defensive rollover if DB was left with all deliveries bowled
    if (bowledCount >= plan.deliveries.length) {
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
    });
  });
}

async function insertDeliveryAndUpdateMatch(client, { match, plan, deliveryIndex, rolledOver }) {
  const delivery = plan.deliveries[deliveryIndex];
  const nextSeq = match.last_seq + 1;

  const isInnings1End = deliveryIndex + 1 === plan.innings1.balls.length;
  const isMatchEnd = deliveryIndex + 1 === plan.deliveries.length;

  let newStatus = 'live';
  let newResultText = null;
  if (isMatchEnd) {
    newStatus = 'completed';
    newResultText = plan.resultText;
  } else if (isInnings1End) {
    newStatus = 'innings_break';
  }

  const newTarget = delivery.innings === 2 || isInnings1End ? plan.target : null;
  const newBattingTeam = delivery.innings === 1 ? match.team_home : match.team_away;
  const newBowlingTeam = delivery.innings === 1 ? match.team_away : match.team_home;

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
      null, // commentary stays null for now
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
  const inningsBalls =
    delivery.innings === 1
      ? plan.innings1.balls.slice(0, deliveryIndex + 1)
      : plan.innings2.balls.slice(0, deliveryIndex + 1 - innings1Count);
  const battingLineup = TEAMS[newBattingTeam]?.players || [];
  const stats = computeInningsStats(inningsBalls, battingLineup);

  return {
    rolledOver,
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

    isTickRunning = true;
    try {
      const result = await stepFn(matchId);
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
    } catch (err) {
      logger.error(`[simulator] DB/step failed (will retry same ball): ${err.message}`);
    } finally {
      isTickRunning = false;
    }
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

  return {
    start,
    stop,
    isRunning: () => running,
    isTickActive: () => isTickRunning,
  };
}

module.exports = {
  MAX_RETAINED_LOOPS,
  formatBallRow,
  pruneOldBalls,
  stepMatch,
  createSimulator,
};
