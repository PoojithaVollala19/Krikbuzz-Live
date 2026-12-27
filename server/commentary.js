const fs = require('fs');
const path = require('path');

const DEMO_COMMENTARY_PATH = path.join(__dirname, 'data', 'demoCommentary.json');

const DISALLOWED_PATTERNS = [
  /\bhalf[- ]?century\b/i,
  /\bcentury\b/i,
  /\bmilestone\b/i,
  /\bcover drive\b/i,
  /\bmid[- ]?wicket\b/i,
  /\bsquare leg\b/i,
  /\bfine leg\b/i,
  /\bthird man\b/i,
  /\blong[- ]?on\b/i,
  /\blong[- ]?off\b/i,
  /\bmid[- ]?on\b/i,
  /\bmid[- ]?off\b/i,
  /\bdeep extra\b/i,
  /\bpoint\b/i,
  /\bgully\b/i,
];

function templateCommentary(ball) {
  const batsman = ball.batsman;
  const bowler = ball.bowler;
  const runsOffBat = Number(ball.runsOffBat ?? ball.runs_off_bat) || 0;
  const extras = Number(ball.extras) || 0;
  const extraType = ball.extraType ?? ball.extra_type ?? null;
  const totalRuns = Number(ball.totalRuns ?? ball.total_runs) || runsOffBat + extras;
  const isWicket = Boolean(ball.isWicket ?? ball.is_wicket);
  const wicketType = ball.wicketType ?? ball.wicket_type ?? 'out';
  const playerOut = ball.playerOut ?? ball.player_out ?? batsman;
  const isFour = Boolean(ball.isFour ?? ball.is_four ?? runsOffBat === 4);
  const isSix = Boolean(ball.isSix ?? ball.is_six ?? runsOffBat === 6);

  if (isWicket) {
    return `${bowler} dismisses ${playerOut} (${wicketType}), 0 runs.`;
  }
  if (extraType === 'wide') {
    return `Wide bowled by ${bowler} to ${batsman}, ${totalRuns} extra.`;
  }
  if (extraType === 'noball') {
    return `No-ball by ${bowler} to ${batsman}, ${totalRuns} runs.`;
  }
  if (extraType === 'bye') {
    return `${extras} bye${extras === 1 ? '' : 's'} off ${bowler} to ${batsman}.`;
  }
  if (extraType === 'legbye') {
    return `${extras} leg bye${extras === 1 ? '' : 's'} off ${bowler} to ${batsman}.`;
  }
  if (isFour) {
    return `Four runs! ${batsman} strikes ${bowler} for 4.`;
  }
  if (isSix) {
    return `Six runs! ${batsman} launches ${bowler} for 6.`;
  }
  if (runsOffBat === 0) {
    return `Dot ball, ${bowler} to ${batsman}, 0 runs.`;
  }
  return `${batsman} takes ${runsOffBat} run${runsOffBat === 1 ? '' : 's'} off ${bowler}.`;
}

/**
 * Validate a generated commentary line against ONLY that ball's facts:
 * - Non-empty string, strictly under 20 words
 * - All digits appearing in the text must match the ball's own run/extra numbers
 * - No invented shot directions or milestone terms
 */
function validateCommentaryLine(text, ball) {
  if (typeof text !== 'string') return { ok: false, reason: 'not_string' };
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return { ok: false, reason: 'empty' };

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length >= 20) {
    return { ok: false, reason: 'too_long' };
  }

  for (const pat of DISALLOWED_PATTERNS) {
    if (pat.test(cleaned)) {
      return { ok: false, reason: 'invented_detail' };
    }
  }

  const runsOffBat = Number(ball.runsOffBat ?? ball.runs_off_bat) || 0;
  const extras = Number(ball.extras) || 0;
  const totalRuns = Number(ball.totalRuns ?? ball.total_runs) || runsOffBat + extras;
  const allowedNumbers = new Set([
    String(runsOffBat),
    String(extras),
    String(totalRuns),
  ]);

  const foundNumbers = cleaned.match(/\d+/g) || [];
  for (const numStr of foundNumbers) {
    if (!allowedNumbers.has(numStr)) {
      return { ok: false, reason: `wrong_number:${numStr}` };
    }
  }

  return { ok: true, text: cleaned };
}

function makeCommentaryKey(loopNum, innings, over, ball) {
  return `${loopNum}:${innings}:${over}.${ball}`;
}

let cachedStore = null;

function loadDemoCommentaryStore(filePath = DEMO_COMMENTARY_PATH) {
  if (cachedStore && filePath === DEMO_COMMENTARY_PATH) {
    return cachedStore;
  }
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const lines = parsed && typeof parsed === 'object' ? parsed.lines || parsed : {};
    if (filePath === DEMO_COMMENTARY_PATH) {
      cachedStore = lines;
    }
    return lines;
  } catch (err) {
    console.warn('[commentary] Could not load demoCommentary.json:', err.message);
    return {};
  }
}

function resetCommentaryCache() {
  cachedStore = null;
}

function getSavedDemoCommentary(loopNum, delivery) {
  const store = loadDemoCommentaryStore();
  const exactKey = makeCommentaryKey(
    loopNum,
    delivery.innings,
    delivery.over,
    delivery.ball
  );
  const canonicalKey = makeCommentaryKey(
    1,
    delivery.innings,
    delivery.over,
    delivery.ball
  );
  const line = store[exactKey] || store[canonicalKey];
  if (!line) return null;
  const check = validateCommentaryLine(line, delivery);
  return check.ok ? check.text : null;
}

/**
 * Single-concurrency background queue so improving missing commentary lines
 * never blocks or slows down ball delivery.
 */
function createCommentaryQueue({
  generateFn,
  updateDbFn,
  broadcastFn,
  logger = console,
} = {}) {
  const queue = [];
  let working = false;

  async function processNext() {
    if (working || queue.length === 0) return;
    working = true;

    while (queue.length > 0) {
      const item = queue.shift();
      try {
        const candidate = await generateFn(item.ball, {
          purpose: 'commentary',
          loop: item.ball?.loopNum ?? item.loopNum ?? null,
          seq: item.seq ?? item.ball?.seq ?? null,
        });
        const check = validateCommentaryLine(candidate, item.ball);
        if (check.ok) {
          await updateDbFn(item.matchId, item.seq, check.text);
          if (typeof broadcastFn === 'function') {
            broadcastFn(item.matchId, item.seq, check.text);
          }
        }
      } catch (err) {
        logger.warn(`[commentary-queue] Failed for seq=${item.seq}: ${err.message}`);
      }
    }

    working = false;
  }

  function enqueue(item) {
    if (queue.length >= 200) return; // bounded backpressure
    queue.push(item);
    setImmediate(processNext);
  }

  return {
    enqueue,
    getPendingCount: () => queue.length,
    isWorking: () => working,
  };
}

module.exports = {
  DEMO_COMMENTARY_PATH,
  templateCommentary,
  validateCommentaryLine,
  makeCommentaryKey,
  loadDemoCommentaryStore,
  resetCommentaryCache,
  getSavedDemoCommentary,
  createCommentaryQueue,
};
