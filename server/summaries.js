const { query } = require('./db');
const { formatOvers, calculateRunRate } = require('./score');
const { generateInningsSummary: defaultGenerateInningsSummary } = require('./llm');

/**
 * Compute all factual figures for one completed (or ended) innings purely from stored balls.
 */
function computeInningsSummaryFacts(matchRow, inningsBalls, inningsNum) {
  if (!inningsBalls || inningsBalls.length === 0) {
    return null;
  }

  const defaultBattingTeam =
    inningsNum === 1 ? matchRow.team_home : matchRow.team_away;
  const battingTeam = inningsBalls[0].batting_team || defaultBattingTeam;
  const bowlingTeam =
    battingTeam === matchRow.team_home ? matchRow.team_away : matchRow.team_home;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let totalFours = 0;
  let totalSixes = 0;

  for (const b of inningsBalls) {
    const runsOffBat = Number(b.runs_off_bat ?? b.runsOffBat) || 0;
    const extras = Number(b.extras) || 0;
    const extraType = b.extra_type ?? b.extraType ?? null;
    const totalBallRuns =
      Number(b.total_runs ?? b.totalRuns) || runsOffBat + extras;
    const isLegal =
      b.is_legal !== undefined ? Boolean(b.is_legal) : Boolean(b.isLegal);
    const isFour =
      b.is_four !== undefined ? Boolean(b.is_four) : runsOffBat === 4;
    const isSix = b.is_six !== undefined ? Boolean(b.is_six) : runsOffBat === 6;
    const isWicket =
      b.is_wicket !== undefined ? Boolean(b.is_wicket) : Boolean(b.isWicket);
    const overNum = Number(b.over_num ?? b.over) || 1;

    totalRuns += totalBallRuns;
    if (isLegal) legalBalls += 1;
    if (isWicket) totalWickets += 1;
    if (isFour) totalFours += 1;
    if (isSix) totalSixes += 1;

    if (!battersMap.has(b.batsman)) {
      battersMap.set(b.batsman, {
        name: b.batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
      });
    }
    const bat = battersMap.get(b.batsman);
    bat.runs += runsOffBat;
    if (extraType !== 'wide') {
      bat.balls += 1;
    }
    if (isFour) bat.fours += 1;
    if (isSix) bat.sixes += 1;

    if (!bowlersMap.has(b.bowler)) {
      bowlersMap.set(b.bowler, {
        name: b.bowler,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
      });
    }
    const bowl = bowlersMap.get(b.bowler);
    if (isLegal) bowl.legalBalls += 1;
    if (extraType !== 'bye' && extraType !== 'legbye') {
      bowl.runs += totalBallRuns;
    }
    if (isWicket) bowl.wickets += 1;

    if (!oversMap.has(overNum)) {
      oversMap.set(overNum, { over: overNum, runs: 0, wickets: 0 });
    }
    const overEntry = oversMap.get(overNum);
    overEntry.runs += totalBallRuns;
    if (isWicket) overEntry.wickets += 1;
  }

  let topScorer = null;
  if (battersMap.size > 0) {
    const battersList = Array.from(battersMap.values());
    const maxRuns = Math.max(...battersList.map((b) => b.runs));
    const tied = battersList.filter((b) => b.runs === maxRuns);
    topScorer = {
      name: tied.map((b) => b.name).join(' & '),
      runs: tied[0].runs,
      balls: tied[0].balls,
      tied: tied.length > 1,
      players: tied.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
      })),
    };
  }

  let bestBowler = null;
  if (bowlersMap.size > 0) {
    const bowlersList = Array.from(bowlersMap.values()).map((bowl) => ({
      name: bowl.name,
      wickets: bowl.wickets,
      runs: bowl.runs,
      legalBalls: bowl.legalBalls,
      overs: formatOvers(bowl.legalBalls),
      economy:
        bowl.legalBalls > 0
          ? Number(((bowl.runs * 6) / bowl.legalBalls).toFixed(2))
          : 0,
    }));
    bowlersList.sort(
      (a, b) =>
        b.wickets - a.wickets || a.runs - b.runs || a.economy - b.economy
    );
    bestBowler = bowlersList[0];
  }

  let biggestOver = null;
  if (oversMap.size > 0) {
    const oversList = Array.from(oversMap.values());
    oversList.sort((a, b) => b.runs - a.runs || a.over - b.over);
    biggestOver = oversList[0];
  }

  const totalOvers = formatOvers(legalBalls);
  const runRate = calculateRunRate(totalRuns, legalBalls);

  return {
    matchId: matchRow.id,
    innings: inningsNum,
    battingTeam,
    bowlingTeam,
    totalRuns,
    totalWickets,
    legalBalls,
    totalOvers,
    runRate,
    target: inningsNum === 1 ? totalRuns + 1 : matchRow.target ?? null,
    totalFours,
    totalSixes,
    topScorer,
    bestBowler,
    biggestOver,
  };
}

function collectAllowedNumbers(facts) {
  const allowed = new Set();

  function addNum(val) {
    if (val === null || val === undefined) return;
    const str = String(val);
    allowed.add(str);
    if (str.includes('.')) {
      for (const part of str.split('.')) {
        allowed.add(part);
      }
    }
  }

  addNum(facts.innings);
  addNum(facts.totalRuns);
  addNum(facts.totalWickets);
  addNum(facts.totalOvers);
  addNum(facts.runRate);
  if (typeof facts.runRate === 'number') {
    allowed.add(facts.runRate.toFixed(2));
  }
  addNum(facts.target);
  addNum(facts.totalFours);
  addNum(facts.totalSixes);

  if (facts.topScorer) {
    addNum(facts.topScorer.runs);
    addNum(facts.topScorer.balls);
    for (const p of facts.topScorer.players || []) {
      addNum(p.runs);
      addNum(p.balls);
      addNum(p.fours);
      addNum(p.sixes);
    }
  }

  if (facts.bestBowler) {
    addNum(facts.bestBowler.wickets);
    addNum(facts.bestBowler.runs);
    addNum(facts.bestBowler.overs);
    addNum(facts.bestBowler.economy);
    if (typeof facts.bestBowler.economy === 'number') {
      allowed.add(facts.bestBowler.economy.toFixed(2));
    }
  }

  if (facts.biggestOver) {
    addNum(facts.biggestOver.over);
    addNum(facts.biggestOver.runs);
    addNum(facts.biggestOver.wickets);
  }

  return allowed;
}

/**
 * Validate summary wording against pre-computed facts:
 * - Non-empty summaryText
 * - Highlights is an array of exactly 3 non-empty strings
 * - Every numeric token in summaryText and highlights MUST exist in facts
 */
function validateInningsSummary(candidate, facts) {
  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, reason: 'not_object' };
  }
  if (typeof candidate.summaryText !== 'string') {
    return { ok: false, reason: 'invalid_summary_text' };
  }
  const summaryText = candidate.summaryText.replace(/\s+/g, ' ').trim();
  if (!summaryText || summaryText.length > 420) {
    return { ok: false, reason: 'summary_length' };
  }

  if (!Array.isArray(candidate.highlights) || candidate.highlights.length !== 3) {
    return { ok: false, reason: 'highlights_count' };
  }

  const cleanedHighlights = [];
  for (const h of candidate.highlights) {
    if (typeof h !== 'string') {
      return { ok: false, reason: 'invalid_highlight' };
    }
    const cleaned = h.replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length > 220) {
      return { ok: false, reason: 'highlight_length' };
    }
    cleanedHighlights.push(cleaned);
  }

  const allowedNumbers = collectAllowedNumbers(facts);
  for (const textBlock of [summaryText, ...cleanedHighlights]) {
    const found = textBlock.match(/\d+(?:\.\d+)?/g) || [];
    for (const token of found) {
      if (!allowedNumbers.has(token)) {
        return { ok: false, reason: `disallowed_number:${token}` };
      }
    }
  }

  return {
    ok: true,
    summaryText,
    highlights: cleanedHighlights,
  };
}

/**
 * Deterministic template summary + 3 highlights from stored-ball facts.
 */
function buildTemplateInningsSummary(facts) {
  const targetClause =
    facts.innings === 1 && facts.target
      ? `, setting a target of ${facts.target}`
      : '';
  const summaryText = `${facts.battingTeam} finished innings ${facts.innings} at ${facts.totalRuns}/${facts.totalWickets} in ${facts.totalOvers} overs${targetClause}.`;

  const h1 = facts.topScorer
    ? facts.topScorer.tied
      ? `Top scorers: ${facts.topScorer.name} scored ${facts.topScorer.runs} runs.`
      : `Top scorer: ${facts.topScorer.name} scored ${facts.topScorer.runs} off ${facts.topScorer.balls} balls.`
    : `Team effort: ${facts.battingTeam} posted ${facts.totalRuns} runs.`;

  const h2 = facts.bestBowler
    ? `Best bowler: ${facts.bestBowler.name} returned ${facts.bestBowler.wickets}/${facts.bestBowler.runs} in ${facts.bestBowler.overs} overs.`
    : `Bowling effort: ${facts.bowlingTeam} took ${facts.totalWickets} wickets.`;

  const h3 = facts.biggestOver
    ? `Biggest over: Over ${facts.biggestOver.over} yielded ${facts.biggestOver.runs} runs.`
    : `Boundary count: ${facts.totalFours} fours and ${facts.totalSixes} sixes hit.`;

  return {
    summaryText,
    highlights: [h1, h2, h3],
  };
}

function formatSummaryRow(row, matchRow = null) {
  const inningsNum = Number(row.innings);
  const battingTeam = matchRow
    ? inningsNum === 1
      ? matchRow.team_home
      : matchRow.team_away
    : undefined;
  return {
    id: Number(row.id),
    matchId: row.match_id,
    loopNum: row.loop_num,
    innings: inningsNum,
    ...(battingTeam ? { battingTeam } : {}),
    summaryText: row.summary_text,
    highlights: Array.isArray(row.highlights) ? row.highlights : [],
    totalRuns: row.total_runs,
    totalWickets: row.total_wickets,
    totalOvers: row.total_overs,
    createdAt: row.created_at,
  };
}

/**
 * Create (or reuse) an innings summary for (matchId, loopNum, innings) and store it in match_summaries.
 * - For match_id = 'demo', Gemini is called at most once per innings across all loops;
 *   later loops reuse the prior wording if facts match identically, or render the template from that loop's facts.
 */
async function ensureInningsSummary({
  matchId,
  loopNum,
  innings,
  queryFn = query,
  generateFn = defaultGenerateInningsSummary,
  logger = console,
}) {
  const existingExact = await queryFn(
    `SELECT * FROM match_summaries
     WHERE match_id = $1 AND loop_num = $2 AND innings = $3`,
    [matchId, loopNum, innings]
  );
  if (existingExact.rows.length > 0) {
    return {
      created: false,
      reused: true,
      summary: formatSummaryRow(existingExact.rows[0]),
    };
  }

  const { rows: matchRows } = await queryFn(
    'SELECT * FROM matches WHERE id = $1',
    [matchId]
  );
  if (matchRows.length === 0) return null;
  const matchRow = matchRows[0];

  const { rows: inningsBalls } = await queryFn(
    `SELECT * FROM balls
     WHERE match_id = $1 AND loop_num = $2 AND innings = $3
     ORDER BY seq ASC`,
    [matchId, loopNum, innings]
  );
  const facts = computeInningsSummaryFacts(matchRow, inningsBalls, innings);
  if (!facts) return null;

  let chosen = null;
  let reusedFromDemo = false;

  if (matchId === 'demo') {
    const priorDemo = await queryFn(
      `SELECT * FROM match_summaries
       WHERE match_id = 'demo' AND innings = $1
       ORDER BY loop_num ASC
       LIMIT 1`,
      [innings]
    );

    if (priorDemo.rows.length > 0) {
      reusedFromDemo = true;
      const priorRow = priorDemo.rows[0];
      const priorCheck = validateInningsSummary(
        {
          summaryText: priorRow.summary_text,
          highlights: priorRow.highlights,
        },
        facts
      );
      const sameScoreFacts =
        priorRow.total_runs === facts.totalRuns &&
        priorRow.total_wickets === facts.totalWickets &&
        priorRow.total_overs === facts.totalOvers;

      if (sameScoreFacts && priorCheck.ok) {
        chosen = {
          summaryText: priorCheck.summaryText,
          highlights: priorCheck.highlights,
        };
      } else {
        chosen = buildTemplateInningsSummary(facts);
      }
    } else if (loopNum > 1) {
      // Never call Gemini for demo loops after loop 1 even if prior row is absent
      reusedFromDemo = true;
      chosen = buildTemplateInningsSummary(facts);
    }
  }

  if (!chosen) {
    try {
      const llmCandidate = await generateFn(facts, {
        purpose: 'summary',
        loop: loopNum,
        seq: matchRow.last_seq ?? null,
      });
      const check = validateInningsSummary(llmCandidate, facts);
      if (check.ok) {
        chosen = {
          summaryText: check.summaryText,
          highlights: check.highlights,
        };
      } else if (llmCandidate) {
        logger.warn(
          `[summaries] Rejected LLM innings summary (${check.reason}); using template`
        );
      }
    } catch (err) {
      logger.warn(
        `[summaries] LLM summary failed (${err.message}); using template`
      );
    }
  }

  if (!chosen) {
    chosen = buildTemplateInningsSummary(facts);
  }

  const inserted = await queryFn(
    `INSERT INTO match_summaries (
       match_id, loop_num, innings, summary_text, highlights,
       total_runs, total_wickets, total_overs
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
     ON CONFLICT (match_id, loop_num, innings) DO NOTHING
     RETURNING *`,
    [
      matchId,
      loopNum,
      innings,
      chosen.summaryText,
      JSON.stringify(chosen.highlights),
      facts.totalRuns,
      facts.totalWickets,
      facts.totalOvers,
    ]
  );

  if (inserted.rows.length > 0) {
    return {
      created: true,
      reused: reusedFromDemo,
      summary: formatSummaryRow(inserted.rows[0], matchRow),
    };
  }

  const afterConflict = await queryFn(
    `SELECT * FROM match_summaries
     WHERE match_id = $1 AND loop_num = $2 AND innings = $3`,
    [matchId, loopNum, innings]
  );
  return afterConflict.rows.length > 0
    ? {
        created: false,
        reused: true,
        summary: formatSummaryRow(afterConflict.rows[0], matchRow),
      }
    : null;
}

/**
 * Single-concurrency background queue so innings summary generation
 * never delays or blocks ball delivery.
 */
function createInningsSummaryQueue({
  ensureFn = ensureInningsSummary,
  broadcastFn = null,
  logger = console,
} = {}) {
  const queue = [];
  let working = false;

  async function processNext() {
    if (working || queue.length === 0) return;
    working = true;

    while (queue.length > 0) {
      const job = queue.shift();
      try {
        const result = await ensureFn({
          matchId: job.matchId,
          loopNum: job.loopNum,
          innings: job.innings,
        });
        if (result && result.summary && typeof broadcastFn === 'function') {
          broadcastFn(job.matchId, result.summary);
        }
      } catch (err) {
        logger.warn(`[summaries] Background summary failed: ${err.message}`);
      }
    }

    working = false;
  }

  function enqueue({ matchId, loopNum, innings }) {
    const duplicate = queue.some(
      (j) =>
        j.matchId === matchId &&
        j.loopNum === loopNum &&
        j.innings === innings
    );
    if (duplicate) return;

    queue.push({ matchId, loopNum, innings });
    setImmediate(() => {
      processNext().catch((err) => {
        working = false;
        logger.warn(`[summaries] Queue error: ${err.message}`);
      });
    });
  }

  return {
    enqueue,
    pendingCount: () => queue.length,
    isWorking: () => working,
  };
}

module.exports = {
  computeInningsSummaryFacts,
  validateInningsSummary,
  buildTemplateInningsSummary,
  formatSummaryRow,
  ensureInningsSummary,
  createInningsSummaryQueue,
};
