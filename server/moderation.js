/**
 * Fast local word-list moderation for English, Hindi, and Telugu abuse
 * (including Latin/Hinglish/Tenglish transliterations).
 *
 * - Normalizes case, repeated letters, inline symbols (e.g. f*u*c*k),
 *   common leetspeak substitutions, and spaced-out letters (e.g. "f u c k").
 * - Matches whole words only so innocent words like "classic" or "killer" pass.
 */

const RAW_BLOCKED_WORDS = [
  // English
  'fuck',
  'fucker',
  'fucking',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'bastard',
  'asshole',
  'dickhead',
  'cunt',
  'whore',
  'slut',
  'slutty',
  'faggot',
  'nigger',
  'nigga',
  'retard',
  'moron',
  'idiot',
  'dumbass',

  // Hindi (Latin / Hinglish)
  'madarchod',
  'bhenchod',
  'behenchod',
  'bhosdike',
  'bhosdi',
  'chutiya',
  'chutiye',
  'chut',
  'lund',
  'lauda',
  'lavda',
  'gandu',
  'gaandu',
  'gaand',
  'harami',
  'haramkhor',
  'kamina',
  'kamine',
  'kutta',
  'kutte',
  'kutiya',
  'randi',
  'saala',
  'saale',
  'ullu',
  'tatti',
  'jhantu',

  // Hindi (Devanagari)
  'मादरचोद',
  'बहनचोद',
  'भोसड़ीके',
  'चूतिया',
  'गांडू',
  'हरामी',
  'रंडी',
  'कमीना',
  'कमीने',
  'लौड़ा',

  // Telugu (Latin / Tenglish)
  'lanja',
  'lanjakodaka',
  'lanjodaka',
  'modda',
  'pooku',
  'puku',
  'puk',
  'erripuku',
  'eripuku',
  'dengey',
  'dengu',
  'denga',
  'dengutha',
  'kodaka',
  'gudda',
  'sulli',
  'chetha',
  'vedhava',
  'waste',

  // Telugu (Telugu script)
  'లంజ',
  'లంజకొడకా',
  'మొడ్డ',
  'పూకు',
  'ఎర్రిపూకు',
  'దెంగేయ్',
  'దెంగు',
  'గుద్ద',
];

// Keep "waste" out of blocklist so "what a waste of a review" isn't blocked!
const FILTERED_WORDS = RAW_BLOCKED_WORDS.filter((w) => w !== 'waste');

function collapseRepeats(word) {
  return word.replace(/(.)\1+/gu, '$1');
}

function normalizeToken(token, applyLeet = false) {
  let s = token.normalize('NFKC').toLowerCase();
  if (applyLeet) {
    s = s
      .replace(/0/g, 'o')
      .replace(/1/g, 'i')
      .replace(/3/g, 'e')
      .replace(/4/g, 'a')
      .replace(/5/g, 's')
      .replace(/7/g, 't')
      .replace(/@/g, 'a')
      .replace(/\$/g, 's')
      .replace(/!/g, 'i');
  }
  // Keep letters, combining marks (Hindi/Telugu matras), and digits; strip inline symbols (*, ., _, -)
  s = s.replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  return collapseRepeats(s);
}

const CANONICAL_BLOCKLIST = new Set(
  FILTERED_WORDS.map((w) => normalizeToken(w, false)).filter(Boolean)
);

function extractCandidateWords(text) {
  const rawTokens = text
    .normalize('NFKC')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const candidates = [];

  // 1. Individual whitespace-delimited tokens (both plain and leet-normalized)
  const cleanTokens = [];
  for (const tok of rawTokens) {
    const plain = normalizeToken(tok, false);
    const leet = normalizeToken(tok, true);
    if (plain) {
      candidates.push(plain);
      cleanTokens.push(plain);
    } else {
      cleanTokens.push('');
    }
    if (leet && leet !== plain) {
      candidates.push(leet);
    }
  }

  // 2. Spaced-out abuse detector: join runs of 3+ consecutive single-character tokens
  // e.g. "f u c k" or "l a n j a" -> "fuck" / "lanja"
  // Normal sentences like "what a killer yorker" have at most 1 single-letter token in a row.
  let run = [];
  const flushRun = () => {
    if (run.length >= 3) {
      candidates.push(collapseRepeats(run.join('')));
    }
    run = [];
  };

  for (const tok of rawTokens) {
    const stripped = normalizeToken(tok, true);
    if (stripped.length === 1) {
      run.push(stripped);
    } else {
      flushRun();
    }
  }
  flushRun();

  // Also detect spaced-out single letters with dots/spaces like "f. u. c. k"
  let plainRun = [];
  const flushPlainRun = () => {
    if (plainRun.length >= 3) {
      candidates.push(collapseRepeats(plainRun.join('')));
    }
    plainRun = [];
  };
  for (const tok of cleanTokens) {
    if (tok.length === 1) {
      plainRun.push(tok);
    } else {
      flushPlainRun();
    }
  }
  flushPlainRun();

  return candidates;
}

function checkWordList(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { blocked: false, matched: null };
  }

  const candidates = extractCandidateWords(text);
  for (const word of candidates) {
    if (CANONICAL_BLOCKLIST.has(word)) {
      return { blocked: true, matched: word };
    }
  }
  return { blocked: false, matched: null };
}

module.exports = {
  checkWordList,
  extractCandidateWords,
};
