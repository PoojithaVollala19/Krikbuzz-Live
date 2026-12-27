require('dotenv/config');
const fs = require('fs');
const { generateDemoMatch } = require('./demoMatch');
const {
  DEMO_COMMENTARY_PATH,
  makeCommentaryKey,
  validateCommentaryLine,
} = require('../commentary');
const { createLlmService } = require('../llm');

const BATCH_SIZE = 20;
const WAIT_BETWEEN_BATCHES_MS = 1200;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readExistingStore(filePath = DEMO_COMMENTARY_PATH) {
  if (!fs.existsSync(filePath)) {
    return { model: null, lines: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      model: parsed.model || null,
      lines: parsed.lines && typeof parsed.lines === 'object' ? parsed.lines : {},
    };
  } catch (_) {
    return { model: null, lines: {} };
  }
}

function writeStore(filePath, model, lines) {
  const payload = {
    model,
    updatedAt: new Date().toISOString(),
    count: Object.keys(lines).length,
    lines,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

async function generateDemoCommentary({
  loopNum = 1,
  oversLimit = Number(process.env.DEMO_OVERS) || 20,
  filePath = DEMO_COMMENTARY_PATH,
  waitMs = WAIT_BETWEEN_BATCHES_MS,
} = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is required in .env to generate commentary');
  }

  const llm = createLlmService({ apiKey, model, cooldownMs: 15_000 });
  const match = generateDemoMatch(loopNum, oversLimit);
  const store = readExistingStore(filePath);
  const lines = { ...store.lines };

  const pending = [];
  for (let i = 0; i < match.deliveries.length; i += 1) {
    const ball = match.deliveries[i];
    const key = makeCommentaryKey(loopNum, ball.innings, ball.over, ball.ball);
    const existing = lines[key];
    if (existing && validateCommentaryLine(existing, ball).ok) {
      continue;
    }
    pending.push({ id: i + 1, key, ball });
  }

  console.log(
    `[commentary] Loop ${loopNum}: ${match.deliveries.length} balls total, ${
      match.deliveries.length - pending.length
    } already saved, ${pending.length} remaining.`
  );

  for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
    const batch = pending.slice(offset, offset + BATCH_SIZE);
    const batchNum = Math.floor(offset / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(pending.length / BATCH_SIZE);

    let savedInBatch = 0;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const missingFromBatch = batch.filter((item) => !lines[item.key]);
      if (missingFromBatch.length === 0) break;

      const res = await llm.generateCommentaryBatch(missingFromBatch);
      for (const item of missingFromBatch) {
        const line = res.linesById.get(item.id);
        if (line) {
          lines[item.key] = line;
          savedInBatch += 1;
        }
      }

      if (res.reason === 'quota_429') {
        console.warn('[commentary] Hit 429 quota; waiting 16s before resuming...');
        await sleep(16_000);
      } else if (missingFromBatch.some((item) => !lines[item.key]) && attempt < 2) {
        await sleep(waitMs);
      }
    }

    writeStore(filePath, model, lines);
    console.log(
      `[commentary] Batch ${batchNum}/${totalBatches}: saved ${savedInBatch}/${batch.length} (total saved: ${Object.keys(lines).length}/${match.deliveries.length})`
    );

    if (offset + BATCH_SIZE < pending.length) {
      await sleep(waitMs);
    }
  }

  return {
    totalBalls: match.deliveries.length,
    savedLines: Object.keys(lines).length,
    filePath,
  };
}

if (require.main === module) {
  generateDemoCommentary()
    .then((summary) => {
      console.log('[commentary] Done:', summary);
    })
    .catch((err) => {
      console.error('[commentary] Failed:', err.message);
      process.exit(1);
    });
}

module.exports = { generateDemoCommentary };
