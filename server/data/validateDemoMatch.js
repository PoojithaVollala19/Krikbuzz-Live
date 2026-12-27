const assert = require('node:assert/strict');
const { TEAMS, generateDemoMatch } = require('./demoMatch');

function validateInnings(inningsData, { battingTeamName, oversLimit, isChase, target }) {
  const players = TEAMS[battingTeamName].players;
  assert.equal(players.length, 11, `${battingTeamName} must have 11 players`);

  const balls = inningsData.balls;
  assert.ok(balls.length > 0, 'Innings must have at least 1 ball');

  const bowlerOvers = new Map();
  let lastOverNum = 0;
  let lastOverBowler = null;
  let legalCount = 0;
  let wickets = 0;
  let runs = 0;

  for (let i = 0; i < balls.length; i += 1) {
    const b = balls[i];
    runs += b.totalRuns;
    if (b.isLegal) legalCount += 1;
    if (b.isWicket) wickets += 1;

    assert.equal(b.scoreRuns, runs, 'Running score must match sum of totalRuns');
    assert.equal(b.scoreWickets, wickets, 'Running wickets must match sum of wickets');
    assert.equal(b.scoreLegalBalls, legalCount, 'Running legal balls must match count');

    if (b.over !== lastOverNum) {
      assert.equal(b.over, lastOverNum + 1, 'Overs must advance sequentially by 1');
      assert.notEqual(b.bowler, lastOverBowler, 'Same bowler cannot bowl two overs in a row');
      bowlerOvers.set(b.bowler, (bowlerOvers.get(b.bowler) || 0) + 1);
      lastOverNum = b.over;
      lastOverBowler = b.bowler;
    } else {
      assert.equal(b.bowler, lastOverBowler, 'Bowler must stay the same within an over');
    }

    // Innings must stop immediately when chase target is passed or 10 wickets fall
    if (i < balls.length - 1) {
      assert.ok(wickets < 10, 'Innings must stop immediately on 10th wicket');
      assert.ok(legalCount < oversLimit * 6, 'Innings must stop when overs limit is reached');
      if (isChase) {
        assert.ok(runs < target, 'Chase must stop as soon as target is reached');
      }
    }
  }

  // Max 4 overs per bowler (in 20-over T20)
  const maxAllowed = Math.max(4, Math.ceil(oversLimit / 5));
  for (const [bowler, overs] of bowlerOvers.entries()) {
    assert.ok(overs <= maxAllowed, `${bowler} bowled ${overs} overs (max ${maxAllowed})`);
  }

  // At least 5 bowlers if the innings reached 5+ overs
  if (lastOverNum >= 5) {
    assert.ok(
      bowlerOvers.size >= 5,
      `Expected at least 5 bowlers, got ${bowlerOvers.size}`
    );
  }

  // Termination condition
  const endedByOvers = legalCount === oversLimit * 6;
  const endedByAllOut = wickets === 10;
  const endedByChase = isChase && runs >= target;
  assert.ok(
    endedByOvers || endedByAllOut || endedByChase,
    'Innings must end by overs limit, 10 wickets, or chase target'
  );
}

function validateDemoMatchRules() {
  const oversLimit = Number(process.env.DEMO_OVERS) || 20;
  assert.equal(TEAMS.India.players.length, 11);
  assert.equal(TEAMS.Australia.players.length, 11);

  const seenOutcomes = new Set();

  const loop1Canonical = generateDemoMatch(1, oversLimit);

  for (let loop = 1; loop <= 10; loop += 1) {
    const match = generateDemoMatch(loop, oversLimit);
    const repeat = generateDemoMatch(loop, oversLimit);
    assert.deepEqual(match, repeat, `Seed determinism failed on loop ${loop}`);
    assert.deepEqual(
      match.deliveries,
      loop1Canonical.deliveries,
      `Canonical demo loop ${loop} must replay Loop 1 exactly`
    );

    validateInnings(match.innings1, {
      battingTeamName: 'India',
      oversLimit,
      isChase: false,
      target: null,
    });

    validateInnings(match.innings2, {
      battingTeamName: 'Australia',
      oversLimit,
      isChase: true,
      target: match.target,
    });

    for (const b of match.deliveries) {
      if (b.extraType) seenOutcomes.add(b.extraType);
      else if (b.isWicket) seenOutcomes.add('wicket');
      else seenOutcomes.add(String(b.runsOffBat));
    }

    const legacyMatch = generateDemoMatch(loop, oversLimit, 2026, { legacySeed: true });
    for (const b of legacyMatch.deliveries) {
      if (b.extraType) seenOutcomes.add(b.extraType);
      else if (b.isWicket) seenOutcomes.add('wicket');
      else seenOutcomes.add(String(b.runsOffBat));
    }
  }

  const requiredOutcomes = ['0', '1', '2', '3', '4', '6', 'wide', 'noball', 'bye', 'legbye', 'wicket'];
  for (const outcome of requiredOutcomes) {
    assert.ok(seenOutcomes.has(outcome), `Missing expected outcome type: ${outcome}`);
  }

  return {
    loopsValidated: 10,
    oversLimit,
    outcomesObserved: Array.from(seenOutcomes).sort(),
  };
}

if (require.main === module) {
  const summary = validateDemoMatchRules();
  console.log('[validate:demo] All demo match rules passed:', summary);
}

module.exports = { validateDemoMatchRules };
