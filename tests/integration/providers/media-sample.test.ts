import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  mediaBriefReadiness,
  inspectMediaSample,
} from '../../../tools/acceptance/media-sample.mjs';
test('155: proposed brief is measurable but does not authorize generation or acceptance', async () => {
  const brief = JSON.parse(
    await readFile('tests/fixtures/studios/media/control-brief.proposed.json', 'utf8'),
  );
  assert.equal(brief.spec.frameCount, 288);
  const result = mediaBriefReadiness(brief);
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('productDecision'));
  assert.equal(result.generationAllowed, false);
  assert.throws(
    () => mediaBriefReadiness({ ...brief, shots: [{ ...brief.shots[0], startFrame: 1 }] }),
    /SHOTS_INVALID/,
  );
  assert.throws(
    () => mediaBriefReadiness({ ...brief, spec: { ...brief.spec, fpsDen: 0 } }),
    /SPEC_INVALID/,
  );
});
test('156: metadata validation rejects wrong duration/audio and failed decoder; never signs acceptance', async () => {
  const spec = {
    width: 1280,
    height: 720,
    fpsNum: 24,
    fpsDen: 1,
    frameCount: 48,
    audio: 'stereo-48000',
  };
  const metadata = {
    durationSeconds: 2,
    streams: [
      { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '24/1' },
      { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2 },
    ],
  };
  const runner = { run: async () => ({ metadata, proxy: 'test-only' }) };
  const good = await inspectMediaSample(Buffer.from('test-only'), spec, runner);
  assert.equal(good.technicalStatus, 'PASS');
  assert.equal(good.humanAcceptance, 'NOT_RUN');
  const wrong = await inspectMediaSample(
    Buffer.from('test-only'),
    { ...spec, frameCount: 96, audio: 'none' },
    runner,
  );
  assert.deepEqual(wrong.issues, ['duration', 'audioProfile']);
  await assert.rejects(
    inspectMediaSample(Buffer.from('x'), spec, { run: async () => ({ state: 'failed' }) }),
    /INSPECTION_FAILED/,
  );
});
