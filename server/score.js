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

function buildInningsScorecard(balls, inningsNum, defaultBattingTeam, defaultBowlingTeam) {
  if (balls.length === 0) return null;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;

  for (const b of balls) {
    const runsOffBat = Number(b.runs_off_bat ?? b.runsOffBat) || 0;
    const ballExtras = Number(b.extras) || 0;
    const extraType = b.extra_type ?? b.extraType ?? null;
    const ballTotal = Number(b.total_runs ?? b.totalRuns) || runsOffBat + ballExtras;
    const isLegal = b.is_legal !== undefined ? Boolean(b.is_legal) : Boolean(b.isLegal);
    const isFour = b.is_four !== undefined ? Boolean(b.is_four) : runsOffBat === 4;
    const isSix = b.is_six !== undefined ? Boolean(b.is_six) : runsOffBat === 6;
    const isWicket = b.is_wicket !== undefined ? Boolean(b.is_wicket) : Boolean(b.isWicket);
    const wicketType = b.wicket_type ?? b.wicketType ?? 'out';
    const playerOut = b.player_out ?? b.playerOut ?? b.batsman;

    totalRuns += ballTotal;
    if (isLegal) legalBalls += 1;
    if (isWicket) totalWickets += 1;

    extras.total += ballExtras;
    if (extraType === 'wide') extras.wides += ballExtras;
    else if (extraType === 'noball') extras.noballs += ballExtras;
    else if (extraType === 'bye') extras.byes += ballExtras;
    else if (extraType === 'legbye') extras.legbyes += ballExtras;

    if (!battersMap.has(b.batsman)) {
      battersMap.set(b.batsman, {
        name: b.batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    const bat = battersMap.get(b.batsman);
    bat.runs += runsOffBat;
    if (extraType !== 'wide') {
      bat.balls += 1;
    }
    if (isFour) bat.fours += 1;
    if (isSix) bat.sixes += 1;

    if (isWicket) {
      if (!battersMap.has(playerOut)) {
        battersMap.set(playerOut, {
          name: playerOut,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: false,
          dismissal: 'not out',
        });
      }
      const outBatter = battersMap.get(playerOut);
      outBatter.out = true;
      outBatter.dismissal = `${wicketType} b ${b.bowler}`;
    }

    if (!bowlersMap.has(b.bowler)) {
      bowlersMap.set(b.bowler, { name: b.bowler, legalBalls: 0, runs: 0, wickets: 0 });
    }
    const bowl = bowlersMap.get(b.bowler);
    if (isLegal) bowl.legalBalls += 1;
    // Byes and leg-byes do not count against bowler's runs conceded
    if (extraType !== 'bye' && extraType !== 'legbye') {
      bowl.runs += ballTotal;
    }
    if (isWicket) bowl.wickets += 1;
  }

  const batters = Array.from(battersMap.values()).map((bat) => ({
    ...bat,
    strikeRate: bat.balls > 0 ? Number(((bat.runs * 100) / bat.balls).toFixed(2)) : 0,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bowl) => ({
    name: bowl.name,
    overs: formatOvers(bowl.legalBalls),
    legalBalls: bowl.legalBalls,
    runs: bowl.runs,
    wickets: bowl.wickets,
    economy: bowl.legalBalls > 0 ? Number(((bowl.runs * 6) / bowl.legalBalls).toFixed(2)) : 0,
  }));

  return {
    innings: inningsNum,
    battingTeam: balls[0].batting_team || defaultBattingTeam,
    bowlingTeam: defaultBowlingTeam,
    totalRuns,
    totalWickets,
    overs: formatOvers(legalBalls),
    legalBalls,
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras,
    batters,
    bowlers,
  };
}

function computeResultFromInnings(innings1, innings2, oversLimit) {
  if (!innings1 || !innings2) return null;
  const target = innings1.totalRuns + 1;
  if (innings2.totalRuns >= target) {
    const wicketsLeft = 10 - innings2.totalWickets;
    return `${innings2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  }
  const innings2Ended =
    innings2.totalWickets >= 10 || innings2.legalBalls >= oversLimit * 6;
  if (!innings2Ended) return null;

  if (innings2.totalRuns === innings1.totalRuns) {
    return 'Match tied';
  }
  const margin = innings1.totalRuns - innings2.totalRuns;
  return `${innings1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
}

/**
 * Pure full scorecard calculation from stored balls of one loop.
 */
function buildFullScorecard(matchRow, loopNum, loopBalls) {
  const inn1Balls = loopBalls.filter((b) => Number(b.innings) === 1);
  const inn2Balls = loopBalls.filter((b) => Number(b.innings) === 2);

  const innings1 = buildInningsScorecard(
    inn1Balls,
    1,
    matchRow.team_home,
    matchRow.team_away
  );
  const innings2 = buildInningsScorecard(
    inn2Balls,
    2,
    matchRow.team_away,
    matchRow.team_home
  );

  const innings = [innings1, innings2].filter(Boolean);
  const computedResult = computeResultFromInnings(
    innings1,
    innings2,
    Number(matchRow.overs_limit) || 20
  );
  const result =
    loopNum === Number(matchRow.loop_num)
      ? matchRow.result_text || computedResult
      : computedResult;

  // Compute top scorer across the loop
  const allBatters = innings.flatMap((inn) => inn.batters);
  let topScorer = null;
  if (allBatters.length > 0) {
    const maxRuns = Math.max(...allBatters.map((b) => b.runs));
    const tied = allBatters.filter((b) => b.runs === maxRuns);
    topScorer = {
      name: tied.map((b) => b.name).join(' & '),
      runs: tied[0].runs,
      balls: tied[0].balls,
      tied: tied.length > 1,
      players: tied.map((b) => ({ name: b.name, runs: b.runs, balls: b.balls })),
    };
  }

  // Compute best bowler (highest wickets, tiebreak lowest runs conceded, then economy)
  const allBowlers = innings.flatMap((inn) => inn.bowlers);
  let bestBowler = null;
  if (allBowlers.length > 0) {
    const sorted = [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runs - b.runs || a.economy - b.economy
    );
    const best = sorted[0];
    if (best.wickets > 0 || best.legalBalls > 0) {
      bestBowler = {
        name: best.name,
        wickets: best.wickets,
        runs: best.runs,
        overs: best.overs,
        economy: best.economy,
      };
    }
  }

  return {
    matchId: matchRow.id,
    loopNum,
    title: matchRow.title,
    status: loopNum < Number(matchRow.loop_num) ? 'completed' : matchRow.status,
    target: innings1 ? innings1.totalRuns + 1 : null,
    result,
    innings,
    topScorer,
    bestBowler,
  };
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
  buildFullScorecard,
};
