/**
 * Pure cricket scoring functions. No database or network side effects.
 */

function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

function calculateRunRate(runs, legalBalls) {
  const safeRuns = Math.max(0, Number(runs) || 0);
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  return Number(((safeRuns * 6) / safeBalls).toFixed(2));
}

function isLegalExtra(extraType) {
  return extraType !== 'wide' && extraType !== 'noball';
}

/**
 * Apply one delivery to an innings state and return the new state + ball record.
 *
 * State shape:
 * {
 *   innings, oversLimit, target, battingOrder,
 *   runs, wickets, legalBalls,
 *   overNum, ballNumInOver, legalBallsInOver,
 *   striker, nonStriker, nextBatterIndex, bowler
 * }
 */
function applyDelivery(state, delivery) {
  const runsOffBat = Number(delivery.runsOffBat) || 0;
  const extras = Number(delivery.extras) || 0;
  const extraType = delivery.extraType || null;
  const isWicket = Boolean(delivery.isWicket);
  const wicketType = isWicket ? delivery.wicketType || 'caught' : null;
  const bowler = delivery.bowler || state.bowler;

  const isLegal = isLegalExtra(extraType);
  const totalRuns = runsOffBat + extras;
  const isFour = runsOffBat === 4;
  const isSix = runsOffBat === 6;

  const newRuns = state.runs + totalRuns;
  const newWickets = state.wickets + (isWicket ? 1 : 0);
  const newLegalBalls = state.legalBalls + (isLegal ? 1 : 0);
  const newBallNumInOver = state.ballNumInOver + 1;
  const newLegalBallsInOver = state.legalBallsInOver + (isLegal ? 1 : 0);

  const battingTeamRuns =
    extraType === 'wide'
      ? extras - 1
      : extraType === 'noball'
        ? runsOffBat
        : extraType === 'bye' || extraType === 'legbye'
          ? extras
          : runsOffBat;

  let striker = state.striker;
  let nonStriker = state.nonStriker;
  let nextBatterIndex = state.nextBatterIndex;
  const playerOut = isWicket ? striker : null;

  // Replace dismissed batter before checking end-of-over strike swap
  if (isWicket && newWickets < 10 && nextBatterIndex < state.battingOrder.length) {
    striker = state.battingOrder[nextBatterIndex];
    nextBatterIndex += 1;
  }

  // Rotate strike if batters crossed for odd runs
  if (battingTeamRuns % 2 === 1) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  const overCompleted = isLegal && newLegalBallsInOver === 6;
  const maxLegalBalls = state.oversLimit * 6;
  const targetChased =
    state.innings === 2 && state.target !== null && newRuns >= state.target;
  const allOut = newWickets >= 10;
  const oversFinished = newLegalBalls >= maxLegalBalls;
  const inningsCompleted = targetChased || allOut || oversFinished;

  // Rotate strike at end of over if innings continues
  if (overCompleted && !inningsCompleted) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  const ballRecord = {
    innings: state.innings,
    over: state.overNum,
    ball: newBallNumInOver,
    legalBallInOver: newLegalBallsInOver,
    batsman: state.striker,
    nonStriker: state.nonStriker,
    bowler,
    runsOffBat,
    extras,
    extraType,
    totalRuns,
    isLegal,
    isFour,
    isSix,
    isWicket,
    wicketType,
    playerOut,
    scoreRuns: newRuns,
    scoreWickets: newWickets,
    scoreLegalBalls: newLegalBalls,
  };

  const nextState = {
    ...state,
    runs: newRuns,
    wickets: newWickets,
    legalBalls: newLegalBalls,
    overNum: overCompleted && !inningsCompleted ? state.overNum + 1 : state.overNum,
    ballNumInOver: overCompleted && !inningsCompleted ? 0 : newBallNumInOver,
    legalBallsInOver: overCompleted && !inningsCompleted ? 0 : newLegalBallsInOver,
    striker,
    nonStriker,
    nextBatterIndex,
    bowler,
    overCompleted,
    inningsCompleted,
    targetChased,
    allOut,
  };

  return { ballRecord, nextState };
}

/**
 * Compute current batters, current bowler, and batting/bowling summaries
 * from an innings' ordered list of ball rows.
 */
function computeInningsStats(balls, battingOrder) {
  const batterStats = new Map();
  const bowlerStats = new Map();

  function getBatter(name) {
    if (!batterStats.has(name)) {
      batterStats.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
    }
    return batterStats.get(name);
  }

  function getBowler(name) {
    if (!bowlerStats.has(name)) {
      bowlerStats.set(name, { name, legalBalls: 0, runs: 0, wickets: 0 });
    }
    return bowlerStats.get(name);
  }

  if (!balls || balls.length === 0) {
    const opener1 = battingOrder[0] || null;
    const opener2 = battingOrder[1] || null;
    return {
      striker: opener1 ? { name: opener1, runs: 0, balls: 0 } : null,
      nonStriker: opener2 ? { name: opener2, runs: 0, balls: 0 } : null,
      bowler: null,
      batters: [],
      bowlers: [],
    };
  }

  let striker = battingOrder[0];
  let nonStriker = battingOrder[1];
  let nextBatterIndex = 2;
  let lastBowler = null;

  for (const ball of balls) {
    const batsmanName = ball.batsman;
    const bowlerName = ball.bowler;
    const runsOffBat = Number(ball.runs_off_bat ?? ball.runsOffBat) || 0;
    const extras = Number(ball.extras) || 0;
    const extraType = ball.extra_type ?? ball.extraType ?? null;
    const totalRuns = Number(ball.total_runs ?? ball.totalRuns) || 0;
    const isLegal = ball.is_legal !== undefined ? Boolean(ball.is_legal) : Boolean(ball.isLegal);
    const isWicket = ball.is_wicket !== undefined ? Boolean(ball.is_wicket) : Boolean(ball.isWicket);
    const legalBallInOver = Number(ball.legal_ball_in_over ?? ball.legalBallInOver) || 0;

    const bat = getBatter(batsmanName);
    bat.runs += runsOffBat;
    if (extraType !== 'wide') {
      bat.balls += 1;
    }
    if (runsOffBat === 4) bat.fours += 1;
    if (runsOffBat === 6) bat.sixes += 1;
    if (isWicket) {
      bat.out = true;
    }

    const bowl = getBowler(bowlerName);
    if (isLegal) bowl.legalBalls += 1;
    // Byes and leg byes do not count against bowler's runs conceded
    if (extraType !== 'bye' && extraType !== 'legbye') {
      bowl.runs += totalRuns;
    }
    if (isWicket) {
      bowl.wickets += 1;
    }

    // Track crease state after this delivery
    striker = batsmanName;
    nonStriker = ball.non_striker ?? ball.nonStriker;
    lastBowler = bowlerName;

    if (isWicket && nextBatterIndex < battingOrder.length) {
      striker = battingOrder[nextBatterIndex];
      nextBatterIndex += 1;
    }

    const runningRuns =
      extraType === 'wide'
        ? extras - 1
        : extraType === 'noball'
          ? runsOffBat
          : extraType === 'bye' || extraType === 'legbye'
            ? extras
            : runsOffBat;

    if (runningRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (isLegal && legalBallInOver === 6) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const strikerEntry = getBatter(striker);
  const nonStrikerEntry = getBatter(nonStriker);
  const bowlerEntry = lastBowler ? getBowler(lastBowler) : null;

  return {
    striker: {
      name: strikerEntry.name,
      runs: strikerEntry.runs,
      balls: strikerEntry.balls,
    },
    nonStriker: {
      name: nonStrikerEntry.name,
      runs: nonStrikerEntry.runs,
      balls: nonStrikerEntry.balls,
    },
    bowler: bowlerEntry
      ? {
          name: bowlerEntry.name,
          overs: formatOvers(bowlerEntry.legalBalls),
          runs: bowlerEntry.runs,
          wickets: bowlerEntry.wickets,
        }
      : null,
    batters: Array.from(batterStats.values()),
    bowlers: Array.from(bowlerStats.values()).map((b) => ({
      ...b,
      overs: formatOvers(b.legalBalls),
    })),
  };
}

const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

function runsToBucket(runs) {
  const safeRuns = Math.max(0, Number(runs) || 0);
  if (safeRuns <= 5) return '0-5';
  if (safeRuns <= 10) return '6-10';
  return '11+';
}

function scorePrediction(predictedBucket, actualRuns) {
  const predIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  if (predIdx === -1) {
    throw new Error(`Invalid prediction bucket: ${predictedBucket}`);
  }
  const actualBucket = runsToBucket(actualRuns);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const distance = Math.abs(predIdx - actualIdx);
  const points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
  return {
    actualRuns: Number(actualRuns),
    actualBucket,
    points,
  };
}

/**
 * Determine the single next predictable { loopNum, innings, over } for a match.
 * - An over locks as soon as its first delivery (including wide/noball) is saved.
 * - During the last over of innings 1, the next target is innings 2 over 1.
 * - During the last over of innings 2 (or completed), the next target is loopNum + 1, innings 1, over 1.
 */
function getNextPredictableTarget(matchRow, latestBallInCurrentInnings = null) {
  const loopNum = Number(matchRow.loop_num);
  const oversLimit = Number(matchRow.overs_limit);
  const currentInnings = Number(matchRow.current_innings);
  const status = matchRow.status;

  if (status === 'completed') {
    return { loopNum: loopNum + 1, innings: 1, over: 1 };
  }

  if (status === 'innings_break') {
    return { loopNum, innings: 2, over: 1 };
  }

  if (!latestBallInCurrentInnings) {
    return { loopNum, innings: currentInnings, over: 1 };
  }

  const latestOver = Number(latestBallInCurrentInnings.over_num ?? latestBallInCurrentInnings.over);
  if (latestOver < oversLimit) {
    return { loopNum, innings: currentInnings, over: latestOver + 1 };
  }

  if (currentInnings === 1) {
    return { loopNum, innings: 2, over: 1 };
  }

  return { loopNum: loopNum + 1, innings: 1, over: 1 };
}

module.exports = {
  PREDICTION_BUCKETS,
  formatOvers,
  calculateRunRate,
  isLegalExtra,
  applyDelivery,
  computeInningsStats,
  runsToBucket,
  scorePrediction,
  getNextPredictableTarget,
};
