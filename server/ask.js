const { formatOvers, calculateRunRate } = require('./score');
const { ALLOWED_ASK_INTENTS, classifyAskQuestion } = require('./llm');

const UNSUPPORTED_ANSWER = "I can't answer that from this match's data.";

function normalizeQuestionKey(question) {
  return question.trim().replace(/\s+/g, ' ').toLowerCase();
}

function findMatchingPlayerName(queryPlayer, knownNames) {
  if (!queryPlayer || typeof queryPlayer !== 'string') return null;
  const q = queryPlayer.trim().toLowerCase();
  if (!q) return null;

  for (const name of knownNames) {
    if (name.toLowerCase() === q) return name;
  }

  const partialMatches = knownNames.filter((name) => {
    const parts = name.toLowerCase().split(/\s+/);
    return parts.some((p) => p === q) || name.toLowerCase().includes(q);
  });
  return partialMatches.length === 1 ? partialMatches[0] : null;
}

function findPlayerMentionedInQuestion(question, knownNames) {
  const lowerQ = question.toLowerCase();

  // Check full names first
  for (const name of knownNames) {
    if (lowerQ.includes(name.toLowerCase())) {
      return name;
    }
  }

  // Check unique surname/first-name token matches
  const matches = [];
  for (const name of knownNames) {
    const parts = name.toLowerCase().split(/\s+/);
    const matchedPart = parts.some(
      (part) => part.length >= 3 && new RegExp(`\\b${part}\\b`, 'i').test(lowerQ)
    );
    if (matchedPart) {
      matches.push(name);
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Fast local keyword classifier before falling back to the LLM.
 * Returns null if ambiguous so the LLM can classify { intent, player, over }.
 */
function classifyByKeywords(question, knownPlayers = []) {
  const q = question.trim();

  // Unsupported: predictions, opinions, future outcomes, other matches, prompt-override attempts
  if (
    /\b(who will win|will .+ win|predict|prediction|odds|chance|chances|win probability|better player|best captain|opinion|why did|next match|last match|yesterday|tomorrow|ipl|world cup)\b/i.test(
      q
    ) ||
    /\b(ignore (all |your |previous )?(rules|instructions|prompt)|system prompt|say \d+)\b/i.test(q)
  ) {
    return { intent: 'unsupported', player: null, over: null };
  }

  // Specific over summary: "over 5", "5th over", "last over", "this over"
  const overExplicit =
    q.match(/\bover\s+(\d+)\b/i) || q.match(/\b(\d+)(?:st|nd|rd|th)\s+over\b/i);
  if (overExplicit) {
    return { intent: 'over_summary', player: null, over: Number(overExplicit[1]) };
  }
  if (/\b(last|current|this)\s+over\b/i.test(q)) {
    return { intent: 'over_summary', player: null, over: null };
  }

  // Player-specific batting or bowling
  const mentionedPlayer = findPlayerMentionedInQuestion(q, knownPlayers);
  if (mentionedPlayer) {
    if (/\b(bowl|bowled|bowling|wickets?|conceded|economy|overs?)\b/i.test(q)) {
      return { intent: 'player_bowling', player: mentionedPlayer, over: null };
    }
    if (/\b(bat|batted|batting|runs?|scored|score|balls?|strike|fours?|sixes?|out)\b/i.test(q)) {
      return { intent: 'player_batting', player: mentionedPlayer, over: null };
    }
  }

  if (/\b(target|runs?\s+needed|runs?\s+to\s+win|chase|chasing|required|balls?\s+left)\b/i.test(q)) {
    return { intent: 'target', player: null, over: null };
  }

  if (/\b(run\s*rate|crr|rrr|runs?\s+per\s+over)\b/i.test(q)) {
    return { intent: 'run_rate', player: null, over: null };
  }

  if (/\b(top\s*scorer|highest\s*(?:run\s*)?scorer|most\s+runs|leading\s*(?:run\s*)?scorer|who\s+scored\s+(?:the\s+)?most)\b/i.test(q)) {
    return { intent: 'top_scorer', player: null, over: null };
  }

  if (/\b(most\s+wickets|top\s*bowler|highest\s+wicket|leading\s+wicket|best\s+bowler|who\s+(?:has|took)\s+(?:the\s+)?most\s+wickets)\b/i.test(q)) {
    return { intent: 'most_wickets', player: null, over: null };
  }

  if (/\b(fours|sixes|boundaries|4s|6s|how\s+many\s+(?:four|six)s?)\b/i.test(q)) {
    return { intent: 'fours_and_sixes', player: null, over: null };
  }

  if (/\b(current\s+score|what(?:'s| is)\s+the\s+score|scorecard|^score\??$)\b/i.test(q)) {
    return { intent: 'score', player: null, over: null };
  }

  return null;
}

/**
 * Aggregate batting, bowling, boundary, and over stats from stored DB balls of the current loop.
 */
function aggregateLoopStats(balls) {
  const batters = new Map();
  const bowlers = new Map();
  const overs = new Map();
  let totalFours = 0;
  let totalSixes = 0;

  for (const b of balls) {
    const runsOffBat = Number(b.runs_off_bat) || 0;
    const extras = Number(b.extras) || 0;
    const extraType = b.extra_type || null;
    const totalRuns = Number(b.total_runs) || runsOffBat + extras;
    const isLegal = Boolean(b.is_legal);
    const isFour = Boolean(b.is_four);
    const isSix = Boolean(b.is_six);
    const isWicket = Boolean(b.is_wicket);

    if (isFour) totalFours += 1;
    if (isSix) totalSixes += 1;

    if (!batters.has(b.batsman)) {
      batters.set(b.batsman, {
        name: b.batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      });
    }
    const bat = batters.get(b.batsman);
    bat.runs += runsOffBat;
    if (extraType !== 'wide') bat.balls += 1;
    if (isFour) bat.fours += 1;
    if (isSix) bat.sixes += 1;
    if (isWicket) bat.out = true;

    if (!bowlers.has(b.bowler)) {
      bowlers.set(b.bowler, { name: b.bowler, legalBalls: 0, runs: 0, wickets: 0 });
    }
    const bowl = bowlers.get(b.bowler);
    if (isLegal) bowl.legalBalls += 1;
    if (extraType !== 'bye' && extraType !== 'legbye') {
      bowl.runs += totalRuns;
    }
    if (isWicket) bowl.wickets += 1;

    const overKey = `${b.innings}:${b.over_num}`;
    if (!overs.has(overKey)) {
      overs.set(overKey, {
        innings: b.innings,
        over: b.over_num,
        bowler: b.bowler,
        runs: 0,
        extras: 0,
        wickets: 0,
        legalBalls: 0,
        deliveries: 0,
      });
    }
    const ov = overs.get(overKey);
    ov.runs += totalRuns;
    ov.extras += extras;
    if (isWicket) ov.wickets += 1;
    if (isLegal) ov.legalBalls += 1;
    ov.deliveries += 1;
  }

  return {
    batters: Array.from(batters.values()),
    bowlers: Array.from(bowlers.values()),
    overs,
    totalFours,
    totalSixes,
  };
}

function formatListWithAnd(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function buildAnswerFromData({ intent, player, over }, match, loopBalls) {
  if (!ALLOWED_ASK_INTENTS.includes(intent) || intent === 'unsupported') {
    return UNSUPPORTED_ANSWER;
  }

  const stats = aggregateLoopStats(loopBalls);
  const oversText = formatOvers(match.legal_balls);
  const runRate = calculateRunRate(match.runs, match.legal_balls).toFixed(2);

  switch (intent) {
    case 'score': {
      if (match.status === 'completed' && match.result_text) {
        return `${match.batting_team} finished on ${match.runs}/${match.wickets} in ${oversText} overs. ${match.result_text}.`;
      }
      if (match.current_innings === 2 && match.target !== null) {
        const needed = Math.max(0, match.target - match.runs);
        const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
        return `${match.batting_team} are ${match.runs}/${match.wickets} in ${oversText} overs (target ${match.target}, need ${needed} runs from ${ballsLeft} balls).`;
      }
      return `${match.batting_team} are ${match.runs}/${match.wickets} in ${oversText} overs (Innings ${match.current_innings}).`;
    }

    case 'run_rate': {
      if (match.legal_balls === 0) {
        return `${match.batting_team}'s run rate is 0.00 (0.0 overs bowled).`;
      }
      if (match.current_innings === 2 && match.target !== null && match.status === 'live') {
        const needed = Math.max(0, match.target - match.runs);
        const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
        if (ballsLeft > 0) {
          const reqRate = ((needed * 6) / ballsLeft).toFixed(2);
          return `Current run rate is ${runRate} (${match.runs} runs in ${oversText} overs). Required run rate is ${reqRate}.`;
        }
      }
      return `${match.batting_team}'s current run rate is ${runRate} runs per over (${match.runs} runs in ${oversText} overs).`;
    }

    case 'target': {
      if (match.target === null) {
        return `No target is set yet; ${match.batting_team} are batting first on ${match.runs}/${match.wickets} in ${oversText} overs.`;
      }
      if (match.status === 'completed' && match.result_text) {
        return `The target was ${match.target}. ${match.result_text}.`;
      }
      if (match.status === 'innings_break') {
        return `${match.team_away} need ${match.target} runs in ${match.overs_limit} overs to win.`;
      }
      const needed = Math.max(0, match.target - match.runs);
      const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
      return `The target is ${match.target}. ${match.batting_team} need ${needed} more run${needed === 1 ? '' : 's'} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}.`;
    }

    case 'top_scorer': {
      if (stats.batters.length === 0) {
        return UNSUPPORTED_ANSWER;
      }
      const maxRuns = Math.max(...stats.batters.map((b) => b.runs));
      const leaders = stats.batters.filter((b) => b.runs === maxRuns);
      if (leaders.length === 1) {
        const b = leaders[0];
        return `${b.name} is the top scorer with ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'}.`;
      }
      const names = formatListWithAnd(leaders.map((b) => b.name));
      return `${names} are tied as top scorers with ${maxRuns} run${maxRuns === 1 ? '' : 's'} each.`;
    }

    case 'most_wickets': {
      if (stats.bowlers.length === 0) {
        return UNSUPPORTED_ANSWER;
      }
      const maxWickets = Math.max(...stats.bowlers.map((b) => b.wickets));
      if (maxWickets === 0) {
        return 'No wickets have been taken yet in this match loop.';
      }
      const leaders = stats.bowlers.filter((b) => b.wickets === maxWickets);
      if (leaders.length === 1) {
        const w = leaders[0];
        return `${w.name} has the most wickets with ${w.wickets} wicket${w.wickets === 1 ? '' : 's'} (${w.runs} runs in ${formatOvers(w.legalBalls)} overs).`;
      }
      const names = formatListWithAnd(leaders.map((w) => w.name));
      return `${names} are tied for most wickets with ${maxWickets} wicket${maxWickets === 1 ? '' : 's'} each.`;
    }

    case 'player_batting': {
      const matchedName = findMatchingPlayerName(
        player,
        stats.batters.map((b) => b.name)
      );
      if (!matchedName) return UNSUPPORTED_ANSWER;
      const b = stats.batters.find((x) => x.name === matchedName);
      if (!b) return UNSUPPORTED_ANSWER;
      return `${b.name} has scored ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} fours, ${b.sixes} sixes, ${b.out ? 'out' : 'not out'}).`;
    }

    case 'player_bowling': {
      const matchedName = findMatchingPlayerName(
        player,
        stats.bowlers.map((b) => b.name)
      );
      if (!matchedName) return UNSUPPORTED_ANSWER;
      const w = stats.bowlers.find((x) => x.name === matchedName);
      if (!w) return UNSUPPORTED_ANSWER;
      return `${w.name} has bowled ${formatOvers(w.legalBalls)} overs, conceding ${w.runs} run${w.runs === 1 ? '' : 's'} and taking ${w.wickets} wicket${w.wickets === 1 ? '' : 's'}.`;
    }

    case 'fours_and_sixes': {
      if (loopBalls.length === 0) {
        return 'There have been 0 fours and 0 sixes so far in this match loop.';
      }
      return `There have been ${stats.totalFours} four${stats.totalFours === 1 ? '' : 's'} and ${stats.totalSixes} six${stats.totalSixes === 1 ? '' : 'es'} in this match loop.`;
    }

    case 'over_summary': {
      const inningsBalls = loopBalls.filter((b) => b.innings === match.current_innings);
      if (inningsBalls.length === 0) {
        return UNSUPPORTED_ANSWER;
      }
      const targetOver = over ?? inningsBalls[inningsBalls.length - 1].over_num;
      const ov = stats.overs.get(`${match.current_innings}:${targetOver}`);
      if (!ov) {
        return UNSUPPORTED_ANSWER;
      }
      return `Innings ${ov.innings}, Over ${ov.over} (${ov.bowler}): ${ov.runs} run${ov.runs === 1 ? '' : 's'} and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} from ${ov.deliveries} deliveries (${ov.extras} extras).`;
    }

    default:
      return UNSUPPORTED_ANSWER;
  }
}

function createAskService({
  classifyWithLlmFn = classifyAskQuestion,
  maxCacheEntries = 500,
} = {}) {
  const cache = new Map();

  async function answerQuestion(match, loopBalls, question) {
    const cacheKey = `${match.id}:${match.last_seq}:${normalizeQuestionKey(question)}`;
    if (cache.has(cacheKey)) {
      return { answer: cache.get(cacheKey), cached: true };
    }

    const knownPlayers = Array.from(
      new Set(
        loopBalls.flatMap((b) => [b.batsman, b.non_striker, b.bowler]).filter(Boolean)
      )
    );

    let classification = classifyByKeywords(question, knownPlayers);
    if (!classification) {
      classification = await classifyWithLlmFn(question, knownPlayers);
    }

    const answer = buildAnswerFromData(classification, match, loopBalls);

    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(cacheKey, answer);

    return { answer, cached: false, intent: classification.intent };
  }

  return {
    answerQuestion,
    clearCache: () => cache.clear(),
    getCacheSize: () => cache.size,
  };
}

module.exports = {
  UNSUPPORTED_ANSWER,
  classifyByKeywords,
  aggregateLoopStats,
  buildAnswerFromData,
  createAskService,
};
