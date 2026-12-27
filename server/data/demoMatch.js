const { applyDelivery } = require('../score');

const TEAMS = {
  India: {
    name: 'India',
    players: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
    ],
  },
  Australia: {
    name: 'Australia',
    players: [
      'Travis Head',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Josh Inglis',
      'Tim David',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Pat Cummins',
      'Josh Hazlewood',
      'Adam Zampa',
      'Glenn Maxwell',
      'Marcus Stoinis',
    ],
  },
};

/**
 * Mulberry32 deterministic PRNG so the same numeric seed always gives the same match.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(rng, options) {
  const totalWeight = options.reduce((sum, opt) => sum + opt.weight, 0);
  let r = rng() * totalWeight;
  for (const opt of options) {
    r -= opt.weight;
    if (r <= 0) return opt;
  }
  return options[options.length - 1];
}

const DELIVERY_OUTCOMES = [
  { key: '0', weight: 32, runsOffBat: 0, extras: 0, extraType: null, isWicket: false },
  { key: '1', weight: 32, runsOffBat: 1, extras: 0, extraType: null, isWicket: false },
  { key: '2', weight: 8, runsOffBat: 2, extras: 0, extraType: null, isWicket: false },
  { key: '3', weight: 1.5, runsOffBat: 3, extras: 0, extraType: null, isWicket: false },
  { key: '4', weight: 11, runsOffBat: 4, extras: 0, extraType: null, isWicket: false },
  { key: '6', weight: 5.5, runsOffBat: 6, extras: 0, extraType: null, isWicket: false },
  { key: 'wide', weight: 3.5, runsOffBat: 0, extras: 1, extraType: 'wide', isWicket: false },
  { key: 'noball_0', weight: 0.7, runsOffBat: 0, extras: 1, extraType: 'noball', isWicket: false },
  { key: 'noball_1', weight: 0.5, runsOffBat: 1, extras: 1, extraType: 'noball', isWicket: false },
  { key: 'noball_4', weight: 0.3, runsOffBat: 4, extras: 1, extraType: 'noball', isWicket: false },
  { key: 'bye_1', weight: 0.8, runsOffBat: 0, extras: 1, extraType: 'bye', isWicket: false },
  { key: 'bye_4', weight: 0.2, runsOffBat: 0, extras: 4, extraType: 'bye', isWicket: false },
  { key: 'legbye_1', weight: 1.2, runsOffBat: 0, extras: 1, extraType: 'legbye', isWicket: false },
  { key: 'legbye_2', weight: 0.3, runsOffBat: 0, extras: 2, extraType: 'legbye', isWicket: false },
  { key: 'wicket', weight: 4.2, runsOffBat: 0, extras: 0, extraType: null, isWicket: true },
];

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'stumped'];

/**
 * Pick a deterministic bowler for an over:
 * - Never bowls two overs in a row
 * - Respects maxOversPerBowler (4 in T20)
 * - Ensures at least 5 distinct bowlers are used in a full innings
 */
function pickBowlerForOver({ bowlers, overNum, oversLimit, oversBowled, lastBowler, rng }) {
  const maxOversPerBowler = Math.max(4, Math.ceil(oversLimit / 5));

  const eligible = bowlers.filter(
    (b) => b !== lastBowler && (oversBowled.get(b) || 0) < maxOversPerBowler
  );

  // First 5 overs: prefer bowlers who have not bowled yet so >= 5 bowlers always participate
  const unused = eligible.filter((b) => (oversBowled.get(b) || 0) === 0);
  if (overNum <= 5 && unused.length > 0) {
    return unused[Math.floor(rng() * unused.length)];
  }

  // Prefer bowlers with the fewest overs bowled so far (guarantees we never strand one bowler at the end)
  const minOvers = Math.min(...eligible.map((b) => oversBowled.get(b) || 0));
  const pool = eligible.filter((b) => (oversBowled.get(b) || 0) <= minOvers + 1);
  return pool[Math.floor(rng() * pool.length)];
}

function generateInnings({ innings, battingTeamName, bowlingTeamName, oversLimit, target, rng }) {
  const battingTeam = TEAMS[battingTeamName];
  const bowlingTeam = TEAMS[bowlingTeamName];

  const oversBowled = new Map();
  let lastBowler = null;
  let currentBowler = pickBowlerForOver({
    bowlers: bowlingTeam.bowlers,
    overNum: 1,
    oversLimit,
    oversBowled,
    lastBowler,
    rng,
  });
  oversBowled.set(currentBowler, 1);
  lastBowler = currentBowler;

  let state = {
    innings,
    oversLimit,
    target,
    battingOrder: battingTeam.players,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overNum: 1,
    ballNumInOver: 0,
    legalBallsInOver: 0,
    striker: battingTeam.players[0],
    nonStriker: battingTeam.players[1],
    nextBatterIndex: 2,
    bowler: currentBowler,
  };

  const balls = [];
  let safetyCounter = 0;

  while (safetyCounter < oversLimit * 12) {
    safetyCounter += 1;
    const picked = pickWeighted(rng, DELIVERY_OUTCOMES);
    const wicketType = picked.isWicket
      ? WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)]
      : null;

    const { ballRecord, nextState } = applyDelivery(state, {
      runsOffBat: picked.runsOffBat,
      extras: picked.extras,
      extraType: picked.extraType,
      isWicket: picked.isWicket,
      wicketType,
      bowler: currentBowler,
    });

    balls.push({
      ...ballRecord,
      battingTeam: battingTeamName,
    });

    state = nextState;
    if (state.inningsCompleted) {
      break;
    }

    if (state.overCompleted) {
      currentBowler = pickBowlerForOver({
        bowlers: bowlingTeam.bowlers,
        overNum: state.overNum,
        oversLimit,
        oversBowled,
        lastBowler,
        rng,
      });
      oversBowled.set(currentBowler, (oversBowled.get(currentBowler) || 0) + 1);
      lastBowler = currentBowler;
      state.bowler = currentBowler;
    }
  }

  return {
    balls,
    finalRuns: state.runs,
    finalWickets: state.wickets,
    finalLegalBalls: state.legalBalls,
  };
}

/**
 * Deterministically generate a complete 2-innings match for demo playback.
 * Uses a canonical seed matching server/data/demoCommentary.json on every loop so
 * all loops replay the exact same saved commentary lines (unless legacySeed=true).
 */
function generateDemoMatch(
  loopNum = 1,
  oversLimit = Number(process.env.DEMO_OVERS) || 20,
  baseSeed = 2026,
  { legacySeed = false } = {}
) {
  const seed = legacySeed ? baseSeed + loopNum * 1009 : baseSeed + 1009;
  const rng = createRng(seed);

  const innings1 = generateInnings({
    innings: 1,
    battingTeamName: 'India',
    bowlingTeamName: 'Australia',
    oversLimit,
    target: null,
    rng,
  });

  const target = innings1.finalRuns + 1;

  const innings2 = generateInnings({
    innings: 2,
    battingTeamName: 'Australia',
    bowlingTeamName: 'India',
    oversLimit,
    target,
    rng,
  });

  let resultText;
  if (innings2.finalRuns >= target) {
    const wicketsLeft = 10 - innings2.finalWickets;
    resultText = `Australia won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  } else if (innings2.finalRuns === innings1.finalRuns) {
    resultText = 'Match tied';
  } else {
    const margin = innings1.finalRuns - innings2.finalRuns;
    resultText = `India won by ${margin} run${margin === 1 ? '' : 's'}`;
  }

  return {
    seed,
    loopNum,
    oversLimit,
    target,
    innings1,
    innings2,
    deliveries: [...innings1.balls, ...innings2.balls],
    resultText,
  };
}

module.exports = {
  TEAMS,
  createRng,
  generateDemoMatch,
};
