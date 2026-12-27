const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createLlmService, DEFAULT_GROQ_MODEL } = require('../server/llm');

describe('Groq backup for Ask and chat moderation', () => {
  it('falls back to Groq once on Gemini 429 and goes straight to Groq while Gemini is paused', async () => {
    let geminiCalls = 0;
    let groqCalls = 0;
    const logs = [];

    const llm = createLlmService({
      apiKey: 'secret-gemini-key',
      groqApiKey: 'secret-groq-key',
      cooldownMs: 30_000,
      logger: {
        log: (m) => logs.push(m),
        warn: (m) => logs.push(m),
      },
      fetchFn: async (url, opts) => {
        if (String(url).includes('generativelanguage.googleapis.com')) {
          geminiCalls += 1;
          return new Response('{}', { status: 429 });
        }
        if (String(url).includes('api.groq.com/openai/v1/chat/completions')) {
          groqCalls += 1;
          const body = JSON.parse(opts.body);
          assert.equal(body.model, DEFAULT_GROQ_MODEL);
          assert.equal(opts.headers.Authorization, 'Bearer secret-groq-key');
          const content = body.messages[0].content;
          if (content.includes('<chat_message>')) {
            return new Response(
              JSON.stringify({ choices: [{ message: { content: 'BLOCK' } }] }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      intent: 'player_batting',
                      player: 'Virat Kohli',
                      over: null,
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    // 1. Gemini returns 429 -> tries Groq once for chat moderation
    const mod1 = await llm.moderateChatMessage('subtle insult', { loop: 4, seq: 55 });
    assert.equal(mod1.decision, 'BLOCK');
    assert.equal(mod1.source, 'llm');
    assert.equal(geminiCalls, 1);
    assert.equal(groqCalls, 1);
    assert.equal(llm.isInCooldown(), true);

    // 2. While Gemini is paused after 429 -> Ask goes straight to Groq (0 new Gemini calls)
    const ask1 = await llm.classifyAskQuestion(
      'How is Kohli doing?',
      ['Virat Kohli'],
      { loop: 4, seq: 56 }
    );
    assert.equal(ask1.intent, 'player_batting');
    assert.equal(ask1.player, 'Virat Kohli');
    assert.equal(geminiCalls, 1, 'must NOT call Gemini while in 429 cooldown');
    assert.equal(groqCalls, 2);

    // 3. While Gemini is paused -> another moderation call goes straight to Groq
    const mod2 = await llm.moderateChatMessage('what a shot', { loop: 4, seq: 57 });
    assert.equal(mod2.decision, 'BLOCK');
    assert.equal(geminiCalls, 1);
    assert.equal(groqCalls, 3);

    // 4. Keys are never printed in logs
    const joinedLogs = logs.join('\n');
    assert.equal(joinedLogs.includes('secret-gemini-key'), false);
    assert.equal(joinedLogs.includes('secret-groq-key'), false);
  });

  it('tries Groq once when Gemini errors or times out, and preserves existing fallback when both fail', async () => {
    let mode = 'gemini_timeout_groq_ok';
    let geminiCalls = 0;
    let groqCalls = 0;

    const llm = createLlmService({
      apiKey: 'secret-gemini-key',
      groqApiKey: 'secret-groq-key',
      timeoutMs: 40,
      cooldownMs: 30_000,
      logger: { log: () => {}, warn: () => {} },
      fetchFn: async (url, opts) => {
        if (String(url).includes('generativelanguage.googleapis.com')) {
          geminiCalls += 1;
          if (mode === 'gemini_timeout_groq_ok') {
            return await new Promise((resolve, reject) => {
              const t = setTimeout(
                () => resolve(new Response('{}', { status: 200 })),
                200
              );
              opts?.signal?.addEventListener(
                'abort',
                () => {
                  clearTimeout(t);
                  reject(opts.signal.reason || new Error('TimeoutError'));
                },
                { once: true }
              );
            });
          }
          throw new Error('Gemini connection reset');
        }
        if (String(url).includes('api.groq.com/openai/v1/chat/completions')) {
          groqCalls += 1;
          if (mode === 'both_fail') {
            return new Response('{}', { status: 429 });
          }
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      intent: 'score',
                      player: null,
                      over: null,
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    // Timeout on Gemini -> Groq called once and succeeds for Ask
    const res1 = await llm.classifyAskQuestion('Match status?', [], { loop: 1, seq: 10 });
    assert.equal(res1.intent, 'score');
    assert.equal(geminiCalls, 1);
    assert.equal(groqCalls, 1);

    // Network error on Gemini + 429 on Groq -> both fail -> existing fallback
    mode = 'both_fail';
    const askFallback = await llm.classifyAskQuestion('Match status?', [], {
      loop: 1,
      seq: 11,
    });
    assert.deepEqual(askFallback, { intent: 'unsupported', player: null, over: null });
    assert.equal(geminiCalls, 2);
    assert.equal(groqCalls, 2);

    const modFallback = await llm.moderateChatMessage('nice boundary', {
      loop: 1,
      seq: 12,
    });
    assert.equal(modFallback.decision, 'ALLOW');
    assert.ok(modFallback.source.startsWith('fallback:'));
    assert.equal(geminiCalls, 3);
    assert.equal(groqCalls, 3);
  });
});
