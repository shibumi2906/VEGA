import assert from 'node:assert/strict';
import test from 'node:test';
import {
  planShortForm,
  normalizeShortFormBrief,
  shortFormLocales,
} from '../../../packages/domain/src/ai/short-form.js';
import { editionLocales } from '../../../packages/domain/src/localization/index.js';
import { normalizeGenerationSeed } from '../../../packages/application/src/projects/seed/generation.js';

test('topic alone produces a timed brief without promoting assertions to verified facts', () => {
  const topic = 'Уязвимости WordPress, 43% сайтов';
  const seed = normalizeGenerationSeed({ synopsis: topic, brief: {} });
  const plan = planShortForm(seed.synopsis, seed.brief);
  assert.equal(plan.brief.format, 'reels');
  assert.equal(plan.brief.locale, 'ru');
  assert.equal(plan.brief.durationSeconds, 30);
  assert.deepEqual(plan.research.userAssertions, [topic]);
  assert.equal(plan.research.status, 'not_run');
  assert.deepEqual(plan.research.sources, []);
  assert.equal(plan.beats[0]!.startSeconds, 0);
  assert.equal(plan.beats.at(-1)!.endSeconds, 30);
});

test('every supported duration has continuous positive beats and a realistic speaking budget', () => {
  for (let durationSeconds = 5; durationSeconds <= 180; durationSeconds++) {
    const plan = planShortForm('Тема', { durationSeconds });
    let end = 0;
    for (const beat of plan.beats) {
      assert.equal(beat.startSeconds, end);
      assert.ok(beat.endSeconds > beat.startSeconds);
      end = beat.endSeconds;
    }
    assert.equal(end, durationSeconds);
    const words = plan.beats.reduce((sum, beat) => sum + beat.targetWords, 0);
    assert.ok(Math.abs(words - durationSeconds * 2.5) <= 1.5);
  }
});

test('language and creative direction vary per request and preserve the existing language contract', () => {
  assert.deepEqual(shortFormLocales, editionLocales);
  for (const locale of shortFormLocales) {
    const plan = planShortForm('Тема', {
      locale,
      style: 'С юмором',
      audience: 'Эксперты',
      format: 'shorts',
    });
    assert.equal(plan.brief.locale, locale);
    assert.equal(plan.brief.style, 'С юмором');
    assert.equal(plan.brief.audience, 'Эксперты');
  }
  assert.equal(normalizeShortFormBrief({}).style.includes('разговорный'), true);
});

test('reject malformed brief and missing short video topic while preserving old screenplay seeds', () => {
  for (const input of [
    null,
    [],
    { locale: 'xx' },
    { durationSeconds: 0 },
    { durationSeconds: 30.5 },
    { style: '' },
    { style: 5 },
    { unexpected: true },
  ]) {
    assert.throws(() => normalizeShortFormBrief(input), /SHORT_FORM_BRIEF_INVALID/);
  }
  assert.throws(
    () => normalizeGenerationSeed({ synopsis: ' ', brief: {} }),
    /SHORT_FORM_TOPIC_REQUIRED/,
  );
  assert.equal(normalizeGenerationSeed({}).synopsis, '');
  assert.equal(normalizeGenerationSeed({}).brief, undefined);
});
