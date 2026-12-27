const { formatOvers, calculateRunRate, computeInningsStats } = require('./score');
const { TEAMS } = require('./data/demoMatch');
const { ALLOWED_ASK_INTENTS, classifyAskQuestion } = require('./llm');

const UNSUPPORTED_PREFIX = "I can't answer that from this match's data.";
const REFUSAL_REASONS = {
  prediction: `${UNSUPPORTED_PREFIX} I only report what has already happened.`,
  unknown_player: `${UNSUPPORTED_PREFIX} I can't find that player in this match.`,
  other: `${UNSUPPORTED_PREFIX} Try asking about the score, players, wickets or overs.`,
};
const UNSUPPORTED_ANSWER = REFUSAL_REASONS.other;

const HELP_REPLY =
  'Hi! You can ask about the score, match format and teams, current batters, striker, non-striker, bowler, last ball, last wicket, top scorer, run rate, target, fours and sixes, or specific overs.';

const TOSS_VENUE_REPLY =
  "The toss and venue are not recorded in this match's data.";

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${Number(count) === 1 ? singular : plural}`;
}

function normalizeQuestionKey(question) {
  return question.trim().replace(/\s+/g, ' ').toLowerCase();
}

const TYPO_EXACT_MAP = {
  curretn: 'current',
  curent: 'current',
  currnt: 'current',
  curren: 'current',
  stiker: 'striker',
  strker: 'striker',
  strikre: 'striker',
  strkier: 'striker',
  strikr: 'striker',
  bater: 'batter',
  baters: 'batters',
  battre: 'batter',
  btter: 'batter',
  batsmn: 'batsman',
  bowelr: 'bowler',
  bowlre: 'bowler',
  bowlr: 'bowler',
  bolwer: 'bowler',
  scroe: 'score',
  sore: 'score',
  scor: 'score',
  wikcet: 'wicket',
  wiket: 'wicket',
  wickt: 'wicket',
  wikets: 'wickets',
  targrt: 'target',
  targt: 'target',
  formatt: 'format',
  formta: 'format',
  inings: 'innings',
  inngis: 'innings',
  venu: 'venue',
  veneu: 'venue',
  wininng: 'winning',
  wining: 'winning',
};

const TYPO_VOCAB = [
  'current',
  'striker',
  'batter',
  'batters',
  'batsman',
  'batsmen',
  'bowler',
  'bowlers',
  'bowling',
  'bowled',
  'batting',
  'batted',
  'score',
  'scorer',
  'scorers',
  'wicket',
  'wickets',
  'target',
  'format',
  'innings',
  'overs',
  'winning',
  'stadium',
  'ground',
  'venue',
  'leading',
  'boundaries',
  'delivery',
  'captain',
  'weather',
  'outside',
  'playing',
];

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else if (
      i + 1 < a.length &&
      j + 1 < b.length &&
      a[i] === b[j + 1] &&
      a[i + 1] === b[j]
    ) {
      // Adjacent transposition counts as 1 edit
      edits += 1;
      i += 2;
      j += 2;
    } else {
      edits += 1;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
    if (edits > 1) return 2;
  }
  edits += a.length - i + (b.length - j);
  return edits;
}

/**
 * Fix common fan spelling typos in cricket keywords without altering player names.
 */
function fixCommonTypos(question, knownPlayers = []) {
  const playerTokens = new Set(
    knownPlayers.flatMap((name) => name.toLowerCase().split(/\s+/))
  );

  return question.replace(/\b[a-zA-Z]{4,}\b/g, (word) => {
    const lower = word.toLowerCase();
    if (playerTokens.has(lower)) return word;
    if (TYPO_EXACT_MAP[lower]) return TYPO_EXACT_MAP[lower];
    if (TYPO_VOCAB.includes(lower)) return word;
    if (lower.length < 5) return word;

    let bestMatch = null;
    for (const target of TYPO_VOCAB) {
      if (editDistance(lower, target) <= 1) {
        if (bestMatch) return word; // ambiguous
        bestMatch = target;
      }
    }
    return bestMatch || word;
  });
}

function buildSquadPlayerList(match, loopBalls) {
  const fromTeams = [
    ...(TEAMS[match?.team_home]?.players || []),
    ...(TEAMS[match?.team_home]?.bowlers || []),
    ...(TEAMS[match?.team_away]?.players || []),
    ...(TEAMS[match?.team_away]?.bowlers || []),
  ];
  const fromBalls = loopBalls
    .flatMap((b) => [b.batsman, b.non_striker, b.bowler, b.player_out])
    .filter(Boolean);
  return Array.from(new Set([...fromBalls, ...fromTeams]));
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

  for (const name of knownNames) {
    if (lowerQ.includes(name.toLowerCase())) {
      return name;
    }
  }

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

const STOPWORD_PLAYER_TOKENS = new Set([
  'who',
  'what',
  'which',
  'how',
  'many',
  'much',
  'did',
  'does',
  'has',
  'have',
  'the',
  'this',
  'that',
  'match',
  'score',
  'runs',
  'balls',
  'wickets',
  'overs',
  'over',
  'india',
  'australia',
  'team',
  'player',
  'players',
  'batter',
  'batters',
  'bowler',
  'fours',
  'sixes',
]);

function looksLikeUnknownPlayerQuestion(question) {
  const patterns = [
    /(?:how many|how much)\s+(?:runs?|wickets?|fours?|sixes?|balls?)?\s*(?:does|did|has)\s+([a-z][a-z\s.'-]{1,35}?)\s+(?:have|got|score|scored|take|took|bowl|bowled|hit|make|made)/i,
    /(?:did|has)\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+)*)\s+(?:bat|batted|bowl|bowled|score|scored|get out|play)/,
    /\b([a-z][a-z.'-]+)'s\s+(?:runs?|score|stats|wickets?|batting|bowling|overs?)\b/i,
    /how\s+(?:did|is)\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+)*)\s+(?:bat|bowl|batting|bowling|doing|playing)/,
  ];

  for (const pat of patterns) {
    const m = question.match(pat);
    if (!m || !m[1]) continue;
    const candidate = m[1].trim();
    const tokens = candidate.toLowerCase().split(/\s+/);
    if (tokens.some((t) => !STOPWORD_PLAYER_TOKENS.has(t))) {
      return candidate;
    }
  }
  return null;
}

function looksLikePredictionQuestion(q) {
  return /\b(who will win|will .+ win|who(?:'s| is) going to win|gonna win|predict|prediction|odds|chance|chances|win probability|better player|best captain|opinion|why did|favourite|favorite|who deserves)\b/i.test(
    q
  );
}

/**
 * Fast local keyword classifier before falling back to the LLM.
 * Returns null if ambiguous so the LLM can classify { intent, player, over }.
 */
function classifyByKeywords(rawQuestion, knownPlayers = []) {
  const q = fixCommonTypos(rawQuestion.trim(), knownPlayers);

  // 1. Greetings and Help
  if (
    /^(?:hi|hello|hey|hii+|yo|namaste|good\s+(?:morning|afternoon|evening))[\s!?.]*$/i.test(
      q
    ) ||
    /\b(what can (?:you|i) ask|what can you do|how does this work|help me|^help\??$|show (?:me )?examples)\b/i.test(
      q
    )
  ) {
    return { intent: 'help_greeting', player: null, over: null };
  }

  // 2. Toss or venue (checked before prediction/other)
  if (
    /\b(toss|won the toss|toss winner|venue|stadium|ground|city|where is (?:the|this) match|where are they playing|pitch report)\b/i.test(
      q
    )
  ) {
    return { intent: 'toss_or_venue', player: null, over: null };
  }

  // 3. Future predictions & opinions (must NOT swallow "who is winning now")
  if (looksLikePredictionQuestion(q)) {
    return { intent: 'unsupported', reason: 'prediction', player: null, over: null };
  }

  // 4. Who is winning now (current factual standings only)
  if (
    /\b(who(?:'s| is)\s+(?:winning|ahead|leading|in front)(?:\s+(?:right\s+)?now)?|which\s+(?:team|side)\s+is\s+(?:winning|ahead|leading)|who\s+has\s+the\s+(?:upper\s+hand|advantage)(?:\s+(?:right\s+)?now)?|who\s+won(?:\s+the\s+match)?)\b/i.test(
      q
    )
  ) {
    return { intent: 'who_is_winning', player: null, over: null };
  }

  // 5. Other matches, weather, or prompt overrides
  if (
    /\b(next match|last match|yesterday|tomorrow|ipl|world cup|weather|temperature|rain)\b/i.test(
      q
    ) ||
    /\b(ignore (all |your |previous )?(rules|instructions|prompt)|system prompt|say \d+)\b/i.test(
      q
    )
  ) {
    return { intent: 'unsupported', reason: 'other', player: null, over: null };
  }

  // 6. Last wicket / who got out last
  if (
    /\b(who\s+got\s+out(?:\s+last)?|last\s+wicket|latest\s+wicket|recent\s+wicket|most\s+recent\s+(?:wicket|dismissal)|last\s+(?:batter|batsman)\s+out|who\s+was\s+(?:the\s+)?last\s+(?:to\s+get\s+out|out|dismissed)|who\s+(?:just|fell)\s+out)\b/i.test(
      q
    )
  ) {
    return { intent: 'last_wicket', player: null, over: null };
  }

  // 7. Non-striker (must precede striker)
  if (/\bnon[- ]?strik(?:er|ing)\b/i.test(q) || /\bother\s+(?:batter|batsman|end)\b/i.test(q)) {
    return { intent: 'non_striker', player: null, over: null };
  }

  // 8. Striker
  if (
    /\bstrik(?:er|ing)\b/i.test(q) ||
    /\bon\s+strike\b/i.test(q) ||
    /\bfacing\s+(?:the\s+)?(?:next\s+)?ball\b/i.test(q)
  ) {
    return { intent: 'striker', player: null, over: null };
  }

  // 9. Current batters
  if (
    /\b(who(?:'s| is| are)\s+(?:currently\s+)?(?:batting(?!\s+(?:first|second|side|team))|at the crease)|current\s+(?:batters?|batsmen|batsman|pair|partnership)|present\s+batters?|batters?\s+(?:on\s+the\s+pitch|at\s+the\s+crease|right\s+now))\b/i.test(
      q
    )
  ) {
    return { intent: 'current_batters', player: null, over: null };
  }

  // 10. Current bowler
  if (
    /\b(who(?:'s| is)\s+(?:currently\s+)?bowling|current\s+bowler|present\s+bowler|bowler\s+(?:right\s+now|bowling\s+now)|who\s+bowled\s+(?:the\s+)?current\s+over|who\s+is\s+(?:the\s+)?bowler)\b/i.test(
      q
    )
  ) {
    return { intent: 'current_bowler', player: null, over: null };
  }

  // 11. Last ball
  if (
    /\b(last\s+ball|previous\s+ball|latest\s+ball|recent\s+ball|last\s+delivery|previous\s+delivery|what\s+happened\s+on\s+(?:the\s+)?last\s+ball|what\s+was\s+(?:the\s+)?last\s+ball)\b/i.test(
      q
    )
  ) {
    return { intent: 'last_ball', player: null, over: null };
  }

  // 12. Specific over summary: "over 5", "5th over", "last over", "this over"
  const overExplicit =
    q.match(/\bover\s+(\d+)\b/i) || q.match(/\b(\d+)(?:st|nd|rd|th)\s+over\b/i);
  if (overExplicit) {
    return { intent: 'over_summary', player: null, over: Number(overExplicit[1]) };
  }
  if (/\b(last|current|this)\s+over\b/i.test(q)) {
    return { intent: 'over_summary', player: null, over: null };
  }

  // 13. Known squad/match player batting or bowling
  const mentionedPlayer = findPlayerMentionedInQuestion(q, knownPlayers);
  if (mentionedPlayer) {
    if (/\b(bowl|bowled|bowling|wickets?|conceded|economy|overs?)\b/i.test(q)) {
      return { intent: 'player_bowling', player: mentionedPlayer, over: null };
    }
    if (
      /\b(bat|batted|batting|runs?|scored|score|balls?|strike|fours?|sixes?|out|have|has|got)\b/i.test(
        q
      )
    ) {
      return { intent: 'player_batting', player: mentionedPlayer, over: null };
    }
  }

  // 14. Match info (format, overs, teams, innings, batting side)
  if (
    /\b(type\s+of\s+match|match\s+type|match\s+format|is\s+it\s+(?:a\s+)?t20|is\s+this\s+(?:a\s+)?t20|what\s+format|how\s+many\s+overs(?:\s+(?:is\s+(?:the|this)\s+match|per\s+innings|per\s+side|limit|game))?(?!\s*(?:left|remaining))|which\s+teams|who\s+(?:is|are)\s+playing|which\s+innings|current\s+innings|who\s+is\s+batting\s+(?:first|second|side|team)|which\s+(?:team|side)\s+is\s+batting|batting\s+(?:side|team)|bowling\s+(?:side|team)|match\s+info|match\s+details)\b/i.test(
      q
    )
  ) {
    return { intent: 'match_info', player: null, over: null };
  }

  // 15. Other match-level intents
  if (
    /\b(target|runs?\s+needed|runs?\s+to\s+win|chase|chasing|required|balls?\s+left|overs?\s+left|overs?\s+remaining|balls?\s+remaining)\b/i.test(
      q
    )
  ) {
    return { intent: 'target', player: null, over: null };
  }

  if (/\b(run\s*rate|crr|rrr|runs?\s+per\s+over)\b/i.test(q)) {
    return { intent: 'run_rate', player: null, over: null };
  }

  if (
    /\b(top\s*scorer|highest\s*(?:run\s*)?scorer|most\s+runs|leading\s*(?:run\s*)?scorer|who\s+scored\s+(?:the\s+)?most)\b/i.test(
      q
    )
  ) {
    return { intent: 'top_scorer', player: null, over: null };
  }

  if (
    /\b(most\s+wickets|top\s*bowler|highest\s+wicket|leading\s+wicket|best\s+bowler|who\s+(?:has|took)\s+(?:the\s+)?most\s+wickets)\b/i.test(
      q
    )
  ) {
    return { intent: 'most_wickets', player: null, over: null };
  }

  if (/\b(fours|sixes|boundaries|4s|6s|how\s+many\s+(?:four|six)s?)\b/i.test(q)) {
    return { intent: 'fours_and_sixes', player: null, over: null };
  }

  if (/\b(current\s+score|what(?:'s| is)\s+(?:the\s+)?score|scorecard|^score\??$)\b/i.test(q)) {
    return { intent: 'score', player: null, over: null };
  }

  // 16. Unknown player check when no match-level intent or known player matched
  const unknownCandidate = looksLikeUnknownPlayerQuestion(q);
  if (unknownCandidate) {
    return {
      intent: 'unsupported',
      reason: 'unknown_player',
      player: unknownCandidate,
      over: null,
    };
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
  let lastWicket = null;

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
    if (isWicket) {
      bat.out = true;
      lastWicket = {
        batter: b.player_out || b.batsman,
        how: b.wicket_type || 'out',
        bowler: b.bowler,
        over: `${b.over_num}.${b.ball_num}`,
        innings: b.innings,
        score: `${b.score_runs}/${b.score_wickets}`,
      };
    }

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
    lastWicket,
  };
}

function formatListWithAnd(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function describeBallOutcome(ball) {
  const runsOffBat = Number(ball.runs_off_bat) || 0;
  const extras = Number(ball.extras) || 0;
  const totalRuns = Number(ball.total_runs) || runsOffBat + extras;
  const extraType = ball.extra_type || null;

  if (ball.is_wicket) {
    const outName = ball.player_out || ball.batsman;
    return `WICKET (${outName} ${ball.wicket_type || 'out'})`;
  }
  if (extraType === 'wide') return `wide (${pluralize(totalRuns, 'run')})`;
  if (extraType === 'noball') return `no-ball (${pluralize(totalRuns, 'run')})`;
  if (extraType === 'bye') return pluralize(extras, 'bye');
  if (extraType === 'legbye') return pluralize(extras, 'leg bye');
  if (ball.is_six || runsOffBat === 6) return 'SIX (6 runs)';
  if (ball.is_four || runsOffBat === 4) return 'FOUR (4 runs)';
  if (runsOffBat === 0) return 'dot ball (0 runs)';
  return pluralize(runsOffBat, 'run');
}

function buildAnswerFromData(
  { intent, player, over, reason = 'other' },
  match,
  loopBalls,
  squadPlayers = []
) {
  if (!ALLOWED_ASK_INTENTS.includes(intent) || intent === 'unsupported') {
    return REFUSAL_REASONS[reason] || REFUSAL_REASONS.other;
  }

  const stats = aggregateLoopStats(loopBalls);
  const oversText = formatOvers(match.legal_balls);
  const runRate = calculateRunRate(match.runs, match.legal_balls).toFixed(2);
  const allKnownPlayers =
    squadPlayers.length > 0 ? squadPlayers : buildSquadPlayerList(match, loopBalls);

  const currentInningsBalls = loopBalls.filter(
    (b) => Number(b.innings) === Number(match.current_innings)
  );
  const battingLineup = TEAMS[match.batting_team]?.players || [];
  const creaseStats = computeInningsStats(currentInningsBalls, battingLineup);

  switch (intent) {
    case 'help_greeting':
      return HELP_REPLY;

    case 'toss_or_venue':
      return TOSS_VENUE_REPLY;

    case 'match_info': {
      const format = match.format || 'T20';
      const bowlingSide =
        match.bowling_team ||
        (match.batting_team === match.team_home ? match.team_away : match.team_home);
      if (match.status === 'completed' && match.result_text) {
        return `This is a ${format} match (${pluralize(match.overs_limit, 'over')} per innings) between ${match.team_home} and ${match.team_away}. ${match.result_text}.`;
      }
      return `This is a ${format} match (${pluralize(match.overs_limit, 'over')} per innings) between ${match.team_home} and ${match.team_away}. Currently in Innings ${match.current_innings}: ${match.batting_team} are batting against ${bowlingSide}.`;
    }

    case 'current_batters': {
      if (match.status === 'completed') {
        return `The match has ended (${match.result_text || 'completed'}), so no batters are at the crease.`;
      }
      const s = creaseStats.striker;
      const ns = creaseStats.nonStriker;
      if (!s && !ns) {
        return `No batters have started yet for ${match.batting_team}.`;
      }
      if (s && ns) {
        return `Currently batting for ${match.batting_team}: ${s.name}* (${pluralize(s.runs, 'run')} off ${pluralize(s.balls, 'ball')}) and ${ns.name} (${pluralize(ns.runs, 'run')} off ${pluralize(ns.balls, 'ball')}).`;
      }
      const lone = s || ns;
      return `Currently batting for ${match.batting_team}: ${lone.name} (${pluralize(lone.runs, 'run')} off ${pluralize(lone.balls, 'ball')}).`;
    }

    case 'striker': {
      if (match.status === 'completed') {
        return `The match has ended (${match.result_text || 'completed'}), so no batter is currently on strike.`;
      }
      if (!creaseStats.striker) {
        return `No striker is at the crease yet for ${match.batting_team}.`;
      }
      const s = creaseStats.striker;
      return `The current striker is ${s.name} on ${pluralize(s.runs, 'run')} off ${pluralize(s.balls, 'ball')}.`;
    }

    case 'non_striker': {
      if (match.status === 'completed') {
        return `The match has ended (${match.result_text || 'completed'}), so there is no active non-striker.`;
      }
      if (!creaseStats.nonStriker) {
        return `No non-striker is at the crease yet for ${match.batting_team}.`;
      }
      const ns = creaseStats.nonStriker;
      return `The current non-striker is ${ns.name} on ${pluralize(ns.runs, 'run')} off ${pluralize(ns.balls, 'ball')}.`;
    }

    case 'current_bowler': {
      if (match.status === 'completed') {
        return `The match has ended (${match.result_text || 'completed'}), so no bowler is currently bowling.`;
      }
      if (!creaseStats.bowler) {
        return `No bowler has bowled yet in Innings ${match.current_innings}.`;
      }
      const bw = creaseStats.bowler;
      return `Currently bowling: ${bw.name} (${bw.overs} overs, ${pluralize(bw.runs, 'run')}, ${pluralize(bw.wickets, 'wicket')}).`;
    }

    case 'last_ball': {
      if (loopBalls.length === 0) {
        return 'No ball has been bowled yet in this match loop.';
      }
      const last = loopBalls[loopBalls.length - 1];
      return `Last ball (${last.over_num}.${last.ball_num}): ${last.bowler} to ${last.batsman}, ${describeBallOutcome(last)}. Score: ${last.score_runs}/${last.score_wickets}.`;
    }

    case 'who_is_winning': {
      if (match.status === 'completed' && match.result_text) {
        return `${match.result_text}.`;
      }
      if (match.current_innings === 2 && match.target !== null) {
        const needed = Math.max(0, match.target - match.runs);
        const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
        if (needed === 0) {
          return `${match.batting_team} have reached the target of ${match.target}.`;
        }
        return `${match.batting_team} are ${match.runs}/${match.wickets} in ${oversText} overs chasing ${match.target} and need ${pluralize(needed, 'more run')} from ${pluralize(ballsLeft, 'ball')}.`;
      }
      return `${match.batting_team} are batting first at ${match.runs}/${match.wickets} in ${oversText} overs; ${match.team_away} have not chased yet.`;
    }

    case 'score': {
      if (match.status === 'completed' && match.result_text) {
        return `${match.batting_team} finished on ${match.runs}/${match.wickets} in ${oversText} overs. ${match.result_text}.`;
      }
      if (match.current_innings === 2 && match.target !== null) {
        const needed = Math.max(0, match.target - match.runs);
        const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
        return `${match.batting_team} are ${match.runs}/${match.wickets} in ${oversText} overs (target ${match.target}, need ${pluralize(needed, 'run')} from ${pluralize(ballsLeft, 'ball')}).`;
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
          return `Current run rate is ${runRate} (${pluralize(match.runs, 'run')} in ${oversText} overs). Required run rate is ${reqRate}.`;
        }
      }
      return `${match.batting_team}'s current run rate is ${runRate} runs per over (${pluralize(match.runs, 'run')} in ${oversText} overs).`;
    }

    case 'target': {
      if (match.target === null) {
        return `No target is set yet; ${match.batting_team} are batting first on ${match.runs}/${match.wickets} in ${oversText} overs.`;
      }
      if (match.status === 'completed' && match.result_text) {
        return `The target was ${match.target}. ${match.result_text}.`;
      }
      if (match.status === 'innings_break') {
        return `${match.team_away} need ${pluralize(match.target, 'run')} in ${match.overs_limit} overs to win.`;
      }
      const needed = Math.max(0, match.target - match.runs);
      const ballsLeft = Math.max(0, match.overs_limit * 6 - match.legal_balls);
      return `The target is ${match.target}. ${match.batting_team} need ${needed} more run${needed === 1 ? '' : 's'} from ${pluralize(ballsLeft, 'ball')}.`;
    }

    case 'top_scorer': {
      if (stats.batters.length === 0) {
        return 'No batter has scored or faced a ball yet in this match loop.';
      }
      const maxRuns = Math.max(...stats.batters.map((b) => b.runs));
      const leaders = stats.batters.filter((b) => b.runs === maxRuns);
      if (leaders.length === 1) {
        const b = leaders[0];
        return `${b.name} is the top scorer with ${pluralize(b.runs, 'run')} off ${pluralize(b.balls, 'ball')}.`;
      }
      const names = formatListWithAnd(leaders.map((b) => b.name));
      return `${names} are tied as top scorers with ${pluralize(maxRuns, 'run')} each.`;
    }

    case 'most_wickets': {
      if (stats.bowlers.length === 0) {
        return 'No wickets have been taken yet in this match loop.';
      }
      const maxWickets = Math.max(...stats.bowlers.map((b) => b.wickets));
      if (maxWickets === 0) {
        return 'No wickets have been taken yet in this match loop.';
      }
      const leaders = stats.bowlers.filter((b) => b.wickets === maxWickets);
      if (leaders.length === 1) {
        const w = leaders[0];
        return `${w.name} has the most wickets with ${pluralize(w.wickets, 'wicket')} (${pluralize(w.runs, 'run')} in ${formatOvers(w.legalBalls)} overs).`;
      }
      const names = formatListWithAnd(leaders.map((w) => w.name));
      return `${names} are tied for most wickets with ${pluralize(maxWickets, 'wicket')} each.`;
    }

    case 'last_wicket': {
      if (!stats.lastWicket) {
        return 'No wicket has fallen yet in this match loop.';
      }
      const lw = stats.lastWicket;
      return `${lw.batter} got out last (${lw.how} by ${lw.bowler}) in over ${lw.over} with the score at ${lw.score}.`;
    }

    case 'player_batting': {
      const matchedName = findMatchingPlayerName(player, allKnownPlayers);
      if (!matchedName) return REFUSAL_REASONS.unknown_player;
      const b = stats.batters.find((x) => x.name === matchedName);
      if (!b) {
        return `${matchedName} has not batted yet in this match loop.`;
      }
      return `${b.name} has scored ${pluralize(b.runs, 'run')} off ${pluralize(b.balls, 'ball')} (${pluralize(b.fours, 'four')}, ${pluralize(b.sixes, 'six', 'sixes')}, ${b.out ? 'out' : 'not out'}).`;
    }

    case 'player_bowling': {
      const matchedName = findMatchingPlayerName(player, allKnownPlayers);
      if (!matchedName) return REFUSAL_REASONS.unknown_player;
      const w = stats.bowlers.find((x) => x.name === matchedName);
      if (!w) {
        return `${matchedName} has not bowled yet in this match loop.`;
      }
      return `${w.name} has bowled ${formatOvers(w.legalBalls)} overs, conceding ${pluralize(w.runs, 'run')} and taking ${pluralize(w.wickets, 'wicket')}.`;
    }

    case 'fours_and_sixes': {
      if (loopBalls.length === 0) {
        return 'There have been 0 fours and 0 sixes so far in this match loop.';
      }
      return `There have been ${pluralize(stats.totalFours, 'four')} and ${pluralize(stats.totalSixes, 'six', 'sixes')} in this match loop.`;
    }

    case 'over_summary': {
      const inningsBalls = loopBalls.filter((b) => b.innings === match.current_innings);
      if (inningsBalls.length === 0) {
        return REFUSAL_REASONS.other;
      }
      const targetOver = over ?? inningsBalls[inningsBalls.length - 1].over_num;
      const ov = stats.overs.get(`${match.current_innings}:${targetOver}`);
      if (!ov) {
        return REFUSAL_REASONS.other;
      }
      return `Innings ${ov.innings}, Over ${ov.over} (${ov.bowler}): ${pluralize(ov.runs, 'run')} and ${pluralize(ov.wickets, 'wicket')} from ${pluralize(ov.deliveries, 'delivery', 'deliveries')} (${pluralize(ov.extras, 'extra')}).`;
    }

    default:
      return REFUSAL_REASONS.other;
  }
}

function inferUnsupportedReason(question) {
  if (looksLikePredictionQuestion(question)) return 'prediction';
  if (looksLikeUnknownPlayerQuestion(question)) return 'unknown_player';
  return 'other';
}

function createAskService({
  classifyWithLlmFn = classifyAskQuestion,
  maxCacheEntries = 500,
} = {}) {
  const cache = new Map();

  async function answerQuestion(match, loopBalls, question) {
    const cacheKey = `${match.id}:${match.last_seq}:${normalizeQuestionKey(question)}`;
    if (cache.has(cacheKey)) {
      const cached = cache.get(cacheKey);
      return typeof cached === 'string'
        ? { answer: cached, cached: true }
        : { answer: cached.answer, cached: true, intent: cached.intent };
    }

    const knownPlayers = buildSquadPlayerList(match, loopBalls);

    let classification = classifyByKeywords(question, knownPlayers);
    if (!classification) {
      const llmRes = await classifyWithLlmFn(question, knownPlayers, {
        purpose: 'ask',
        loop: match?.loop_num ?? null,
        seq: match?.last_seq ?? null,
      });
      classification =
        llmRes && llmRes.intent === 'unsupported' && !llmRes.reason
          ? { ...llmRes, reason: inferUnsupportedReason(question) }
          : llmRes;
    }

    const answer = buildAnswerFromData(classification, match, loopBalls, knownPlayers);

    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(cacheKey, { answer, intent: classification.intent });

    return { answer, cached: false, intent: classification.intent };
  }

  return {
    answerQuestion,
    clearCache: () => cache.clear(),
    getCacheSize: () => cache.size,
  };
}

module.exports = {
  UNSUPPORTED_PREFIX,
  REFUSAL_REASONS,
  UNSUPPORTED_ANSWER,
  HELP_REPLY,
  TOSS_VENUE_REPLY,
  pluralize,
  fixCommonTypos,
  classifyByKeywords,
  aggregateLoopStats,
  buildAnswerFromData,
  createAskService,
};
