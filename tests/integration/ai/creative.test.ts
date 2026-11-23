import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeCreativeInput,
  validateCreativeOutput,
  creativeFormats,
  creativeFormatPreferences,
} from '../../../packages/domain/src/ai/creative.js';
import { OpenAiCreativeProvider } from '../../../apps/api/dist/adapters/openai-creative.js';

test('creative input supports all formats, optional brief and rejects malformed preferences', () => {
  for (const format of creativeFormats) {
    assert.equal(normalizeCreativeInput({ topic: 'Тема', formats: [format.id] }).locale, 'ru');
  }
  for (const input of [
    { topic: ' ', formats: ['book'] },
    { topic: 'X', formats: [] },
    { topic: 'X', formats: ['book', 'book'] },
    { topic: 'X', formats: ['unknown'] },
    { topic: 'X', formats: ['book'], locale: 'xx' },
    { topic: 'X', formats: ['book'], unexpected: true },
  ])
    assert.throws(() => normalizeCreativeInput(input), /INPUT_INVALID/);
  assert.throws(() => validateCreativeOutput({ artifacts: [] }, ['book']), /OUTPUT_INVALID/);
  assert.deepEqual(
    normalizeCreativeInput({
      topic: 'X',
      formats: ['comic'],
      formatRequirements: { comic: ' 4 страницы ' },
    }).formatRequirements,
    { comic: '4 страницы' },
  );
  for (const formatRequirements of [
    { book: 'Глава' },
    { comic: '' },
    { comic: 5 },
    [],
    { comic: 'X'.repeat(2001) },
  ])
    assert.throws(
      () => normalizeCreativeInput({ topic: 'X', formats: ['comic'], formatRequirements }),
      /INPUT_INVALID/,
    );
});
test('OpenAI adapter counts exact payload, caps output including reasoning and disables billable tools', async () => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const request = (async (url: string | URL | Request, options: RequestInit) => {
    const body = JSON.parse(options.body as string);
    calls.push({ url: String(url), body });
    return new Response(
      JSON.stringify(
        String(url).endsWith('input_tokens')
          ? { input_tokens: 123 }
          : {
              id: 'response-test',
              model: 'gpt-6.1-sol',
              status: 'completed',
              usage: { input_tokens: 123, output_tokens: 456 },
              output: [
                {
                  type: 'message',
                  role: 'assistant',
                  content: [{ type: 'output_text', text: '{"artifacts":[]}' }],
                },
              ],
            },
      ),
    );
  }) as typeof fetch;
  const provider = new OpenAiCreativeProvider('sk-synthetic-not-real', request);
  const input = normalizeCreativeInput({
    topic: 'Тема',
    formats: ['short_video', 'screenplay'],
    formatPreferences: {
      short_video: { durationSeconds: 30, audience: 'Shorts' },
      screenplay: { durationSeconds: 600, audience: 'Сериал' },
    },
  });
  assert.equal(await provider.count(input), 123);
  const response = await provider.generate(input, 5000, 'request-test');
  assert.equal(response.outputTokens, 456);
  assert.equal(response.complete, true);
  assert.equal(calls[0]!.body.input, calls[1]!.body.input);
  const sent = JSON.parse(calls[1]!.body.input as string);
  assert.equal(sent.formatPreferences.short_video.durationSeconds, 30);
  assert.equal(sent.formatPreferences.screenplay.durationSeconds, 600);
  assert.match(String(calls[1]!.body.instructions), /override the shared defaults/);
  assert.deepEqual(calls[1]!.body.tools, []);
  assert.equal(calls[1]!.body.tool_choice, 'none');
  assert.equal(calls[1]!.body.max_output_tokens, 5000);
  assert.equal(calls[1]!.body.store, false);
  assert.deepEqual(calls[1]!.body.reasoning, { effort: 'low' });
});
test('OpenAI adapter distinguishes known denial from unknown billing and never exposes secrets', async () => {
  const input = normalizeCreativeInput({ topic: 'Тема', formats: ['book'] });
  for (const [status, uncertain, upstream, expected] of [
    [401, false, null, 'OPENAI_KEY_REJECTED'],
    [429, false, null, 'OPENAI_QUOTA_OR_RATE_LIMIT'],
    [429, false, 'credit_balance_exhausted', 'OPENAI_CREDIT_BALANCE_EXHAUSTED'],
    [429, false, 'project_spend_limit_exceeded', 'OPENAI_SPEND_LIMIT'],
    [429, false, 'rate_limit_exceeded', 'OPENAI_RATE_LIMIT'],
    [500, true, null, 'OPENAI_REQUEST_FAILED'],
  ] as const) {
    const provider = new OpenAiCreativeProvider('secret-must-not-leak', async () =>
      upstream
        ? Response.json({ error: { code: upstream, message: 'secret-must-not-leak' } }, { status })
        : new Response('secret-must-not-leak', { status }),
    );
    await assert.rejects(provider.generate(input, 1000, 'x'), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, expected);
      return (error as { uncertain?: boolean }).uncertain === uncertain;
    });
  }
});

test('provider timeout keeps billing uncertain and does not retry', async () => {
  let calls = 0;
  const provider = new OpenAiCreativeProvider('synthetic', (async () => {
    calls++;
    throw new DOMException('synthetic deadline', 'TimeoutError');
  }) as typeof fetch);
  await assert.rejects(
    provider.generate(normalizeCreativeInput({ topic: 'X', formats: ['comic'] }), 5000, 'test'),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, 'OPENAI_REQUEST_TIMEOUT');
      assert.equal((error as { uncertain: boolean }).uncertain, true);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test('format preferences keep independent durations and audiences with legacy fallback', () => {
  const input = normalizeCreativeInput({
    topic: 'Сериал и ролик',
    formats: ['short_video', 'screenplay'],
    durationSeconds: 45,
    formatPreferences: {
      short_video: { durationSeconds: 30, audience: ' Shorts ' },
      screenplay: { durationSeconds: 600, style: 'Драма', goal: 'Завершённая серия' },
    },
  });
  assert.equal(creativeFormatPreferences(input, 'short_video').durationSeconds, 30);
  assert.equal(creativeFormatPreferences(input, 'screenplay').durationSeconds, 600);
  assert.equal(creativeFormatPreferences(input, 'short_video').audience, 'Shorts');
  assert.equal(
    creativeFormatPreferences(
      normalizeCreativeInput({
        topic: 'Старое задание',
        formats: ['screenplay'],
        durationSeconds: 600,
      }),
      'screenplay',
    ).durationSeconds,
    600,
  );
  for (const formatPreferences of [
    null,
    [],
    { book: { style: 'X' } },
    { screenplay: [] },
    { screenplay: { durationSeconds: 0 } },
    { screenplay: { durationSeconds: 30.5 } },
    { screenplay: { durationSeconds: 3601 } },
    { screenplay: { audience: ' ' } },
    { screenplay: { style: 'X'.repeat(2001) } },
    { screenplay: { unknown: true } },
  ])
    assert.throws(
      () => normalizeCreativeInput({ topic: 'X', formats: ['screenplay'], formatPreferences }),
      /INPUT_INVALID/,
    );
  assert.throws(
    () =>
      normalizeCreativeInput({
        topic: 'X',
        formats: ['comic'],
        formatPreferences: { comic: { durationSeconds: 600 } },
      }),
    /INPUT_INVALID/,
  );
});
