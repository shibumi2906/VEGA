import assert from 'node:assert/strict';
import test from 'node:test';
import { GeminiImages } from '../../../apps/worker/src/adapters/gemini-image.js';

const png = Buffer.from('89504e470d0a1a0a', 'hex');
const task = { prompt: 'Draw a fox.', mode: 'edit', size: '2K', references: [png] } as const;
const run = (api: GeminiImages) => api.generate({ ...task, references: [...task.references] });
const response = {
  responseId: 'sample-response',
  modelVersion: 'gemini-3.1-flash-image',
  candidates: [
    {
      finishReason: 'STOP',
      content: { parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }] },
    },
  ],
  usageMetadata: {
    promptTokenCount: 1200,
    candidatesTokenCount: 1680,
    candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1680 }],
    thoughtsTokenCount: 40,
  },
};

test('194: Gemini request pins model, size, references and usage rates', async () => {
  const api = new GeminiImages('test-key', async (url, request) => {
    assert.equal(
      String(url),
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent',
    );
    assert.equal(new Headers(request?.headers).get('x-goog-api-key'), 'test-key');
    assert.equal(request?.redirect, 'error');
    const payload = JSON.parse(String(request?.body));
    assert.match(payload.contents[0].parts[0].text, /^Edit the first image/);
    assert.deepEqual(payload.contents[0].parts[1], {
      inlineData: { mimeType: 'image/png', data: png.toString('base64') },
    });
    assert.equal(payload.generationConfig.imageConfig.imageSize, '2K');
    assert.deepEqual(payload.generationConfig.responseModalities, ['IMAGE']);
    assert.equal(payload.tools, undefined);
    return Response.json(response);
  });
  const result = await run(api);
  assert.deepEqual(result.bytes, png);
  assert.equal(result.estimatedMicros, 101520);
  assert.equal(result.responseId, 'sample-response');
});

test('194: local bounds and absent key reject before transport', async () => {
  const transport = async () => {
    assert.fail('transport must not be called');
  };
  await assert.rejects(run(new GeminiImages('', transport)), { outcome: 'not-billed' });
  await assert.rejects(
    new GeminiImages('key', transport).generate({ ...task, references: [png, png, png, png] }),
    { outcome: 'not-billed' },
  );
});

test('Gemini creates a panel from text and accepts a JPEG result', async () => {
  const jpeg = Buffer.from('ffd8ff', 'hex');
  const api = new GeminiImages('test-key', async (_url, request) => {
    const payload = JSON.parse(String(request?.body));
    assert.deepEqual(payload.contents[0].parts, [
      { text: 'Generate a new illustration. Draw a fox.' },
    ]);
    return Response.json({
      ...response,
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') } }],
          },
        },
      ],
    });
  });
  const result = await api.generate({ ...task, mode: 'generate', references: [] });
  assert.equal(result.mimeType, 'image/jpeg');
  assert.deepEqual(result.bytes, jpeg);
});

test('194: ambiguous outcome uses a single dispatch and missing usage fails closed', async () => {
  let calls = 0;
  const api = new GeminiImages('key', async () => {
    calls++;
    throw new Error('timeout; private request content');
  });
  await assert.rejects(run(api), { message: 'GEMINI_OUTCOME_UNKNOWN', outcome: 'unknown' });
  assert.equal(calls, 1);
  await assert.rejects(
    run(new GeminiImages('key', async () => Response.json({}, { status: 503 }))),
    { outcome: 'unknown' },
  );
  await assert.rejects(
    run(new GeminiImages('key', async () => Response.json({}, { status: 403 }))),
    { outcome: 'not-billed' },
  );
  await assert.rejects(
    run(new GeminiImages('key', async () => Response.json({ candidates: response.candidates }))),
    { message: 'GEMINI_USAGE_UNAVAILABLE', outcome: 'unknown' },
  );
  const blocked = await run(
    new GeminiImages('key', async () =>
      Response.json({ ...response, candidates: [], usageMetadata: { promptTokenCount: 100 } }),
    ),
  );
  assert.equal(blocked.bytes, null);
  assert.equal(blocked.estimatedMicros, 50);
});
