import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeCreativeInput,
  validateCreativeOutput,
  creativeFormats,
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
  const input = normalizeCreativeInput({ topic: 'Тема', formats: ['comic'] });
  assert.equal(await provider.count(input), 123);
  const response = await provider.generate(input, 5000, 'request-test');
  assert.equal(response.outputTokens, 456);
  assert.equal(response.complete, true);
  assert.equal(calls[0]!.body.input, calls[1]!.body.input);
  assert.deepEqual(calls[1]!.body.tools, []);
  assert.equal(calls[1]!.body.tool_choice, 'none');
  assert.equal(calls[1]!.body.max_output_tokens, 5000);
  assert.equal(calls[1]!.body.store, false);
  assert.deepEqual(calls[1]!.body.reasoning, { effort: 'low' });
});
test('OpenAI adapter distinguishes known denial from unknown billing and never exposes secrets', async () => {
  const input = normalizeCreativeInput({ topic: 'Тема', formats: ['book'] });
  for (const [status, uncertain] of [
    [401, false],
    [429, false],
    [500, true],
  ] as const) {
    const provider = new OpenAiCreativeProvider(
      'secret-must-not-leak',
      (async () => new Response('secret-must-not-leak', { status })) as typeof fetch,
    );
    await assert.rejects(provider.generate(input, 1000, 'x'), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes('secret-must-not-leak'));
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
